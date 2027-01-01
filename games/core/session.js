// 進行役：1回の対戦を進める係。どのゲームでも、どのモードでも同じものを使う。
//
//   操作（クリック・CPU・通信） → 進行役 → ルール（rules.js） → 新しい状態と出来事 → 画面
//
// 画面のことは何も知らない。何か変わるたびに onUpdate(update) を呼ぶだけ。
// update の中身：
//   view    … この端末に見せてよい状態（rules.viewFor の結果）
//   events  … 今起きたことの一覧（演出に使う）。画面を描き直すだけのときは空
//   actions … この端末の人が今できる操作。自分の番でなければ空
//   result  … 勝敗。まだ続くなら null

// ---------- ゲームを計算する側（CPU戦・同じ画面・オンラインのホスト） ----------
//   players     … 席ごとの担当。'me'＝この端末の人、'cpu'＝CPU、'guest'＝通信相手
//                 例：{ 1: 'me', 2: 'cpu' }。同じ画面で遊ぶなら両方 'me'。通信相手は何人いてもよい
//   newGame     … 最初の状態を作る関数。前の対戦の状態が渡されるので、得点などを引き継げる
//   chooseAction… CPU の手を選ぶ関数（cpu.js）。時間がかかるなら Promise を返してもよい。
//                 続けて行う操作は配列で返す。することがなければ null
//   cpuDelay    … CPU が打つまでの待ち時間（ミリ秒）
//   pauseAfter  … 出来事を見せるのに必要な時間を返す関数。CPU はその分だけ待ってから打つ。2つ目の引数は今の状態
//   autoAction  … 人の番でも選ぶ余地がないときに、代わりに進める操作を返す関数（なければ null）
//   sendToGuest … 通信相手へ送る関数（オンラインのときだけ）。2つ目の引数は相手の席
//   shared      … 1台の画面を全員で見るとき true。席の番号を -1 として、だれの秘密も入れない内容を出す。
//                 操作した人の席は、操作の中身（action.seat）で伝える
//   undo        … 一手戻るの記録係（common.js の HubUndo）。before と after を呼ぶ
export function createSession({
  rules, players: firstPlayers, onUpdate, newGame = () => rules.setup(),
  chooseAction = null, cpuDelay = 0, pauseAfter = () => 0,
  autoAction = () => null, sendToGuest = null, shared = false, undo = null
}) {
  let state = null;
  let cpuTimer = null;
  let cpuJob = 0;               // CPU に考えてもらった回数。古い答えが後から届いても使わないための番号
  const players = { ...firstPlayers };
  const seats = Object.keys(players).map(key => /^\d+$/.test(key) ? Number(key) : key);   // 席は 1・2 か 's'・'g' など
  const mySeats = seats.filter(s => players[s] === 'me');
  const guestSeats = () => seats.filter(s => players[s] === 'guest');

  // その席に見せる内容をまとめる
  function updateFor(seat, events) {
    return {
      view: rules.viewFor(state, seat),
      events,
      actions: rules.result(state) ? [] : rules.legalActions(state, seat),
      result: rules.result(state)
    };
  }
  function sendGuest(seat, events) {
    if (sendToGuest) sendToGuest({ type: 'update', ...updateFor(seat, events) }, seat);
  }

  // 状態が変わったら、相手とこの画面に知らせて、CPU の番なら手を予約する
  function publish(events) {
    cancelCpu();
    for (const seat of guestSeats()) sendGuest(seat, events);
    // 同じ画面で2人が遊ぶときは、手番の人から見た内容を出す
    const seat = shared ? -1 : mySeats.includes(state.turn) ? state.turn : mySeats[0];
    const wait = pauseAfter(events, state) + cpuDelay;
    if (!rules.result(state)) {
      const turn = state.turn, auto = players[turn] === 'cpu' ? null : autoAction(state);
      if (players[turn] === 'cpu') cpuTimer = setTimeout(playCpu, wait);
      else if (auto) cpuTimer = setTimeout(() => commit(turn, auto, true), wait);
    }
    onUpdate(updateFor(seat, events));
  }

  function cancelCpu() { clearTimeout(cpuTimer); cpuJob++; }
  function playCpu() {
    const seat = state.turn, job = cpuJob;
    const answer = chooseAction(rules.viewFor(state, seat));
    if (answer && answer.then) answer.then(action => { if (job === cpuJob) commitAll(seat, action); });
    else commitAll(seat, answer);
  }

  function commitAll(seat, actions) { for (const action of [].concat(actions ?? [])) commit(seat, action); }

  // 操作を1つ進める。できない操作なら何も変えずに false を返す。auto … 人が選んだのではなく自動で進めた
  function commit(seat, action, auto = false) {
    const done = rules.apply(state, seat, action);
    if (done.error) return false;
    if (undo) undo.before(seat, auto);      // 進める前の状態を記録
    state = done.state;
    if (undo) undo.after(true);
    publish(done.events);
    return true;
  }

  return {
    // 新しい対戦を始める
    start() { state = newGame(state); publish([]); },
    // この端末の人が操作したとき。手番かどうかはルールが確かめる
    // （同じ画面で2人が遊ぶときは、手番の人の操作として扱う）
    act(action) { return commit(shared ? -1 : mySeats.length > 1 ? state.turn : mySeats[0], action); },
    // 通信相手から操作が届いたとき。席は届いた内容ではなく接続で決めるので、他人の番には打てない
    receive(action, seat = guestSeats()[0]) {
      if (players[seat] !== 'guest') return false;
      const ok = commit(seat, action);
      if (!ok) sendGuest(seat, []);         // 断ったときは今の状態を送り直して、相手の画面を合わせる
      return ok;
    },
    getState() { return state; },
    // 一手戻るで、前の状態に戻す
    restore(oldState) { state = oldState; publish([]); },
    // 通信が切れた席を CPU に任せる。change は、そのときに状態を変える関数（なければそのまま）
    replaceWithCpu(seat, change = s => s) { players[seat] = 'cpu'; state = change(state); publish([]); },
    // 通信が切れた席を空席にする（代わりの CPU がいないゲーム用）。change は、そのときに状態を変える関数
    leave(seat, change) { players[seat] = 'gone'; state = change(state); publish([]); },
    // 終わりにする（予約した CPU の手も取り消す）
    stop() { cancelCpu(); }
  };
}

// ---------- 参加する側（オンラインのゲスト） ----------
// 自分では計算しない。操作をホストへ送り、届いた結果を画面に出すだけ
//   wait … 返事が来るまで次の操作を止めるか。文字を打ち続けるゲームでは、入力欄が消えないように false にする
export function createGuestSession({ send, onUpdate, wait = true }) {
  let latest = null;
  return {
    act(action) {
      if (!latest || latest.actions.length === 0) return false;
      if (wait) {
        // 返事が来るまでは、続けて操作できないようにする（返事を上書きしないよう、送る前にする）
        latest = { ...latest, events: [], actions: [] };
        onUpdate(latest);
      }
      send({ type: 'action', action });
      return true;
    },
    // ホストから { type: 'update' } が届いたとき
    receiveUpdate({ view, events, actions, result }) {
      latest = { view, events, actions, result };
      onUpdate(latest);
    },
    stop() { latest = null; }
  };
}
