// スピードの進行役。番がないゲームなので、core/session.js の代わりに時計を持つ。
//   ・「3、2、1、スピード！」の合図　・2人とも出せないときの台札の出し直し　・CPU が出すまでの時間
// CPU戦とオンラインのホストで使う。画面のことは知らない。
//
//   players       … 席ごとの担当（0 は必ず 'me'、1 は 'cpu' か 'guest'）
//   onUpdate(view)… この端末に見せる内容が変わった
//   onCall(text, ms) … 中央に出す合図と、出しておく時間。0 なら次の合図まで出したまま
//   sendToGuest(message) … 通信相手へ送る（オンラインのときだけ）
import { rules } from './rules.js';

const COUNT_MS = 900;         // 3、2、1 の間隔
const STUCK_MS = 1500;        // 出せないと分かってから台札を出し直すまで
const START_CALL = ['スピード！', 900], STUCK_CALL = ['出せるカードがありません', 1100];

export function createSpeedSession({ players, chooseAction = null, thinkTime = null, onUpdate, onCall, sendToGuest = () => {} }) {
  let state = null;
  let countTimer = null, cpuTimer = null, stuckTimer = null;

  function call(text, ms) {
    onCall(text, ms);
    sendToGuest({ type: 'call', text, ms });
  }
  function sendGuest() { if (players[1] === 'guest') sendToGuest({ type: 'state', view: rules.viewFor(state, 1) }); }

  // 状態が変わるたびに呼ぶ：相手とこの画面に知らせて、次の予約をする
  function publish() {
    sendGuest();
    onUpdate(rules.viewFor(state, 0));
    if (state.phase === 'over') { stop(); return; }
    if (state.phase !== 'play') return;
    if (rules.isStuck(state) && !stuckTimer) {
      call(...STUCK_CALL);
      stuckTimer = setTimeout(reopen, STUCK_MS);
    }
    if (players[1] === 'cpu') planCpu();
  }
  function commit(seat, action) {
    const done = rules.apply(state, seat, action);
    if (done.error) return false;
    state = done.state;
    publish();
    return true;
  }
  function flip() {
    state = rules.apply(state, null, { type: 'flip' }).state;
    call(...START_CALL);
    publish();
  }
  function reopen() {
    stuckTimer = null;
    if (rules.isStuck(state)) flip();
  }

  // CPU は、場が動くたびに考え直す（だから、人が速く出し続けるほど CPU は出しにくい）
  function planCpu() {
    clearTimeout(cpuTimer);
    cpuTimer = setTimeout(() => {
      const action = chooseAction(rules.viewFor(state, 1));
      if (!action || !commit(1, action)) planCpu();
    }, thinkTime());
  }

  function countDown(n) {
    if (n === 0) { flip(); return; }
    call(String(n), 0);
    countTimer = setTimeout(() => countDown(n - 1), COUNT_MS);
  }
  function stop() {
    clearTimeout(countTimer);
    clearTimeout(cpuTimer);
    clearTimeout(stuckTimer);
    stuckTimer = null;
  }

  return {
    start() {
      stop();
      state = rules.setup();
      publish();
      countDown(3);
    },
    act: action => commit(0, action),
    // 通信相手から操作が届いたとき。間に合わなかった操作には、今の状態を送り直す
    receive(action) {
      const ok = action?.type === 'play' && commit(1, action);
      if (!ok) sendGuest();
      return ok;
    },
    getState: () => state,
    stop
  };
}
