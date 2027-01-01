// 将棋のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from '../games/shogi/rules.js';
import { chooseAction } from '../games/shogi/cpu.js';
import { openOld, compareGames, checkPromises, makeRandom, pick } from './compare-old.js';

const old = openOld('shogi');
const toAction = "m => m.type === 'drop' ? { type: 'drop', pieceType: m.pieceType, to: m.to } : { type: 'move', from: m.from, to: m.to, promote: m.promote }";
const title = r => r.winner ? (r.winner === 's' ? '先手' : '後手') + 'の勝ち！' : '引き分け';

// 駒を並べた局面を作る。pieces は [行, 列, 種類, 色, 成っているか] の一覧
function position(pieces, turn, hands = {}) {
  const state = rules.setup();
  state.board.fill(null);
  for (const [r, c, type, color, promoted = false] of pieces) state.board[r * 9 + c] = { type, color, promoted };
  for (const color of ['s', 'g']) Object.assign(state.hand[color], hands[color]);
  return { ...state, turn };
}
function perft(state, depth) {
  if (depth === 0) return 1;
  let total = 0;
  for (const a of rules.legalActions(state, state.turn)) total += perft(rules.apply(state, state.turn, a).state, depth - 1);
  return total;
}

test('ランダムな対局で、合法手・状態・持ち駒が旧版と一致する', () => {
  let drops = 0, promotes = 0;
  compareGames({
    old, rules, title, games: 6, maxTurns: 110, start: "startGame('pvp', 's')", oldState: 'state',
    oldMoves: `genLegalMoves(state).map(${toAction})`,
    play: (o, i, a) => {
      if (a.type === 'drop') drops++; else if (a.promote) promotes++;
      o.run(`commitMove(genLegalMoves(state)[${i}])`);
    }
  });
  assert.ok(drops > 0 && promotes > 0, `打つ手${drops}、成る手${promotes}`);
});

test('手順の数が、知られている正解と一致する', () => {
  assert.equal(perft(rules.setup(), 1), 30);
  assert.equal(perft(rules.setup(), 2), 900);
  assert.equal(perft(rules.setup(), 3), 25470);
});

test('CPU が旧版と同じ手を選ぶ', () => {
  const random = makeRandom(3);
  let state = rules.setup();
  for (let n = 0; n < 6; n++) {
    const { last, ...rest } = state;
    const action = chooseAction(rules.viewFor(state, state.turn));
    assert.deepEqual(action, old.json(`[findBestMove(${JSON.stringify(rest)}, AI_DEPTH)].map(${toAction})[0]`));
    state = rules.apply(state, state.turn, action).state;
    state = rules.apply(state, state.turn, pick(rules.legalActions(state, state.turn), random)).state;
  }
});

test('詰み・打ち歩詰め・二歩・行き所のない駒', () => {
  // 後手の玉が隅。先手の金2枚で頭金の形
  const mate = position([[0, 0, 'k', 'g'], [1, 0, 'g', 's'], [2, 0, 'p', 's'], [8, 8, 'k', 's']], 'g');
  const nearMate = position([[0, 4, 'k', 'g'], [2, 4, 'p', 's'], [8, 8, 'k', 's']], 's', { s: { g: 1 } });
  const done = rules.apply(nearMate, 's', { type: 'drop', pieceType: 'g', to: { r: 1, c: 4 } });
  assert.deepEqual(rules.result(done.state), { winner: 's', reason: 'checkmate' });
  assert.deepEqual(rules.result(mate), { winner: 's', reason: 'checkmate' });
  assert.equal(chooseAction(rules.viewFor(mate, 'g')), null);

  // 歩を打つと詰む形。打つのは反則だが、盤の歩を進めて詰ますのはよい
  const around = [[0, 0, 'k', 'g'], [0, 1, 'l', 'g'], [1, 1, 'n', 'g'], [2, 1, 'g', 's'], [8, 8, 'k', 's']];
  const drop = { type: 'drop', pieceType: 'p', to: { r: 1, c: 0 } };
  assert.ok(rules.apply(position(around, 's', { s: { p: 1 } }), 's', drop).error, '打ち歩詰めができた');
  const push = rules.apply(position([...around, [2, 0, 'p', 's']], 's'), 's',
    { type: 'move', from: { r: 2, c: 0 }, to: { r: 1, c: 0 }, promote: false });
  assert.deepEqual(rules.result(push.state), { winner: 's', reason: 'checkmate' });

  const hand = position([[0, 0, 'k', 'g'], [8, 8, 'k', 's'], [6, 4, 'p', 's'], [5, 5, 'p', 's', true]], 's', { s: { p: 1, n: 1, l: 1 } });
  const can = (pieceType, r, c) => !rules.apply(hand, 's', { type: 'drop', pieceType, to: { r, c } }).error;
  assert.ok(!can('p', 3, 4), '二歩ができた');
  assert.ok(can('p', 3, 5), 'と金のある列に歩を打てない');
  assert.ok(!can('p', 0, 3) && !can('l', 0, 3) && !can('n', 1, 3) && can('n', 2, 3));
  assert.ok(!can('r', 4, 4), '持っていない駒を打てた');
});

test('手番と操作の確認', () => checkPromises({ rules, chooseAction, seats: ['s', 'g'] }));
