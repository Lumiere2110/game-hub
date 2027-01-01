// 落ちものパズル（テトリス・ぷよぷよ）の進行役。時計を持ち、全員の盤を同じ間隔で進める。
//
// オンラインでは、操作の遅れをなくすため、2人がそれぞれ自分の盤だけを計算して送り合う。
// 相手の盤（'remote'）は、届いたものを映すだけ。
//
//   players … 席ごとの担当。0 はこの端末の人（'me'）。1 は 'me'（同じ画面）| 'cpu' | 'remote'。1人で遊ぶなら ['me']
//   onBoard(seat, view, quick) … 盤を描くとき。quick … 操作による動き（すばやく見せる）
//   onGarbage(seat)            … その席におじゃまが送られた
//   onEnd(loser)               … 負けた席
//   send(message)              … 通信相手へ送る（'remote' がいるときだけ）
export const TICK_MS = 50;

export function createFallingSession({ rules, chooseAction = null, cpuStepMs = 0, players, onBoard, onGarbage, onEnd, send = () => {} }) {
  let boards = players.map(() => null);
  let cpuTime = 0;             // CPU が前に操作してからの時間
  let timer = null;
  let ended = false;
  const online = players.includes('remote');

  function draw(seat, quick = false) { onBoard(seat, rules.viewFor(boards[seat]), quick); }

  // 盤を1つ進めた結果を受け取り、おじゃまを相手に届ける
  function update(seat, { state, events }) {
    boards[seat] = state;
    for (const event of events) if (event.type === 'garbage' && !ended) sendGarbage(1 - seat, event.amount);
  }
  function sendGarbage(seat, amount) {
    if (!players[seat]) return;                                    // 1人で遊んでいるとき
    if (players[seat] === 'remote') { send({ type: 'garbage', amount }); return; }
    boards[seat] = rules.addGarbage(boards[seat], amount);
    onGarbage(seat);
  }

  function stepCpu(seat) {
    if (!rules.canAct(boards[seat])) return;
    cpuTime += TICK_MS;
    if (cpuTime < cpuStepMs) return;
    cpuTime = 0;
    const before = boards[seat];
    let action = chooseAction(rules.viewFor(boards[seat]));
    update(seat, rules.apply(boards[seat], action));
    if (action === 'hold' && rules.canAct(boards[seat])) {         // 入れ替えただけなら、続けて動かす
      action = chooseAction(rules.viewFor(boards[seat]));
      update(seat, rules.apply(boards[seat], action));
    }
    // 時間で落ちない CPU は、高く積まれた列に道をふさがれると止まったままになるので、その場で落とす
    if (!rules.cpuFalls && boards[seat] === before) update(seat, rules.apply(before, 'hard'));
    draw(seat, true);
  }

  // 50ミリ秒ごとに1回。勝敗が決まった後も、連鎖の途中なら最後まで見せる
  function tick() {
    players.forEach((player, seat) => {
      if (player === 'remote') return;
      update(seat, rules.settle(boards[seat], TICK_MS));
      if (!ended) {
        if (player === 'cpu') stepCpu(seat);
        if (player !== 'cpu' || rules.cpuFalls) update(seat, rules.fall(boards[seat], TICK_MS));
      }
      draw(seat);
    });
    if (ended) return;
    if (online) send({ type: 'state', view: rules.viewFor(boards[0]) });
    const loser = players.findIndex((player, seat) => player !== 'remote' && boards[seat].gameOver);
    if (loser < 0) return;
    if (online) send({ type: 'gameover' });
    end(loser);
  }
  function end(loser) {
    if (ended) return;
    ended = true;
    onEnd(loser);
  }

  return {
    start() {
      boards = players.map(player => player === 'remote' ? rules.empty() : rules.setup());
      boards.forEach((_, seat) => draw(seat));
      timer = setInterval(tick, TICK_MS);
    },
    // この端末の人の操作
    act(seat, action) {
      if (ended || players[seat] !== 'me') return;
      update(seat, rules.apply(boards[seat], action));
      draw(seat, true);
    },
    // 通信相手から届いたとき
    receive(message) {
      if (ended) return;
      if (message.type === 'state' && message.view?.board) { boards[1] = message.view; draw(1, true); }
      else if (message.type === 'garbage' && Number.isInteger(message.amount) && message.amount > 0) sendGarbage(0, message.amount);
      else if (message.type === 'gameover') end(1);
    },
    getBoards: () => boards,
    stop() { clearInterval(timer); ended = true; }
  };
}
