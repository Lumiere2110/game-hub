// みんなで遊ぶゲーム（CPU なし）の組み立て役。全員一致ゲーム・ito・あいうえバトルで同じものを使う。
// メニュー・名前の入力・待合室を受け持ち、選ばれたモードに合わせて ルール・通信・画面 をつなぐ。
//   1台で遊ぶ  … 1つの端末を回して使う。全員の操作をこの端末で受け付ける（席の番号は -1）
//   オンライン … 各自の端末で遊ぶ。計算するのは部屋を作った人（ホスト）だけ
//   進行役 … session.js   通信 … room.js   お知らせ … overlay.js
//
// 設定の中身（ゲームごとの違いはこれだけ）：
//   id, title, tagline … ゲームの名前（ファイル名と同じ英字）、画面に出す名前、ひとこと説明
//   rules       … ルール（rules.js）。ほかのゲームの形に加えて leave(state, seat)＝途中で抜けた席の扱い を持つ。
//                 抜けた席にもう一度使っても、何も変わらないように作る
//   maxPlayers  … オンラインの最大人数　　localCounts, firstCount … 1台で選べる人数と、最初に選ばれている人数
//   localText   … 1台で遊ぶ人に、名前の画面で伝える文
//   online      … { label, title } メニューの文と、オンラインの画面の題名
//   options     … 始める前に選ぶ設定 { html(), listen(描き直す関数), values() }。values は rules.setup に渡す
//   rulesHtml   … ルール説明の HTML
//   createView  … 画面を作る関数。渡すもの：{ onAction, onReplay, onExit, overlay, peek }
//                   onReplay … もう一度遊ぶ　onExit … メニューに戻る
//                   peek(seat) … 1台で遊ぶとき、その席の人だけに見せる内容
//                 返すもの：{ show(内容), clear() }
//                   内容：{ view, events, actions, names, online, leader, started }
//                   leader … 先に進めるボタンを出す人か　started … 新しいゲームの最初の1回だけ true
import { createSession, createGuestSession } from './session.js';
import { createRoom } from './room.js';
import { createOverlay, NAME_LENGTH } from './overlay.js';
import { esc } from './html.js';

const PARTY_CODE_LENGTH = 6;        // パーティ（ハブ）から始めたときの部屋コードの長さ

export function createPartyTable({
  id, title, tagline, rules, maxPlayers, localCounts, firstCount, localText, online, options, rulesHtml, createView
}) {
  const $ = name => document.getElementById(name);
  const overlay = createOverlay();

  let mode = null;              // 'local'（1台） | 'online'
  let isHost = false;
  let myId = null;
  let seats = [];               // 席の順の人 { id, name, gone }。id は通信の番号、gone は途中で抜けた人
  let session = null;           // 今のゲームの進行役
  let gameNumber = 0;           // 何回目のゲームか
  let shownGame = null;         // 画面に出しているゲームの番号
  let roomCode = null;
  let localCount = firstCount;  // 1台で遊ぶ人数
  const localNames = [];        // 1台で遊ぶ人の名前（戻ってきたときのために覚えておく）

  const definition = GameHub.registerCatalog([{ href: `games/${id}.html` }]).get(id);
  const room = createRoom(definition.roomName);
  const admission = () => HubParty.info?.admission || null;     // パーティの人だけが入れる合言葉
  const names = () => seats.map(seat => seat.name);
  const view = createView({
    overlay,
    onAction: action => { if (session) session.act(action); },
    onReplay: startGame,
    onExit: showModeSelect,
    peek: seat => rules.viewFor(session.getState(), seat)
  });

  // ---------- ゲームを進める ----------
  // 進行役から「変わったよ」と知らせが来たとき
  function onUpdate({ view: shown, events, actions }) {
    const started = shownGame !== gameNumber;
    if (started) { shownGame = gameNumber; overlay.hide(); view.clear(); }
    view.show({ view: shown, events, actions, names: names(), online: mode === 'online', leader: mode === 'local' || isHost, started });
  }
  function createGame() {
    session = createSession({
      rules, onUpdate,
      shared: mode === 'local',
      players: seats.map(seat => seat.id === myId ? 'me' : mode === 'online' ? 'guest' : 'me'),
      newGame: () => rules.setup({ names: names(), ...options.values() }),
      undo: { before: seat => HubUndo.before(seats[seat]?.id), after: HubUndo.after },
      sendToGuest: (update, seat) => room.sendTo(seats[seat].id, { ...update, type: 'sync', names: names(), game: gameNumber })
    });
    startGame();
  }
  function startGame() {
    gameNumber++;
    HubUndo.reset();
    session.start();
  }
  // 名前を今のものにして、抜けた人の席を片付ける（一手戻ると、その人がいたころの状態になるため）
  function tidy(state) {
    return seats.reduce((s, seat, i) => seat.gone ? rules.leave(s, i) : s, { ...state, names: names() });
  }

  // ---------- メニュー ----------
  function reset() {
    room.close();
    if (session) session.stop();
    session = null;
    mode = null;
    isHost = false;
    myId = null;
    seats = [];
    shownGame = null;
    view.clear();
  }
  function showModeSelect() {
    reset();
    overlay.show(title, tagline, [
      { label: '1台で遊ぶ（集まって）', primary: true, onClick: showLocalSetup },
      { label: online.label, primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', onClick: showRules }
    ]);
  }
  function showRules() { HubKit.openRules(rulesHtml); }

  function showLocalSetup() {
    const inputs = Array.from({ length: localCount }, (_, i) =>
      `<input data-i="${i}" maxlength="${NAME_LENGTH}" placeholder="プレイヤー${i + 1}" value="${esc(localNames[i] || '')}">`).join('');
    const counts = localCounts.map(n => `<button data-n="${n}" class="${n === localCount ? 'on' : ''}">${n}人</button>`).join('');
    overlay.show('1台で遊ぶ', localText, [
      { label: 'ゲーム開始', primary: true, onClick: startLocal },
      { label: '戻る', onClick: showModeSelect }
    ], `<div class="seg">${counts}</div>
        <div class="names">${inputs}</div>${options.html()}`);
    const extra = $('overlay-extra');
    extra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { localCount = +b.dataset.n; showLocalSetup(); }));
    extra.querySelectorAll('[data-i]').forEach(input => input.addEventListener('input', () => { localNames[+input.dataset.i] = input.value; }));
    options.listen(showLocalSetup);
  }
  function startLocal() {
    mode = 'local';
    seats = Array.from({ length: localCount }, (_, i) => ({ id: 'p' + i, name: (localNames[i] || '').trim() || `プレイヤー${i + 1}` }));
    createGame();
  }

  // ---------- オンライン ----------
  function showOnlineMenu() {
    room.close();
    overlay.askName({
      title: online.title, text: `各自の端末で参加します（2〜${maxPlayers}人）。まず名前を入力してください`,
      onHost: hostRoom, onJoin: joinRoom, onBack: showModeSelect
    });
  }
  function showError(text) {
    overlay.show('接続エラー', text, [
      { label: 'もう一度', primary: true, onClick: showOnlineMenu },
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ]);
  }

  // ---- 部屋を作った人 ----
  function hostRoom(name) {
    reset();
    mode = 'online';
    isHost = true;
    myId = 'host';
    seats = [{ id: myId, name }];
    overlay.show(online.title, '部屋を準備しています…', [{ label: 'キャンセル', onClick: showModeSelect }]);
    room.host(admission() ? PARTY_CODE_LENGTH : 1, {
      onRoom(code) { roomCode = code; renderLobby(); },
      onData: onGuestMessage,
      onLeave: onGuestLeft,
      onError: () => showError('部屋を作成できませんでした。もう一度お試しください。')
    });
  }
  function renderLobby() {
    for (const seat of seats.slice(1)) room.sendTo(seat.id, { type: 'lobby', names: names() });
    overlay.show('部屋を作りました', 'コードを伝えて参加してもらいましょう（2人以上で開始できます）', [
      { label: 'ゲーム開始', primary: true, disabled: seats.length < 2, onClick: createGame },
      { label: 'キャンセル', onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div><div class="member-list">${names().map(esc).join('<br>')}</div>${options.html()}`);
    options.listen(renderLobby);
  }
  function onGuestMessage(guestId, data) {
    const seat = seats.findIndex(s => s.id === guestId);
    if (seat < 0) {                                  // まだ席がない人からは、参加のあいさつだけを受け取る
      if (data.type !== 'hello') return;
      if ((data.admission || null) !== admission() || session || seats.length >= maxPlayers) {
        room.sendTo(guestId, { type: 'full' });
        return;
      }
      seats.push({ id: guestId, name: String(data.name || '').trim().slice(0, NAME_LENGTH) || 'ゲスト' });
      renderLobby();
      return;
    }
    if (HubUndo.handle(data, guestId)) return;
    if (data.type === 'action' && session) session.receive(data.action, seat);
  }
  function onGuestLeft(guestId) {
    const seat = seats.findIndex(s => s.id === guestId);
    if (seat < 0) return;
    if (!session) { seats.splice(seat, 1); renderLobby(); return; }
    seats[seat] = { id: 'left-' + guestId, name: seats[seat].name + '(退出)', gone: true };
    session.leave(seat, tidy);
  }

  // ---- 参加した人 ----
  function joinRoom(name, code) {
    reset();
    mode = 'online';
    session = createGuestSession({ onUpdate, send: room.sendToHost, wait: false });
    overlay.show('接続中…', 'ホストの部屋に接続しています', [{ label: 'キャンセル', onClick: showModeSelect }]);
    room.join(code, {
      onOpen(peerId) {
        myId = peerId;
        room.sendToHost({ type: 'hello', name, admission: admission() });
      },
      onData: onHostMessage,
      onClose: () => overlay.show('ホストとの接続が切れました', '通信が切れてしまいました', [
        { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
      ]),
      onError: () => showError('コードが正しいか、ホストが待機しているか確認してください。')
    });
  }
  function onHostMessage(data) {
    if (HubUndo.handle(data, null)) return;
    if (data.type === 'lobby') {
      overlay.show('参加しました', 'ホストの開始を待っています', [
        { label: '退出する', onClick: showModeSelect }
      ], `<div class="member-list">${data.names.map(esc).join('<br>')}</div>`);
    } else if (data.type === 'sync') {
      seats = data.names.map((name, seat) => ({ id: seat === data.view.me ? myId : 'seat' + seat, name }));
      gameNumber = data.game;
      session.receiveUpdate(data);
    } else if (data.type === 'full') {
      room.close();
      showError('この部屋は満員か、すでにゲームが始まっています。');
    }
  }

  // ---------- ハブ共通の機能（common.js）とつなぐ ----------
  HubKit.onRules(showRules);
  // 一手戻る：状態を持っているのは計算する側だけ。参加した側は common.js がホストに頼む
  HubUndo.setup({
    get: () => session && session.getState ? session.getState() : null,
    set: state => session.restore(tidy(state)),
    refresh: () => {},                       // restore が画面の更新と送信までする
    tag: () => gameNumber,
    mode: () => mode,
    isHost: () => isHost,
    myId: () => myId,
    people: () => seats.map(seat => ({ id: seat.id, name: seat.name, cpu: !!seat.gone })),     // 抜けた人には賛成を求めない
    sendToHost: room.sendToHost,
    sendTo: room.sendTo
  });

  $('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('pagehide', () => { if (session) session.stop(); room.close(); });
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: joinRoom });
}
