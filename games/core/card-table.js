// 手札ゲーム（2〜6人、CPU 入り）の組み立て役。UNO・七並べ・大富豪で同じものを使う。
// メニュー・待合室・結果・観戦を受け持ち、選ばれたモードに合わせて ルール・CPU・通信・画面 をつなぐ。
//   進行役 … session.js   通信 … room.js
//
// 設定の中身（ゲームごとの違いはこれだけ）：
//   id, title, tagline … ゲームの名前（ファイル名と同じ英字）、画面に出す名前、ひとこと説明
//   rules, chooseAction… ルール（rules.js）と CPU（cpu.js）
//   cpuDelay, pauseAfter … CPU が待つ時間（session.js と同じ）
//   cpuChoices   … CPU戦で選べる CPU の人数
//   createView   … 画面を作る関数。{ show(内容), clear() } を返す
//                  内容：{ view, actions, names, online }。names は席の順の名前
//   describe     … 結果の説明を作る関数。{ title, text, waiting, table } を返す（waiting は、ホストを待つ人に出す文）
//   nextLabel    … 続けて遊ぶボタンの文
//   publicInfo   … 観戦者に見せてよい情報を作る project と、届いたものを確かめる validate
//   fromPublic   … その情報から、画面に渡す view を作る関数
//   rulesHtml    … ルール説明の HTML を作る関数（ゲーム中なら view が渡される）
//   setupOptions … rules.setup に渡す追加の設定を作る関数（なくてもよい）
//   menuExtra    … 最初のメニューに足すボタンと HTML を作る関数（なくてもよい）
import { createSession, createGuestSession } from './session.js';
import { createRoom } from './room.js';
import { esc } from './html.js';

const MAX_PLAYERS = 6;
const NAME_LENGTH = 8;

export function createCardTable({
  id, title, tagline, rules, chooseAction, cpuDelay, pauseAfter, cpuChoices,
  createView, describe, nextLabel, publicInfo, fromPublic, rulesHtml,
  setupOptions = () => ({}), menuExtra = () => ({ buttons: [], html: '' })
}) {
  const $ = name => document.getElementById(name);
  const overlay = $('overlay');

  let mode = null;              // 'cpu' | 'online' | 'spectate'（観戦）
  let isHost = false;
  let myId = 'me';
  let seats = [];               // 席の順の人 { id, name, cpu }。id は通信の番号
  let session = null;           // 今のゲームの進行役
  let latest = null;            // 最後に届いた内容
  let cpuCount = 3;             // CPU戦の CPU の人数
  let onlineTotal = 4;          // オンラインの合計人数（CPU を含む）
  let roomCode = null;
  let gameNumber = 0;           // 何回目のゲームか（一手戻るの記録をゲームごとに分ける）
  let publicSequence = 0;       // 観戦用に送った回数

  const definition = GameHub.registerCatalog([{ href: `games/${id}.html` }]).get(id);
  const room = createRoom(definition.roomName);
  const admission = () => HubParty.info?.admission || null;     // パーティの人だけが入れる合言葉
  const names = () => seats.map(seat => seat.name);
  const view = createView({ onAction: action => { if (session) session.act(action); } });

  // ---------- 画面 ----------
  function showOverlay(heading, text, buttons, extraHtml) {
    $('overlay-title').textContent = heading;
    $('overlay-text').textContent = text;
    $('overlay-text').style.display = text ? '' : 'none';
    $('overlay-extra').innerHTML = extraHtml || '';
    $('overlay-buttons').innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = 'choice' + (b.primary ? '' : ' secondary');
      btn.textContent = b.label;
      btn.addEventListener('click', b.onClick);
      $('overlay-buttons').appendChild(btn);
    }
    overlay.classList.add('show');
  }
  function hideOverlay() { overlay.classList.remove('show'); }

  // 進行役から「変わったよ」と知らせが来たとき
  function onUpdate(update) {
    latest = update;
    view.show({ view: update.view, actions: update.actions, names: names(), online: mode === 'online' });
    if (update.result) showResult(update); else hideOverlay();
  }
  function showResult({ view: last }) {
    const { title: heading, text, waiting, table } = describe({ view: last, names: names() });
    const canStart = mode === 'cpu' || isHost;
    showOverlay(heading, canStart || mode === 'spectate' ? text : waiting, mode === 'spectate' ? [] : [
      ...(canStart ? [{ label: nextLabel, primary: true, onClick: startGame }] : []),
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ], table);
  }

  // ---------- ゲームを進める（CPU戦・オンラインのホスト） ----------
  function createGame() {
    session = createSession({
      rules, chooseAction, cpuDelay, pauseAfter,
      players: seats.map(seat => seat.cpu ? 'cpu' : seat.id === myId ? 'me' : 'guest'),
      newGame: previous => rules.setup({ names: names(), cpu: seats.map(seat => seat.cpu), ...setupOptions() }, previous),
      undo: { before: seat => HubUndo.before(seats[seat].id), after: HubUndo.after },
      sendToGuest: (update, seat) => room.sendTo(seats[seat].id, { ...update, type: 'sync', names: names() }),
      onUpdate(update) {
        onUpdate(update);
        if (isHost) publishPublic();
      }
    });
    startGame();
  }
  function startGame() {
    gameNumber++;
    HubUndo.reset();
    session.start();
  }
  function publishPublic() {
    if (!HubParty.info?.gameHost) return;
    const shown = publicInfo.project(session.getState(), seats);
    if (shown) HubParty.publishPublic(shown, ++publicSequence);
  }
  const person = (seatId, name) => ({ id: seatId, name, cpu: false });
  function addCpus(total) {
    for (let k = 1; seats.length < total; k++) seats.push({ id: 'cpu' + k, name: 'CPU' + k, cpu: true });
  }

  // ---------- メニュー ----------
  function reset() {
    if (session) session.stop();
    room.close();
    session = latest = roomCode = null;
    mode = null;
    isHost = false;
    myId = 'me';
    seats = [];
    view.clear();
  }
  function showModeSelect() {
    reset();
    const extra = menuExtra({ showOverlay, back: showModeSelect });
    showOverlay(title, tagline, [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      ...extra.buttons,
      { label: 'ルール説明', onClick: showRules }
    ], extra.html);
  }
  function showRules() { HubKit.openRules(rulesHtml(latest && latest.view)); }

  // 人数を選ぶボタンの列。min より少ない人数は選べない
  function numberButtons(numbers, selected, min = 0) {
    return `<div class="seg">${numbers.map(n =>
      `<button data-n="${n}" class="${n === selected ? 'on' : ''}" ${n < min ? 'disabled' : ''}>${n}人</button>`).join('')}</div>`;
  }
  function onNumber(choose) {
    $('overlay-extra').querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => choose(+b.dataset.n)));
  }

  function showCpuSetup() {
    showOverlay('CPU戦', 'CPUの人数を選んでください', [
      { label: 'ゲーム開始', primary: true, onClick: startCpuGame },
      { label: '戻る', onClick: showModeSelect }
    ], numberButtons(cpuChoices, cpuCount));
    onNumber(n => { cpuCount = n; showCpuSetup(); });
  }
  function startCpuGame() {
    mode = 'cpu';
    seats = [person(myId, 'あなた')];
    addCpus(cpuCount + 1);
    createGame();
  }

  // ---------- オンライン ----------
  // 計算するのは部屋を作った人（ホスト）だけ。参加した人は操作を送り、届いた結果を見せる。
  function showOnlineMenu() {
    room.close();
    let savedName = '';
    try { savedName = localStorage.getItem('cardgame-name') || ''; } catch (e) {}
    showOverlay('オンライン対戦', '各自の端末で参加します（2〜6人、足りない分はCPU）。まず名前を入力してください', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: () => withName(hostRoom) },
      { label: '戻る', onClick: showModeSelect }
    ], `<input id="name-input" maxlength="${NAME_LENGTH}" placeholder="なまえ" autocomplete="off" value="${esc(savedName)}" />
        <div class="row"><input id="code-input" maxlength="1" placeholder="コード" autocomplete="off" />
        <button id="join-btn" class="choice">部屋に入る</button></div>`);
    const join = () => withName(name => {
      const code = $('code-input').value.trim().toUpperCase();
      if (code) joinRoom(name, code); else $('code-input').focus();
    });
    $('join-btn').addEventListener('click', join);
    $('code-input').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
  }
  function withName(next) {
    const input = $('name-input'), name = input.value.trim();
    if (!name) { input.focus(); input.placeholder = '名前を入力してください'; return; }
    try { localStorage.setItem('cardgame-name', name); } catch (e) {}
    next(name);
  }
  function showError(text) {
    showOverlay('接続エラー', text, [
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
    seats = [person(myId, name)];
    showOverlay('オンライン対戦', '部屋を準備しています…', [{ label: 'キャンセル', onClick: showModeSelect }]);
    room.host(admission() ? 6 : 1, {
      onRoom(code) { roomCode = code; renderLobby(); },
      onData: onGuestMessage,
      onLeave: onGuestLeft,
      onError: () => showError('部屋を作成できませんでした。もう一度お試しください。')
    });
  }
  function renderLobby() {
    onlineTotal = Math.max(onlineTotal, seats.length);
    for (const seat of seats.slice(1)) room.sendTo(seat.id, { type: 'lobby', names: names(), total: onlineTotal });
    showOverlay('部屋を作りました', 'コードを伝えて参加してもらいましょう。人数が足りない分はCPUが入ります', [
      { label: 'ゲーム開始', primary: true, onClick: () => { addCpus(onlineTotal); createGame(); } },
      { label: 'キャンセル', onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div>
        <div class="member-list">${names().map(esc).join('<br>')}</div>
        <div class="row" style="font-size:13px;color:#9aa3d6">合計人数 ${numberButtons([2, 3, 4, 5, 6], onlineTotal, seats.length)}</div>`);
    onNumber(n => { onlineTotal = n; renderLobby(); });
  }
  function onGuestMessage(guestId, data) {
    const seat = seats.findIndex(s => s.id === guestId);
    if (seat < 0) {                                  // まだ席がない人からは、参加のあいさつだけを受け取る
      if (data.type !== 'hello') return;
      if ((data.admission || null) !== admission() || session || seats.length >= MAX_PLAYERS) {
        room.sendTo(guestId, { type: 'full' });
        return;
      }
      seats.push(person(guestId, String(data.name || '').trim().slice(0, NAME_LENGTH) || 'ゲスト'));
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
    seats[seat] = { id: 'cpu-' + guestId, name: seats[seat].name + '(CPU)', cpu: true };     // 続きは CPU が代わる
    session.replaceWithCpu(seat, state => {
      const renamed = { ...state, names: names() };
      return rules.takeOver ? rules.takeOver(renamed, seat) : renamed;
    });
  }

  // ---- 参加した人 ----
  function joinRoom(name, code) {
    reset();
    mode = 'online';
    session = createGuestSession({ onUpdate, send: room.sendToHost });
    showOverlay('接続中…', 'ホストの部屋に接続しています', [{ label: 'キャンセル', onClick: showModeSelect }]);
    room.join(code, {
      onOpen(peerId) {
        myId = peerId;
        room.sendToHost({ type: 'hello', name, admission: admission() });
      },
      onData: onHostMessage,
      onClose: () => showOverlay('ホストとの接続が切れました', '通信が切れてしまいました', [
        { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
      ]),
      onError: () => showError('コードが正しいか、ホストが待機しているか確認してください。')
    });
  }
  function onHostMessage(data) {
    if (HubUndo.handle(data, null)) return;
    if (data.type === 'lobby') {
      showOverlay('参加しました', `ホストの開始を待っています（合計${data.total}人で遊びます）`, [
        { label: '退出する', onClick: showModeSelect }
      ], `<div class="member-list">${data.names.map(esc).join('<br>')}</div>`);
    } else if (data.type === 'sync') {
      seats = data.names.map((name, seat) => ({ id: seat === data.view.me ? myId : 'seat' + seat, name, cpu: false }));
      session.receiveUpdate(data);
    } else if (data.type === 'full') {
      room.close();
      showError('この部屋は満員か、すでにゲームが始まっています。');
    }
  }

  // ---------- 観戦（パーティから） ----------
  function spectate() {
    reset();
    mode = 'spectate';
    $('back-btn').hidden = true;
    showOverlay('観戦', '対戦の開始を待っています。', []);
  }
  function publicView(data) {
    const shown = mode === 'spectate' && publicInfo.validate(data);
    if (!shown) return;
    seats = shown.names.map(name => ({ name }));
    const boardView = { ...fromPublic(shown), me: -1, n: seats.length };
    onUpdate({ view: boardView, events: [], actions: [], result: rules.result(boardView) });
  }

  // ---------- ハブ共通の機能（common.js）とつなぐ ----------
  // 一手戻る：状態を持っているのは計算する側だけ。参加した側は common.js がホストに頼む
  HubUndo.setup({
    get: () => session && session.getState ? session.getState() : null,
    // 戻した後も、名前は今のもの（切断して CPU に代わった人など）にする
    set: state => session.restore({ ...state, names: names() }),
    refresh: () => {},                       // restore が画面の更新と送信までする
    tag: () => gameNumber,
    mode: () => mode,
    isHost: () => isHost,
    myId: () => myId,
    people: () => seats,
    sendToHost: room.sendToHost,
    sendTo: room.sendTo
  });
  HubKit.onRules(showRules);

  $('back-btn').addEventListener('click', () => { if (mode !== 'spectate') showModeSelect(); });
  window.addEventListener('pagehide', () => { if (session) session.stop(); room.close(); });
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: joinRoom, spectate, publicView });
}
