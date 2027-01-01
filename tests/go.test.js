// 囲碁のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, BLACK, WHITE, EMPTY } from '../games/go/rules.js';
import { chooseAction } from '../games/go/cpu.js';
import { openOld, compareGames, checkPromises, makeRandom, pick } from './compare-old.js';

const old = openOld('go');
const title = r => r.winner === null ? '引き分け！' : (r.winner === BLACK ? '黒' : '白') + 'の勝ち！';
// ときどきパスしながら、ランダムに打つ
const choose = (actions, random) => random() < 0.06 ? actions.at(-1) : pick(actions, random);

test('ランダムな80対局で、合法手・盤面・アゲハマ・コウ・終局が旧版と一致する', () => {
  let captured = 0;
  const ends = compareGames({
    old, rules, title, choose, games: 80, maxTurns: 400, start: "startGame('pvp', BLACK)",
    oldState: '({ board, turn: current, history: [...history], passStreak, captures: { 1: captures.black, 2: captures.white } })',
    oldMoves: "[...legalMoves(board, current, history).map(({ r, c }) => ({ type: 'place', r, c })), { type: 'pass' }]",
    play: (o, i, a) => {
      o.run(a.type === 'pass' ? 'doPass(true)' : `onCellClick(${a.r}, ${a.c})`);
      captured += o.run('captures.black + captures.white') > 0 ? 1 : 0;
    }
  });
  assert.ok(ends.win > 40, JSON.stringify(ends));
  assert.ok(captured > 0, '石を取る手を調べていない');
});

test('終局の点数と陣地が旧版と一致する', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const random = makeRandom(seed);
    const state = { ...rules.setup(), passStreak: 2 };
    state.board = state.board.map(() => pick([EMPTY, EMPTY, BLACK, WHITE], random));
    const { black, white, owner } = rules.result(state);
    const was = old.json(`(territoryOwner = new Array(81).fill(0), { ...scoreBoard(${JSON.stringify(state.board)}), owner: territoryOwner })`);
    assert.deepEqual({ black, white, owner }, was);
  }
});

test('CPU が20対局のすべての手番で、旧版と同じ手を選ぶ（同じ乱数を使う）', () => {
  let passes = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const random = makeRandom(seed), cpu = seed % 2 ? BLACK : WHITE;
    old.run("startGame('pvp', BLACK)");
    let state = rules.setup();
    for (let n = 0; n < 300 && !rules.result(state); n++) {
      let action;
      if (state.turn === cpu) {
        const s = Math.floor(random() * 1e9);
        action = chooseAction(rules.viewFor(state, cpu), makeRandom(s));
        old.run(`(() => { let seed = ${s}; Math.random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; })()`);
        old.run('doAIMove()');
        if (action.type === 'pass') passes++;
      } else {
        action = choose(rules.legalActions(state, state.turn), random);
        old.run(action.type === 'pass' ? 'doPass(true)' : `onCellClick(${action.r}, ${action.c})`);
      }
      state = rules.apply(state, state.turn, action).state;
      assert.deepEqual(state.board, old.json('board'), `対局${seed}：CPU の手が違う`);
      assert.equal(state.passStreak, old.run('passStreak'));
    }
  }
  assert.ok(passes > 0, 'CPU がパスする場面を調べていない');
});

test('コウ：取られた直後には取り返せず、1手打てば取り返せる', () => {
  // ・黒白・    黒が (1,2) に打って白 (1,1) を取ると、白はすぐ (1,1) へ取り返せない
  const state = rules.setup(), at = (r, c) => r * 9 + c;
  for (const [r, c] of [[0, 1], [1, 0], [2, 1]]) state.board[at(r, c)] = BLACK;
  for (const [r, c] of [[1, 1], [0, 2], [1, 3], [2, 2]]) state.board[at(r, c)] = WHITE;
  state.history.push(state.board.join(''));
  const took = rules.apply(state, BLACK, { type: 'place', r: 1, c: 2 });
  assert.deepEqual(took.events.find(e => e.type === 'capture').cells, [{ r: 1, c: 1 }]);
  assert.ok(rules.apply(took.state, WHITE, { type: 'place', r: 1, c: 1 }).error, 'すぐ取り返せた');
  let next = rules.apply(took.state, WHITE, { type: 'place', r: 8, c: 8 }).state;
  next = rules.apply(next, BLACK, { type: 'place', r: 8, c: 0 }).state;
  assert.ok(!rules.apply(next, WHITE, { type: 'place', r: 1, c: 1 }).error, '1手はさんでも取り返せない');
});

test('手番と操作の確認', () => checkPromises({ rules, chooseAction, seats: [BLACK, WHITE] }));
