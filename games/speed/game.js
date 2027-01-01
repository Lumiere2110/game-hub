// スピードの組み立て役。メニュー・結果・オンラインを受け持ち、ルール・CPU・時計・通信・画面をつなぐ。
// オンラインで計算するのは部屋を作った人（ホスト）だけ。参加した人は操作を送り、届いた結果を見せる。
import { createSpeedSession } from './session.js';
import { chooseAction, thinkTime, LEVELS } from './cpu.js';
import { createView } from './view-dom.js';
import { createNet } from '../core/net.js';
import { createOverlay } from '../core/overlay.js';

const RESULT_MS = 600;        // 最後の1枚を見せてから結果を出すまで

export function createSpeedGame({ rulesHtml }) {
  const overlay = createOverlay();
  const net = createNet(GameHub.registerCatalog([{ href: 'games/speed.html' }]).get('speed').roomName);
  let mode = null;            // 'cpu' | 'host' | 'guest'
  let level = 'normal';
  let session = null;         // 参加した側にはない
  let resultTimer = null;

  const view = createView({
    isBlocked: overlay.isOpen,
    onPlay(slot, pile) {
      const action = { type: 'play', slot, pile };
      if (session) session.act(action);
      else if (mode === 'guest') net.send({ type: 'action', action });
    }
  });

  function onUpdate(shown) {
    clearTimeout(resultTimer);
    view.show(shown, mode === 'cpu' ? `CPU（${LEVELS[level].label}）` : '相手');
    if (shown.phase === 'over') resultTimer = setTimeout(() => showResult(shown), RESULT_MS);
    else overlay.hide();
  }
  function startGame() {
    if (session) session.stop();
    session = createSpeedSession({
      players: ['me', mode === 'cpu' ? 'cpu' : 'guest'],
      chooseAction, thinkTime: () => thinkTime(level),
      onUpdate, onCall: view.call, sendToGuest: net.send
    });
    session.start();
  }
  function showResult({ result, field, deck, otherField, otherDeck }) {
    const count = (cards, rest) => rest + cards.filter(card => card).length;
    const title = { win: 'あなたの勝ち！', draw: '引き分け！', lose: mode === 'cpu' ? 'CPUの勝ち' : '相手の勝ち' }[result];
    const text = {
      win: `相手の残りは${count(otherField, otherDeck)}枚でした`,
      draw: '2人同時に出し切りました',
      lose: `あなたの残りは${count(field, deck)}枚でした`
    }[result];
    overlay.show(title, text + (mode === 'guest' ? '。ホストが「もう一度」を押すと再戦が始まります' : ''), [
      ...(mode === 'guest' ? [] : [{ label: 'もう一度', primary: true, onClick: startGame }]),
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ]);
  }

  // ---------- メニュー ----------
  function reset() {
    clearTimeout(resultTimer);
    if (session) session.stop();
    net.close();
    session = mode = null;
    view.clear();
  }
  function showModeSelect() {
    reset();
    overlay.show('スピード', '早い者勝ちでカードを出し合う、2人用のリアルタイム対戦', [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', onClick: showRules }
    ]);
  }
  function showRules() { HubKit.openRules(rulesHtml); }
  function showCpuSetup() {
    overlay.show('CPU戦', 'CPUの強さを選んでください', [
      ...Object.entries(LEVELS).map(([key, { label }]) => ({
        label, primary: true, onClick() { mode = 'cpu'; level = key; startGame(); }
      })),
      { label: '戻る', onClick: showModeSelect }
    ]);
  }

  // ---------- オンライン ----------
  const cancel = { label: 'キャンセル', onClick: showModeSelect };
  function showOnlineMenu() {
    reset();
    overlay.show('オンライン対戦', 'インターネット経由で別の端末の人と対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: () => overlay.askCode({ onCode: joinRoom, onBack: showModeSelect }) },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }
  function showError(text) {
    overlay.show('接続エラー', text, [
      { label: 'もう一度', primary: true, onClick: showOnlineMenu },
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ]);
  }
  function onClose() {
    clearTimeout(resultTimer);
    if (session) session.stop();
    overlay.show('相手が切断しました', '通信が切れてしまいました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }
  function hostRoom() {
    reset();
    mode = 'host';
    overlay.show('オンライン対戦', '部屋を準備しています…', [cancel]);
    net.host({
      onRoom: code => overlay.show('このコードを相手に伝えてください', '相手が「部屋に入る」からコードを入力すると自動で対戦が始まります',
        [cancel], `<div id="room-code">${code}</div><div id="conn-status">相手の参加を待っています…</div>`),
      onOpen: startGame,
      onData(message) { if (message.type === 'action' && session) session.receive(message.action); },
      onClose,
      onError: () => showError('部屋を作成できませんでした。もう一度お試しください。')
    });
  }
  function joinRoom(code) {
    reset();
    mode = 'guest';
    overlay.show('接続中…', 'ホストの部屋に接続しています', [cancel]);
    net.join(code, {
      onOpen: () => overlay.show('接続しました', 'まもなく始まります…'),
      onData(message) {
        if (message.type === 'state') onUpdate(message.view);
        else if (message.type === 'call') view.call(message.text, message.ms);
        else if (message.type === 'full') { net.close(); showError('この部屋はすでに対戦中です。'); }
      },
      onClose,
      onError: () => showError('コードが正しいか、ホストが待機しているか確認してください。')
    });
  }

  HubKit.onRules(showRules);
  document.getElementById('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('pagehide', reset);
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: (name, code) => joinRoom(code) });
}
