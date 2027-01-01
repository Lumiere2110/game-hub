// 五目並べのテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, BLACK, WHITE, EMPTY } from '../games/gomoku/rules.js';
import { chooseAction } from '../games/gomoku/cpu.js';
import { openOld, compareGames, checkPromises, makeRandom, pick } from './compare-old.js';

const old = openOld('gomoku');
const title = r => r.winner === null ? '引き分け！' : (r.winner === BLACK ? '黒' : '白') + 'の勝ち！';

test('ランダムな200対局で、合法手・盤面・手番・勝敗が旧版と一致する', () => {
  const ends = compareGames({
    old, rules, title, games: 200, maxTurns: 225, start: "startGame('pvp', BLACK)",
    // 旧版は勝負がつくと手番を進めないが、比べるのは対局中だけなので影響しない
    oldState: '({ board, turn: current })',
    oldMoves: "board.flatMap((row, r) => row.map((v, c) => ({ type: 'place', r, c, v }))).filter(a => a.v === EMPTY).map(({ type, r, c }) => ({ type, r, c }))",
    play: (o, i, a) => o.run(`onCellClick(${a.r}, ${a.c})`)
  });
  assert.ok(ends.win > 100, JSON.stringify(ends));
});

test('CPU が30対局のすべての手番で、旧版と同じ手を選ぶ', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const random = makeRandom(seed), cpu = seed % 2 ? BLACK : WHITE;
    let state = rules.setup();
    while (!rules.result(state)) {
      let action;
      if (state.turn === cpu) {
        action = chooseAction(rules.viewFor(state, cpu));
        assert.deepEqual(action, { type: 'place', ...old.json(`findBestMove(${JSON.stringify(state.board)}, ${cpu})`) });
      } else action = pick(rules.legalActions(state, state.turn), random);
      state = rules.apply(state, state.turn, action).state;
    }
  }
});

test('5つ並びの4つの向き・6つ並び・引き分け', () => {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const state = rules.setup();
    for (const i of [0, 1, 3, 4]) state.board[3 + dr * i][7 + dc * i] = BLACK;
    const done = rules.apply(state, BLACK, { type: 'place', r: 3 + dr * 2, c: 7 + dc * 2 });
    assert.equal(rules.result(done.state).winner, BLACK);
    assert.equal(rules.result(done.state).line.length, 5);
    assert.ok(rules.apply(done.state, WHITE, { type: 'place', r: 14, c: 14 }).error, '終わった後に打てた');
  }
  const six = rules.setup();
  for (const c of [0, 1, 3, 4, 5]) six.board[0][c] = BLACK;
  assert.equal(rules.result(rules.apply(six, BLACK, { type: 'place', r: 0, c: 2 }).state).line.length, 6);

  // 5つ並ばないように埋めた盤（2列ごとに色を変え、行ごとにずらす）の最後の1マス
  const full = rules.setup();
  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) full.board[r][c] = (Math.floor(c / 2) + r) % 2 ? BLACK : WHITE;
  const seat = full.board[0][0]; full.board[0][0] = EMPTY; full.turn = seat;
  const done = rules.apply(full, seat, { type: 'place', r: 0, c: 0 });
  assert.deepEqual(rules.result(done.state), { winner: null, line: null });
});

test('手番と操作の確認', () => checkPromises({ rules, chooseAction, seats: [BLACK, WHITE] }));
