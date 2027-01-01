// ルドーの組み立て役。メニュー・席決め・結果・オンラインを受け持ち、ルール・CPU・通信・画面をつなぐ。
//   進行役 … core/session.js   通信 … core/room.js
// オンラインで計算するのは部屋を作った人（ホスト）だけ。参加した人は操作を送り、届いた結果を見せる。
import { createSession, createGuestSession } from '../core/session.js';
import { createRoom } from '../core/room.js';
import { createOverlay, codeHtml, listenCopy } from '../core/overlay.js';
import { rules, ranking, goalCount } from './rules.js';
import { chooseAction } from './cpu.js';
import { COLORS } from './board.js';
import { createView, animationTime } from './view.js';

const ROLL_MS = 1100, CPU_MOVE_MS = 1000, AUTO_MOVE_MS = 900;    // CPU が振る・動かすまで、人のコマが自動で動くまで
const GUEST_SEATS = [2, 1, 3];        // 参加した人の席。2人なら向かい合わせになるように
const EMPTY = { kind: 'none', id: null };

export function createLudoGame({ rulesHtml }) {
  const overlay = createOverlay();
  const room = createRoom(GameHub.registerCatalog([{ href: 'games/ludo.html' }]).get('ludo').roomName);
  let mode = null;                    // 'local' | 'online'
  let isHost = false;
  let myId = 'me';
  let seats = [];                     // 色の順 { kind: 'human' | 'cpu' | 'none', id }。id は人の番号（オンラインは通信の番号）
  let localKinds = ['human', 'cpu', 'cpu', 'cpu'];
  let session = null, latest = null, roomCode = null;

  const view = createView({ isBlocked: overlay.isOpen, onAction: action => { if (session) session.act(action); } });
  const activeSeats = () => [0, 1, 2, 3].filter(i => seats[i].kind !== 'none');
  function label(i) {
    const { kind, id } = seats[i], name = COLORS[i].name;
    if (kind === 'cpu') return name + '（CPU）';
    if (mode !== 'online' || kind === 'none') return name;
    return name + (id === myId ? '（あなた）' : '（相手）');
  }

  // ---------- ゲーム ----------
  function onUpdate(update) {
    latest = update;
    if (!update.result) overlay.hide();
    view.show({
      ...update, labels: seats.map((_, i) => label(i)), playing: !update.result,
      onShown: () => { if (update.result) showResult(update); }
    });
  }
  const FIRST_LOG = '6を出すとコマを出発させられます';
  function startGame() {
    if (session) session.stop();
    HubUndo.reset();
    const players = {};
    for (const i of activeSeats()) players[i] = seats[i].kind === 'cpu' ? 'cpu' : mode === 'local' || seats[i].id === myId ? 'me' : 'guest';
    session = createSession({
      rules, chooseAction, players,
      newGame: () => rules.setup({ active: activeSeats() }),
      autoAction: rules.onlyMove,
      pauseAfter: (events, state) => animationTime(events, state) +
        (state.phase === 'roll' ? ROLL_MS : seats[state.turn].kind === 'cpu' ? CPU_MOVE_MS : AUTO_MOVE_MS),
      undo: { before: (seat, auto) => HubUndo.push(personId(seat), auto), after() {} },
      sendToGuest: (update, seat) => room.sendTo(seats[seat].id, { ...update, type: 'sync', seats: seatsFor(seats[seat].id) }),
      onUpdate
    });
    if (mode === 'online') toGuests(() => ({ type: 'start' }));
    session.start();
    view.log(FIRST_LOG);
  }

  function showResult({ view: last }) {
    const winner = last.winner, name = COLORS[winner].name, seat = seats[winner];
    const withPeople = last.active.some(i => seats[i].kind === 'human');
    const title = mode === 'online' ? (seat.kind === 'human' && seat.id === myId ? 'あなたの勝ち！' : `${name}の勝ち`)
      : seat.kind === 'cpu' && withPeople ? `${name}（CPU）の勝ち` : `${name}の勝ち！`;
    const isGuest = mode === 'online' && !isHost;
    overlay.show(title, isGuest ? 'ホストが「もう一度」を押すと再戦が始まります' : '', [
      ...(isGuest ? [] : [{ label: 'もう一度', primary: true, onClick: startGame }]),
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ], `<div class="rank">${ranking(last).map((i, k) =>
      `${k + 1}位　<span style="color:${COLORS[i].hex};font-weight:700">●</span> ${label(i)}　ゴール ${goalCount(last, i)}/4`).join('<br>')}</div>`);
  }

  // ---------- メニュー ----------
  function reset() {
    if (session) session.stop();
    room.close();
    session = latest = mode = roomCode = null;
    isHost = false;
    myId = 'me';
    seats = [0, 1, 2, 3].map(() => ({ ...EMPTY }));
    view.clear();
  }
  function showModeSelect() {
    reset();
    overlay.show('ルドー', '2〜4人で遊ぶすごろく風ボードゲーム', [
      { label: 'ローカル対戦（人 / CPU）', primary: true, onClick: showLocalSetup },
      { label: 'オンライン対戦（別の端末）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', onClick: showRules }
    ]);
  }
  function showRules() { HubKit.openRules(rulesHtml); }

  // 4色を縦に並べて、右側に right(席) の中身を置く
  const seatRows = right => COLORS.map((color, i) => `
    <div class="seat-row">
      <span class="seat-name"><span class="swatch" style="background:${color.hex}"></span>${color.name}</span>
      ${right(i)}
    </div>`).join('');
  const KIND_LABEL = { human: '人', cpu: 'CPU', none: 'なし' };
  const kindButtons = (i, current, kinds) => `<div class="seg">${kinds.map(kind =>
    `<button data-seat="${i}" data-kind="${kind}" class="${current === kind ? 'on' : ''}">${KIND_LABEL[kind]}</button>`).join('')}</div>`;
  function onKind(choose) {
    for (const button of document.querySelectorAll('#overlay-extra [data-seat]')) {
      button.addEventListener('click', () => choose(Number(button.dataset.seat), button.dataset.kind));
    }
  }

  function showLocalSetup() {
    overlay.show('ローカル対戦', '各色を誰が操作するか選んでください（2色以上）', [
      { label: 'ゲーム開始', primary: true, disabled: localKinds.filter(kind => kind !== 'none').length < 2, onClick: startLocal },
      { label: '戻る', onClick: showModeSelect }
    ], seatRows(i => kindButtons(i, localKinds[i], ['human', 'cpu', 'none'])));
    onKind((i, kind) => { localKinds[i] = kind; showLocalSetup(); });
  }
  function startLocal() {
    mode = 'local';
    seats = localKinds.map((kind, i) => ({ kind, id: 'seat' + i }));
    startGame();
  }

  // ---------- オンライン ----------
  const cancel = { label: 'キャンセル', onClick: showModeSelect };
  function showOnlineMenu() {
    reset();
    overlay.show('オンライン対戦', 'インターネット経由で最大4人まで対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: askCode },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }
  const askCode = () => overlay.askCode({ onCode: joinRoom, onBack: showModeSelect });
  function showError(text, retry) {
    overlay.show('接続エラー', text, [
      ...(retry ? [{ label: 'もう一度', primary: true, onClick: retry }] : []),
      { label: 'モード選択に戻る', primary: !retry, onClick: showModeSelect }
    ]);
  }

  // ---- 部屋を作った人 ----
  // 参加者に送る席の一覧。ほかの人の通信の番号は伝えず、「自分・ホスト・ほかの人」だけにする
  const seatsFor = id => seats.map(seat => ({ kind: seat.kind, who: seat.id === id ? 'me' : seat.id === 'host' ? 'host' : 'guest' }));
  function toGuests(message) {
    for (const { kind, id } of seats) if (kind === 'human' && id !== 'host') room.sendTo(id, message(id));
  }
  function hostRoom() {
    reset();
    mode = 'online';
    isHost = true;
    myId = 'host';
    seats[0] = { kind: 'human', id: 'host' };
    overlay.show('オンライン対戦', '部屋を準備しています…', [cancel]);
    room.host(1, {
      onRoom(code) { roomCode = code; renderLobby(); },
      onData: onGuestMessage,
      onLeave: onGuestLeft,
      onError: () => showError('部屋を作成できませんでした。もう一度お試しください。', hostRoom)
    });
  }
  function renderLobby() {
    toGuests(id => ({ type: 'lobby', seats: seatsFor(id) }));
    const guestCount = seats.filter(seat => seat.kind === 'human').length - 1;
    overlay.show('部屋を作りました', 'コードを相手に伝えてください。参加者がそろったら開始します', [
      { label: 'ゲーム開始', primary: true, disabled: activeSeats().length < 2, onClick: startGame },
      cancel
    ], `${codeHtml(roomCode)}<div id="conn-status">参加者 ${guestCount}/3 人</div>
      ${seatRows(i => i === 0 ? '<span class="seat-label">あなた（ホスト）</span>'
        : seats[i].kind === 'human' ? '<span class="seat-label">参加者（接続済み）</span>'
        : kindButtons(i, seats[i].kind, ['cpu', 'none']))}`);
    listenCopy(roomCode);
    onKind((i, kind) => { seats[i] = { kind, id: 'cpu' + i }; renderLobby(); });
  }
  function onGuestMessage(guestId, data) {
    const seat = seats.findIndex(s => s.id === guestId);
    if (seat < 0) {                   // まだ席がない人からは、参加のあいさつだけを受け取る
      if (data.type !== 'hello') return;
      const free = session ? undefined : GUEST_SEATS.find(i => seats[i].kind !== 'human');
      if (free === undefined) { room.sendTo(guestId, { type: 'full' }); return; }
      seats[free] = { kind: 'human', id: guestId };
      renderLobby();
      return;
    }
    if (HubUndo.handle(data, guestId)) return;
    if (data.type === 'action' && session) session.receive(data.action, seat);
  }
  function onGuestLeft(guestId) {
    const seat = seats.findIndex(s => s.id === guestId);
    if (seat < 0) return;
    if (!session) { seats[seat] = { ...EMPTY }; renderLobby(); return; }
    seats[seat] = { kind: 'cpu', id: 'cpu' + seat };          // 続きは CPU が代わる
    if (latest.result) return;
    session.replaceWithCpu(seat);
    view.showBanner(`${COLORS[seat].name}が切断したためCPUが代わります`, 2000);
  }

  // ---- 参加した人 ----
  function joinRoom(code) {
    reset();
    mode = 'online';
    session = createGuestSession({ onUpdate, send: room.sendToHost });
    overlay.show('接続中…', 'ホストの部屋に接続しています', [cancel]);
    room.join(code, {
      onOpen(id) { myId = id; room.sendToHost({ type: 'hello' }); },
      onData: onHostMessage,
      onClose() {
        session.stop();
        view.clear();
        overlay.show('ホストとの接続が切れました', '通信が切れてしまいました', [
          { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
        ]);
      },
      onError: () => showError('コードが正しいか、ホストが待機しているか確認してください。', askCode)
    });
  }
  function onHostMessage(data) {
    if (HubUndo.handle(data, null)) return;
    if (data.seats) seats = data.seats.map((seat, i) => ({ kind: seat.kind, id: seat.who === 'me' ? myId : seat.who === 'host' ? 'host' : 'seat' + i }));
    if (data.type === 'lobby') {
      const mine = seats.findIndex(seat => seat.id === myId);
      overlay.show('参加しました', `あなたは${COLORS[mine].name}です。ホストの開始を待っています…`, [
        { label: '退出する', onClick: showModeSelect }
      ], seatRows(i => `<span class="seat-label">${seats[i].kind !== 'human' ? KIND_LABEL[seats[i].kind]
        : seats[i].id === myId ? 'あなた' : seats[i].id === 'host' ? 'ホスト' : '参加者'}</span>`));
    } else if (data.type === 'start') view.log(FIRST_LOG);
    else if (data.type === 'sync') session.receiveUpdate(data);
    else if (data.type === 'full') { room.close(); showError('この部屋は満員か、すでにゲームが始まっています。'); }
  }

  // ---------- ハブ共通の機能（common.js）とつなぐ ----------
  HubKit.onRules(showRules);          // 上のボタンの並び順のため、一手戻るより先に登録する
  const personId = seat => seats[seat].id;
  HubUndo.setup({
    get: () => session && session.getState ? session.getState() : null,
    set: state => session.restore(state),
    refresh: () => view.log(`${label(session.getState().turn)}の番から再開します`),
    mode: () => mode,
    isHost: () => isHost,
    myId: () => myId,
    active: () => !!latest && !latest.result && !overlay.isOpen(),
    people: () => activeSeats().map(i => ({ id: personId(i), name: label(i), cpu: seats[i].kind === 'cpu' })),
    sendToHost: room.sendToHost,
    sendTo: room.sendTo
  });

  document.getElementById('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('pagehide', () => { if (session) session.stop(); room.close(); });
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: (name, code) => joinRoom(code) });
}
