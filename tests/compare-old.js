// 盤ゲームの「分離する前と同じか」を調べるための共通の道具。
import assert from 'node:assert/strict';
import { loadOld } from './old/load-old.js';

// 毎回同じ順で出る乱数（失敗したときに同じ対局をもう一度調べられる）
export function makeRandom(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}
export const pick = (list, random) => list[Math.floor(random() * list.length)];

export function openOld(name) {
  const old = loadOld(name);
  return { ...old, json: text => JSON.parse(old.run(`JSON.stringify(${text})`)) };
}

// 同じ手を旧版と新版の両方で指し、合法手・状態・終わり方が毎手同じかを調べる。
//   oldState  … 旧版の状態を、新版の state（last を除く）と同じ形で取り出す式
//   oldMoves  … 旧版の合法手を、新版の action と同じ形・同じ順で取り出す式
//   play(old, i, action) … 旧版で i 番目の合法手を指す
//   title(result)        … 新版の結果から、旧版に出るはずの題名を作る
// 戻り値は、どんな終わり方が何回あったか（調べたつもりで調べていないのを防ぐ）
export function compareGames({ old, rules, start, games, maxTurns, oldState, oldMoves, play, title, choose = pick }) {
  const ends = {};
  for (let seed = 1; seed <= games; seed++) {
    const random = makeRandom(seed);
    old.run(start);
    let state = rules.setup();
    for (let n = 1; n <= maxTurns; n++) {
      const where = `対局${seed}の${n}手目`;
      const { last, ...rest } = state;
      assert.deepEqual(rest, old.json(oldState), `${where}：状態が違う`);
      const actions = rules.legalActions(state, state.turn);
      assert.deepEqual(actions, old.json(oldMoves), `${where}：合法手が違う`);
      const action = choose(actions, random, state);
      const done = rules.apply(state, state.turn, action);
      assert.ok(!done.error, `${where}：${done.error}`);
      play(old, actions.indexOf(action), action);
      state = done.state;

      const result = rules.result(state);
      assert.equal(!result, old.run('gameActive'), `${where}：終わったかどうかが違う`);
      assert.deepEqual(done.events.some(e => e.type === 'end'), !!result);
      if (result) {
        assert.equal(old.run('overlayTitle.textContent'), title(result), `${where}：勝敗が違う`);
        const key = result.reason || (result.winner === null ? 'draw' : 'win');
        ends[key] = (ends[key] || 0) + 1;
        break;
      }
    }
  }
  return ends;
}

// 新しい約束ごと：手番・おかしな操作・元の状態を変えない（どのゲームでも同じ）
export function checkPromises({ rules, chooseAction, seats }) {
  const state = rules.setup(), before = structuredClone(state);
  const [first, second] = seats;
  const good = rules.legalActions(state, first)[0];
  assert.equal(state.turn, first);
  assert.ok(rules.apply(state, second, good).error, '相手の番に指せた');
  assert.deepEqual(rules.legalActions(state, second), []);
  assert.equal(chooseAction(rules.viewFor(state, second)), null);
  const bad = [null, undefined, {}, 'x', { type: good.type }, { ...good, type: 'zzz' },
    { type: good.type, r: -1, c: 99 }, { type: good.type, r: '0', c: '0' },
    { type: 'move', from: null, to: null }, { type: 'move', from: { r: 4, c: 4 }, to: { r: 4, c: 4 } },
    { type: 'drop', pieceType: 'p', to: { r: 4, c: 4 } }];
  for (const action of bad) assert.ok(rules.apply(state, first, action).error, JSON.stringify(action));

  const done = rules.apply(state, first, good);
  const view = rules.viewFor(state, first);
  for (const key of ['board', 'cells']) if (view[key]) view[key].fill('こわす');
  chooseAction(rules.viewFor(state, first));
  assert.deepEqual(state, before, '渡した状態が変わった');
  // オンラインで送れる形（JSON にして戻しても同じ）か
  assert.deepEqual(JSON.parse(JSON.stringify(done)), done);
  const ended = rules.result(done.state);
  assert.equal(ended, null);
}
