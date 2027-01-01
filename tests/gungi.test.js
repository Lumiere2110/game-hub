// 軍議のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from '../games/gungi/rules.js';
import { chooseAction } from '../games/gungi/cpu.js';
import { openOld, compareGames, checkPromises, makeRandom, pick } from './compare-old.js';

const old = openOld('gungi');
const toAction = "m => ({ type: 'move', from: m.from, to: m.to })";
const title = r => (r.winner === 's' ? '先手' : '後手') + 'の勝ち！';

test('ランダムな60対局で、合法手・重なり・終わり方が旧版と一致する', () => {
  let stacked = 0;
  const ends = compareGames({
    old, rules, title, games: 60, maxTurns: 500, start: "startGame('pvp', 's')", oldState: 'state',
    oldMoves: `genLegalMoves(state).map(${toAction})`,
    play: (o, i) => {
      o.run(`commitMove(genLegalMoves(state)[${i}])`);
      if (o.run('state.cells.some(s => s.length === 3)')) stacked++;
    }
  });
  assert.ok(ends.marshal > 0, JSON.stringify(ends));
  assert.ok(stacked > 0, '3段に重なる場面を調べていない');
});

test('CPU が旧版と同じ手を選ぶ', () => {
  const random = makeRandom(5);
  let state = rules.setup();
  for (let n = 0; n < 30; n++) {
    if (rules.result(state)) state = rules.setup();
    const { last, ...rest } = state;
    const action = chooseAction(rules.viewFor(state, state.turn));
    assert.deepEqual(action, old.json(`[findBestMove(${JSON.stringify(rest)}, AI_DEPTH)].map(${toAction})[0]`));
    state = rules.apply(state, state.turn, action).state;
    if (!rules.result(state)) state = rules.apply(state, state.turn, pick(rules.legalActions(state, state.turn), random)).state;
  }
});

test('下に隠れた帥は負けにならず、取られるか動けなくなると負け', () => {
  const empty = () => ({ cells: Array.from({ length: 81 }, () => []), turn: 's', last: null });
  const put = (s, r, c, type, color) => s.cells[r * 9 + c].push({ type, color });
  const at = (r, c) => ({ r, c });
  const hidden = empty();
  put(hidden, 0, 0, 'sui', 'g'); put(hidden, 0, 0, 'hei', 'g'); put(hidden, 0, 5, 'yumi', 's'); put(hidden, 8, 8, 'sui', 's');
  const took = rules.apply(hidden, 's', { type: 'move', from: at(0, 5), to: at(0, 0) });
  assert.equal(took.events[0].captured, 'hei');
  // 帥は残っているが、後手には動かせる駒がなくなった
  assert.deepEqual(rules.result(took.state), { winner: 's', reason: 'nomoves' });

  const open = empty();
  put(open, 0, 0, 'sui', 'g'); put(open, 4, 4, 'hei', 'g'); put(open, 0, 5, 'yumi', 's'); put(open, 8, 8, 'sui', 's');
  const won = rules.apply(open, 's', { type: 'move', from: at(0, 5), to: at(0, 0) });
  assert.deepEqual(rules.result(won.state), { winner: 's', reason: 'marshal' });
  assert.ok(rules.apply(won.state, 'g', { type: 'move', from: at(4, 4), to: at(5, 4) }).error, '終わった後に動かせた');
});

test('手番と操作の確認', () => checkPromises({ rules, chooseAction, seats: ['s', 'g'] }));
