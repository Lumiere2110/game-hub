// 2人対戦の組み立て役。メニューを出し、選ばれたモードに合わせて 進行役・ルール・CPU・通信・盤 をつなぐ。
// 五目並べ・囲碁・チェス・将棋・軍議で同じものを使う。ゲームごとの違いは createDuel に渡す設定だけ。
//   進行役 … session.js   通信 … net.js と resumable-link.js（切れたときのつなぎ直し）
//
// 設定の中身：
//   id, title    … ゲームの名前（ファイル名と同じ英字）と、画面に出す名前
//   rules        … ルール（rules.js）
//   chooseAction … CPU の手を選ぶ関数。時間がかかるなら Promise を返してもよい
//   cpuDelay     … CPU が指すまでの時間（ミリ秒）
//   seats        … 2つの席 { id, name, key, choice, note }。1つ目が先手で、オンラインではホスト
//                  key は HTML の id に付く文字（name-○○ と card-○○）、choice はメニューの文、note は席の呼び方
//   colorText    … CPU戦で席を選ぶときの文
//   describe     … 結果の説明を作る関数。{ text, drawTitle } を返す
//   createView   … 盤を作る関数。{ show(内容) } を返す
//                  show に渡す内容：{ view, events, actions, result, playing }
import { createSession, createGuestSession } from './session.js';
import { createNet } from './net.js';
import { createResumableLink } from './resumable-link.js';

export function createDuel({ id, title, rules, chooseAction, cpuDelay, seats, colorText, describe, createView }) {
  const $ = name => document.getElementById(name);
  const overlay = $('overlay');
  const [first, second] = seats;
  const seatOf = seat => seats.find(s => s.id === seat);

  let mode = null;              // 'local'（同じ画面） | 'cpu' | 'online' | 'spectate'（観戦）
  let mySeat = first.id;        // CPU戦とオンラインでの自分の席
  let session = null;           // 今の対戦の進行役
  let latest = null;            // 進行役から最後に届いた内容
  let playing = false;          // 対戦中か（結果画面やメニューでは false）
  let gameNumber = 0;           // 何回目の対戦か（一手戻るの記録を対戦ごとに分ける）

  const view = createView({
    onAction: action => { if (playing && session) session.act(action); },
    showOverlay, hideOverlay
  });

  // ---------- 画面 ----------
  function showBoard({ view: boardView, events = [], actions = [], result = null }) {
    for (const seat of seats) {
      $('name-' + seat.key).textContent = seat.name + seatLabel(seat.id);
      $('card-' + seat.key).classList.toggle('active', playing && boardView.turn === seat.id);
    }
    view.show({ view: boardView, events, actions, result, playing });
  }
  function seatLabel(seat) {
    if (mode === 'cpu') return seat === mySeat ? '(あなた)' : '(CPU)';
    if (mode === 'online') return seat === mySeat ? '(あなた)' : '(相手)';
    return '';
  }

  function showOverlay(heading, text, buttons, extraHtml) {
    $('overlay-title').textContent = heading;
    $('overlay-text').textContent = text;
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

  // ---------- 対戦 ----------
  // 進行役から「変わったよ」と知らせが来たとき
  function onUpdate(update) {
    latest = update;
    playing = !update.result;
    showBoard(update);
    if (update.result) showResult(update.result); else hideOverlay();
  }

  function startGame(newMode, seat) {
    stopGame();
    mode = newMode;
    mySeat = seat;
    gameNumber++;
    HubUndo.reset();
    const other = seat === first.id ? second.id : first.id;
    session = createSession({
      rules, chooseAction, cpuDelay, undo: HubUndo,
      players: { [seat]: 'me', [other]: { local: 'me', cpu: 'cpu', online: 'guest' }[mode] },
      sendToGuest: mode === 'online' ? sendSnapshot : null,
      onUpdate(update) {
        onUpdate(update);
        if (mode === 'online') publishPublic(update.view);
      }
    });
    session.start();
  }
  function stopGame() {
    if (session) session.stop();
    session = null;
    playing = false;
  }

  function showResult(result) {
    const { text, drawTitle } = describe(result);
    let heading;
    if (result.winner === null) heading = drawTitle || '引き分け！';
    else if (mode === 'local' || mode === 'spectate') heading = seatOf(result.winner).name + 'の勝ち！';
    else if (result.winner === mySeat) heading = 'あなたの勝ち！';
    else heading = mode === 'cpu' ? 'CPUの勝ち' : '相手の勝ち';
    showOverlay(heading, text, mode === 'spectate' ? [] : [
      { label: 'もう一度', primary: true, onClick: playAgain },
      { label: 'モード選択に戻る', onClick: showModeSelect }
    ]);
  }
  function playAgain() {
    if (mode !== 'online') startGame(mode, mySeat);
    else if (!link.ready) onLinkStatus('reconnecting');
    else if (isHost()) startGame('online', mySeat);
    else link.send({ type: 'rematch', matchId: gameNumber });     // 始めるのはホスト。始まると結果画面が閉じる
  }

  // ---------- メニュー ----------
  function showModeSelect() {
    if (isHost() && link.ready) link.send({ type: 'leave' });     // 参加した側がやめたことは link.leave が伝える
    stopGame();
    link.leave();
    mode = null;
    showBoard({ view: rules.viewFor(rules.setup(), first.id) });  // 後ろに最初の盤を出しておく
    showOverlay(title, '対戦モードを選んでください', [
      { label: '対人戦（同じ画面）', primary: true, onClick: () => startGame('local', first.id) },
      { label: 'CPU戦', primary: true, onClick: showSeatSelect },
      { label: 'オンライン対戦（別のPC）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', onClick: () => HubKit.showRules() }
    ]);
  }
  function showSeatSelect() {
    showOverlay('CPU戦', colorText, [
      ...seats.map(seat => ({ label: seat.choice, primary: true, onClick: () => startGame('cpu', seat.id) })),
      { label: '戻る', onClick: showModeSelect }
    ]);
  }

  // ---------- オンライン ----------
  // 計算するのは部屋を作った人（ホスト）だけ。参加した人は操作を送り、届いた結果を見せる。
  const definition = GameHub.registerCatalog([{ href: `games/${id}.html` }]).get(id);
  const isHost = () => mode === 'online' && mySeat === first.id;
  let snapshot = null;          // ホスト：最後に送った内容（つなぎ直したときに送り直す）
  let revision = 0;             // ホスト：送った内容の通し番号
  let lastActionId = 0;         // ホスト：最後に受け取った操作の番号（同じ操作を2回進めない）
  let lastRevision = 0;         // 参加側：最後に受け取った通し番号
  let actionId = 0;             // 参加側：送った操作の番号
  let publicSequence = 0;       // 観戦用に送った回数

  const credentialKey = code => `game-hub:${id}:${HubParty.info.launchId}:${code}`;
  const link = createResumableLink(createNet(definition.roomName, { codeLength: 6 }), {
    onStatus: onLinkStatus,
    onData: data => isHost() ? onGuestMessage(data) : onHostMessage(data),
    onRoom: showRoomCode,
    // パーティでは、ページを読み直しても同じ席に戻れるように合言葉を残す
    getCredential(code) {
      try { return HubParty.inParty ? sessionStorage.getItem(credentialKey(code)) : null; } catch { return null; }
    },
    saveCredential(code, value) {
      try { if (HubParty.inParty) sessionStorage.setItem(credentialKey(code), value); } catch {}
    }
  });

  function sendSnapshot(update) {
    snapshot = { ...update, type: 'snapshot', revision: ++revision, matchId: gameNumber };
    link.send(snapshot);
  }
  function resendSnapshot() { link.send({ ...snapshot, events: [] }); }
  function publishPublic(boardView) {
    const shown = definition.publicSnapshot(boardView);
    if (shown) HubParty.publishPublic(shown, ++publicSequence);
  }

  function showOnlineMenu() {
    showOverlay('オンライン対戦', 'インターネット経由で別のパソコンの人と対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: showJoinRoom },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }

  // つながり具合が変わったとき
  function onLinkStatus(status) {
    if (status === 'connecting') return;
    if (status === 'ready' || status === 'resumed') {
      if (!isHost()) return;                       // 参加側は、ホストから盤が届くのを待つ
      if (status === 'ready') { startGame('online', first.id); return; }
      lastActionId = 0;
      resendSnapshot();
      onUpdate({ ...latest, events: [] });
      return;
    }
    if (status === 'reconnecting') {
      playing = false;
      showOverlay('再接続中…', '対戦を一時停止しています。相手との接続を待っています。', [
        { label: '対戦を終了', onClick: showModeSelect }
      ]);
      return;
    }
    stopGame();
    showJoinError(status === 'expired' ? '再接続の待ち時間が終わりました。' :
      status === 'rejected' ? 'この部屋には参加できません。' : '部屋に接続できませんでした。');
  }
  function onOpponentLeft() {
    stopGame();
    link.close();
    showOverlay('相手が切断しました', '相手が対戦を終了しました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }

  function hostRoom() {
    stopGame();
    mode = 'online';
    mySeat = first.id;
    snapshot = null;
    lastActionId = 0;
    showOverlay('オンライン対戦', '部屋を準備しています…', [{ label: 'キャンセル', onClick: showModeSelect }]);
    link.host(HubParty.info?.admission);
  }
  function showRoomCode(code) {
    showOverlay(
      'このコードを相手に伝えてください',
      `相手が「部屋に入る」からコードを入力すると自動で対戦が始まります（あなたは${first.note}です）`,
      [{ label: 'キャンセル', onClick: showModeSelect }],
      `<div id="room-code">${code}</div>
       <button id="copy-code-btn" class="choice secondary">コードをコピー</button>
       <div id="conn-status">相手の参加を待っています…</div>`
    );
    const copyBtn = $('copy-code-btn');
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(code).then(() => {
        copyBtn.textContent = 'コピーしました！';
        setTimeout(() => { copyBtn.textContent = 'コードをコピー'; }, 1500);
      });
    });
  }
  // ホストに届いたもの
  function onGuestMessage(data) {
    if (!session) return;
    if (data.type === 'leave') { onOpponentLeft(); return; }
    if (HubUndo.handle(data, second.id)) return;
    if (data.type === 'action') {
      // 古い盤を見て送った操作や、2回届いた操作は進めず、今の盤を送り直す
      if (!playing || data.matchId !== gameNumber || data.baseRevision !== snapshot.revision ||
          !Number.isSafeInteger(data.actionId) || data.actionId <= lastActionId) {
        resendSnapshot();
        return;
      }
      lastActionId = data.actionId;
      session.receive(data.action);
    } else if (data.type === 'rematch' && data.matchId === gameNumber && snapshot.result) {
      startGame('online', first.id);
    }
  }

  function showJoinRoom() {
    link.leave();
    showOverlay('部屋に入る', 'ホストから伝えられた6文字のコードを入力してください', [
      { label: '接続する', primary: true, onClick: () => joinRoom($('code-input').value) },
      { label: '戻る', onClick: showModeSelect }
    ], '<input id="code-input" maxlength="6" placeholder="例: ABC234" autocomplete="off" />');
    const input = $('code-input');
    input.focus();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(input.value); });
  }
  function joinRoom(text) {
    const code = String(text || '').trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) { showJoinError('6文字の部屋コードを入力してください。'); return; }
    stopGame();
    mode = 'online';
    mySeat = second.id;
    lastRevision = 0;
    actionId = 0;
    session = createGuestSession({
      onUpdate,
      send: ({ action }) => link.send({
        type: 'action', action, matchId: gameNumber, baseRevision: lastRevision, actionId: ++actionId
      })
    });
    showOverlay('接続中…', 'ホストの部屋に接続しています', [{ label: 'キャンセル', onClick: showModeSelect }]);
    link.join(code, HubParty.info?.admission);
  }
  function showJoinError(text) {
    showOverlay('接続エラー', text, [
      { label: 'もう一度', primary: true, onClick: showJoinRoom },
      { label: '戻る', onClick: showModeSelect }
    ]);
  }
  // 参加した側に届いたもの
  function onHostMessage(data) {
    if (!session) return;
    if (data.type === 'leave') { onOpponentLeft(); return; }
    if (HubUndo.handle(data)) return;
    if (data.type !== 'snapshot' || !Number.isSafeInteger(data.revision) || data.revision < lastRevision) return;
    lastRevision = data.revision;
    gameNumber = data.matchId;
    session.receiveUpdate(data);
  }

  // ---------- 観戦（パーティから） ----------
  function spectate() {
    stopGame();
    mode = 'spectate';
    showOverlay('観戦', '対戦の開始を待っています。', []);
  }
  function publicView(boardView) {
    if (mode !== 'spectate') return;
    const result = rules.result(boardView);
    playing = !result;
    showBoard({ view: boardView, result });
    if (result) showResult(result); else hideOverlay();
  }

  // ---------- ハブ共通の機能（common.js）とつなぐ ----------
  // 一手戻る：状態を持っているのは計算する側だけ。参加した側は common.js がホストに頼む
  HubUndo.setup({
    get: () => (playing && session && session.getState ? session.getState() : null),
    set: state => session.restore(state),
    refresh: () => {},                       // restore が画面の更新と送信までする
    tag: () => gameNumber,
    active: () => playing && mode !== 'spectate' && !overlay.classList.contains('show'),
    mode: () => mode === 'online' ? 'online' : 'local',
    isHost, myId: () => mySeat,
    people: () => seats.map(seat => {
      const cpu = mode === 'cpu' && seat.id !== mySeat;
      const name = mode === 'online' ? '相手' : cpu ? 'CPU' : mode === 'cpu' ? 'あなた' : seat.name;
      return { id: seat.id, name, cpu };
    }),
    sendToHost: link.send,
    sendTo: (seat, message) => link.send(message)
  });

  $('back-btn').addEventListener('click', () => { if (mode !== 'spectate') showModeSelect(); });
  window.addEventListener('pagehide', () => { stopGame(); link.close(); });
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: hostRoom, join: (name, code) => joinRoom(code), spectate, publicView });
}
