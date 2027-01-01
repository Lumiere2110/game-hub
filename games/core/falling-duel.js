// 落ちものパズルの組み立て役。テトリスとぷよぷよで同じものを使う。
// メニュー・操作（キーと画面のボタン）・結果・オンラインを受け持ち、選ばれたモードに合わせて ルール・CPU・通信・画面 をつなぐ。
//   進行役 … falling-session.js   通信 … net.js
//
// 設定の中身（ゲームごとの違いはこれだけ）：
//   id, title        … ファイル名と同じ英字、画面に出す名前
//   rules, chooseAction, cpuStepMs … ルール、CPU、CPU が1回操作する間隔（ミリ秒）
//   createView       … 画面を作る関数。{ show(席, 内容, すばやく見せるか) } を返す
//   keys, localKeys  … キーと操作の対応。localKeys は同じ画面で遊ぶ2人分
//   hints            … 画面の下に出す操作説明 { solo, battle, local }
//   soloText         … 1人で遊んだ結果の文を作る関数
//   rulesHtml        … ルール説明
import { createFallingSession } from './falling-session.js';
import { createNet } from './net.js';
import { createOverlay, codeHtml, listenCopy } from './overlay.js';
import { createTouchPad } from './touch-pad.js';

// モードごとの、席 1 の担当と、2つの盤につける名前
const MODES = {
  solo: { players: ['me'], names: ['あなた'] },
  cpu: { players: ['me', 'cpu'], names: ['あなた', 'CPU'] },
  local: { players: ['me', 'me'], names: ['プレイヤー1', 'プレイヤー2'] },
  online: { players: ['me', 'remote'], names: ['あなた', '相手'] }
};

export function createFallingDuel({ id, title, rules, chooseAction, cpuStepMs, createView, keys, localKeys, hints, soloText, rulesHtml }) {
  const $ = name => document.getElementById(name);
  const boardEls = [$('board-a'), $('board-b')];
  const overlay = createOverlay();
  const view = createView();
  const net = createNet(GameHub.registerCatalog([{ href: `games/${id}.html` }]).get(id).roomName);

  let mode = null;               // 'solo' | 'cpu' | 'local' | 'online'
  let session = null;
  let playing = false;
  let opponentLeft = false;      // 結果を見ている間に相手が抜けた

  // ---------- ゲーム ----------
  function startGame(selected) {
    if (session) session.stop();
    mode = selected;
    opponentLeft = false;
    const { players, names } = MODES[mode];
    $('panel-b').classList.toggle('hidden', players.length < 2);
    $('arena').dataset.mode = mode;
    $('touch-pads').classList.add('show');
    $('pad-b').classList.toggle('hidden', mode !== 'local');
    $('name-a').textContent = names[0];
    if (names[1]) $('name-b').textContent = names[1];
    $('hint-text').textContent = hints[mode] || hints.battle;
    session = createFallingSession({
      rules, chooseAction, cpuStepMs, players,
      onBoard: view.show,
      onGarbage: seat => seat === 0 ? HubKit.fx.damage(boardEls[0]) : HubKit.fx.shake(boardEls[1]),
      onEnd: showResult,
      send: net.send
    });
    playing = true;
    overlay.hide();
    session.start();
  }
  function stopGame() {
    playing = false;
    if (session) session.stop();
    session = null;
  }

  function showResult(loser) {
    playing = false;
    const boards = session.getBoards(), lost = loser === 0;
    const heading = {
      solo: 'ゲームオーバー',
      cpu: lost ? 'CPUの勝ち' : 'あなたの勝ち！',
      local: lost ? 'プレイヤー2の勝ち！' : 'プレイヤー1の勝ち！',
      online: lost ? 'あなたの負け' : 'あなたの勝ち！'
    }[mode];
    const text = mode === 'solo' ? soloText(boards[0])
      : mode === 'online' ? `スコア ${boards[0].score}`
      : `あなた: ${boards[0].score}点 / 相手: ${boards[1].score}点`;
    overlay.show(heading, text, [
      { label: 'もう一度', primary: true, onClick: playAgain },
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ]);
  }
  function playAgain() {
    if (opponentLeft) { showDisconnected(); return; }
    if (mode === 'online') net.send({ type: 'rematch' });
    startGame(mode);
  }

  window.addEventListener('keydown', e => {
    if (!playing) return;
    const sets = mode === 'local' ? localKeys : [keys];
    const seat = sets.findIndex(set => set[e.code]);
    if (seat < 0) return;
    e.preventDefault();
    session.act(seat, sets[seat][e.code]);
  });

  // 画面のボタン。同じ画面で2人のときは、席ごとに1組ずつ使う
  ['pad-a', 'pad-b'].forEach((name, seat) => createTouchPad({
    container: $(name), actions: Object.values(keys),
    onAction: action => { if (playing) session.act(seat, action); }
  }));

  // ---------- メニュー ----------
  function showModeSelect() {
    net.close();
    stopGame();
    $('panel-b').classList.add('hidden');
    $('hint-text').textContent = '';
    $('touch-pads').classList.remove('show');
    delete $('arena').dataset.mode;
    overlay.show(title, 'ソロプレイか対戦か選んでください', [
      { label: 'ソロプレイ', primary: true, onClick: () => startGame('solo') },
      { label: '対戦', primary: true, onClick: showBattleMenu },
      { label: 'ルール説明', onClick: () => HubKit.showRules() }
    ]);
  }
  function showBattleMenu() {
    overlay.show('対戦', '対戦相手を選んでください', [
      { label: 'CPU戦', primary: true, onClick: () => startGame('cpu') },
      { label: 'ローカル対戦（同じ画面）', primary: true, onClick: () => startGame('local') },
      { label: 'オンライン対戦（別の端末）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', onClick: () => HubKit.showRules() },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }

  // ---------- オンライン ----------
  // 2人がそれぞれ自分の盤を計算し、盤・おじゃま・負けたことを送り合う
  const cancel = { label: 'キャンセル', onClick: showModeSelect };
  function showOnlineMenu() {
    net.close();
    overlay.show('オンライン対戦', 'インターネット経由で別の端末の人と対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: askCode },
      { label: '戻る', onClick: showBattleMenu }
    ]);
  }
  const askCode = () => overlay.askCode({ onCode: joinRoom, onBack: showModeSelect });

  const handlers = {
    onOpen: () => startGame('online'),
    onData(message) {
      if (message.type === 'rematch') startGame('online');
      else if (message.type === 'full') { net.close(); stopGame(); showJoinError('この部屋はすでに対戦中です。'); }
      else if (session) session.receive(message);
    },
    onClose() {
      if (playing) { stopGame(); showDisconnected(); }
      else opponentLeft = true;
    }
  };
  function showDisconnected() {
    overlay.show('相手が切断しました', '通信が切れてしまいました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }
  function showJoinError(text) {
    overlay.show('接続エラー', text, [
      { label: 'もう一度', primary: true, onClick: askCode },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }
  function hostRoom() {
    overlay.show('オンライン対戦', '部屋を準備しています…', [cancel]);
    net.host({
      ...handlers,
      onRoom(code) {
        overlay.show('このコードを相手に伝えてください', '相手が「部屋に入る」からコードを入力すると自動で対戦が始まります',
          [cancel], codeHtml(code) + '<div id="conn-status">相手の参加を待っています…</div>');
        listenCopy(code);
      },
      onError: () => overlay.show('接続エラー', '部屋を作成できませんでした。もう一度お試しください。', [
        { label: '戻る', primary: true, onClick: showModeSelect }
      ])
    });
  }
  function joinRoom(code) {
    overlay.show('接続中…', 'ホストの部屋に接続しています', [cancel]);
    net.join(code, { ...handlers, onError: () => showJoinError('コードが正しいか、ホストが待機しているか確認してください。') });
  }

  HubKit.onRules(() => HubKit.openRules(rulesHtml, title + 'のルール'));
  $('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('pagehide', () => { stopGame(); net.close(); });
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: (name, code) => joinRoom(code) });
}
