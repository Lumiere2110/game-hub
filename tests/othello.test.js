// オセロのテスト。実行方法：リポジトリのフォルダで npm test
//   前半：新しい rules.js / cpu.js が、分離する前のオセロと同じ結果になるか
//   後半：新しい約束ごと（手番の確認・元の状態を変えない など）が守られているか
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, BLACK, WHITE } from '../games/othello/rules.js';
import { chooseAction } from '../games/othello/cpu.js';
import { loadOldOthello } from './old/load-old.js';

const GAMES = 300;       // ランダムに打って比べる対局数
const CPU_GAMES = 20;    // CPU の手を比べる対局数

// 毎回同じ順で出る乱数（失敗したときに同じ対局をもう一度調べられる）
function makeRandom(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}
const pick = (list, random) => list[Math.floor(random() * list.length)];
const old = loadOldOthello();
const oldJson = text => JSON.parse(old.run(`JSON.stringify(${text})`));

// ---------- 旧版と同じか ----------
test(`ランダムな${GAMES}対局で、合法手・盤面・手番・パス・勝敗が旧版と一致する`, () => {
  let passes = 0, ends = 0;
  for (let seed = 1; seed <= GAMES; seed++) {
    const random = makeRandom(seed);
    old.run("startGame('pvp', BLACK)");
    let state = rules.setup();

    for (let turn = 1; !rules.result(state); turn++) {
      const where = `対局${seed}の${turn}手目`;
      assert.ok(old.run('gameActive'), `${where}：旧版だけが終わっている`);
      assert.deepEqual(state, { board: oldJson('board'), turn: old.run('current') }, `${where}：盤面か手番が違う`);
      const actions = rules.legalActions(state, state.turn);
      assert.deepEqual(actions.map(a => [a.r, a.c]), oldJson('currentMoves.map(m => [m.r, m.c])'), `${where}：合法手が違う`);

      const action = pick(actions, random);
      const flips = oldJson(`currentMoves.find(m => m.r === ${action.r} && m.c === ${action.c}).flips`);
      old.timers.length = 0;
      old.run(`onCellClick(${action.r}, ${action.c})`);
      const done = rules.apply(state, state.turn, action);
      assert.deepEqual(done.events.find(e => e.type === 'flip').cells, flips, `${where}：返る石が違う`);

      // 旧版はパスのとき 1.6 秒後に次へ進むので、その予約をここで動かす
      const oldPass = old.timers.find(t => t.ms === 1600);
      assert.equal(done.events.some(e => e.type === 'pass'), !!oldPass, `${where}：パスの有無が違う`);
      if (oldPass) { passes++; oldPass.fn(); }
      state = done.state;
    }

    assert.equal(old.run('gameActive'), false, `対局${seed}：新版だけが終わっている`);
    const { winner, black, white } = rules.result(state);
    assert.deepEqual(state.board, oldJson('board'));
    assert.deepEqual({ black, white }, oldJson('countDiscs(board)'));
    const title = winner === null ? '引き分け！' : (winner === BLACK ? '黒' : '白') + 'の勝ち！';
    assert.equal(old.run('overlayTitle.textContent'), title, `対局${seed}：勝敗が違う`);
    ends++;
  }
  assert.equal(ends, GAMES);
  assert.ok(passes > 0, 'パスのある対局を1つも調べていない');
});

test(`CPU が${CPU_GAMES}対局のすべての手番で、旧版と同じ手を選ぶ`, () => {
  for (let seed = 1; seed <= CPU_GAMES; seed++) {
    const random = makeRandom(seed);
    const cpu = seed % 2 ? BLACK : WHITE;    // 黒番と白番を交互に調べる
    let state = rules.setup();
    while (!rules.result(state)) {
      const seat = state.turn;
      let action;
      if (seat === cpu) {
        action = chooseAction(rules.viewFor(state, seat));
        const oldMove = oldJson(`findBestMove(${JSON.stringify(state.board)}, ${seat})`);
        assert.deepEqual([action.r, action.c], [oldMove.r, oldMove.c], `対局${seed}：CPU の手が違う`);
      } else {
        action = pick(rules.legalActions(state, seat), random);
      }
      state = rules.apply(state, seat, action).state;
    }
  }
});

// ---------- 新しい約束ごと ----------
test('できない操作は受け付けない', () => {
  const state = rules.setup();
  const good = rules.legalActions(state, BLACK)[0];
  assert.ok(rules.apply(state, WHITE, { type: 'place', r: 2, c: 4 }).error, '相手の番に打てた');
  assert.deepEqual(rules.legalActions(state, WHITE), []);
  const bad = [null, undefined, {}, { ...good, type: 'pass' }, { type: 'place', r: 0, c: 0 },
    { type: 'place', r: 3, c: 3 }, { type: 'place', r: -1, c: 99 }, { type: 'place', r: '2', c: '3' }];
  for (const action of bad) assert.ok(rules.apply(state, BLACK, action).error, JSON.stringify(action));
});

test('操作しても、渡した状態は変わらない', () => {
  const state = rules.setup();
  const before = structuredClone(state);
  rules.apply(state, BLACK, rules.legalActions(state, BLACK)[0]);
  rules.viewFor(state, BLACK).board[0][0] = BLACK;
  chooseAction(rules.viewFor(state, BLACK));
  assert.deepEqual(state, before);
});

test('パスの直後、前の番の古い手は使えない（旧版の不具合を持ち込まない）', () => {
  let checked = 0;
  for (let seed = 1; seed <= GAMES; seed++) {
    const random = makeRandom(seed);
    let state = rules.setup();
    while (!rules.result(state)) {
      const seat = state.turn, oldActions = rules.legalActions(state, seat);
      const done = rules.apply(state, seat, pick(oldActions, random));
      state = done.state;
      if (!done.events.some(e => e.type === 'pass')) continue;
      // 今の盤で置けなくなった古い手は、必ず断る
      const now = rules.legalActions(state, seat).map(a => `${a.r},${a.c}`);
      for (const a of oldActions) if (!now.includes(`${a.r},${a.c}`)) {
        assert.ok(rules.apply(state, seat, a).error);
        checked++;
      }
    }
  }
  assert.ok(checked > 0);
});

test('引き分けと、終わった後の操作', () => {
  // 左半分が黒、右半分が白で埋まった盤（32対32）
  const board = Array.from({ length: 8 }, () => [1, 1, 1, 1, 2, 2, 2, 2]);
  const state = { board, turn: BLACK };
  assert.deepEqual(rules.result(state), { winner: null, black: 32, white: 32 });
  assert.ok(rules.apply(state, BLACK, { type: 'place', r: 0, c: 0 }).error);
  assert.equal(chooseAction(rules.viewFor(state, BLACK)), null);
});
