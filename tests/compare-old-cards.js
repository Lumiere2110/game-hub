// 手札ゲームの「分離する前と同じか」を調べる共通の道具。
// 旧版と新版に同じ乱数を渡すので、配られるカードも CPU の迷い方も同じになるはず。
import assert from 'node:assert/strict';
import { makeRandom } from './compare-old.js';

// fn の間だけ Math.random を、決まった順に出る乱数に取り替える
export function withRandom(random, fn) {
  const original = Math.random;
  Math.random = random;
  try { return fn(); } finally { Math.random = original; }
}
export const plain = value => JSON.parse(JSON.stringify(value));

// 全員 CPU のゲームを最後まで進めて、毎手同じ状態になるかを調べる。終わった後の状態を返す
export function playCpuGame({ old, oldStart, rules, chooseAction, setup, seed, strip, onStep, maxTurns = 2000 }) {
  const oldRandom = makeRandom(seed), newRandom = makeRandom(seed);
  const counts = [0, 0];
  old.run('(f => { Math.random = f; })')(() => { counts[0]++; return oldRandom(); });
  const random = () => { counts[1]++; return newRandom(); };
  old.run(oldStart);
  let state = withRandom(random, setup);
  for (let n = 0; n <= maxTurns; n++) {
    const where = `seed ${seed} の${n}手目`;
    assert.deepEqual(strip(plain(state)), strip(old.json('G')), `${where}：状態が違う`);
    assert.equal(counts[1], counts[0], `${where}：乱数を使った回数が違う`);
    for (let seat = 0; seat < state.n; seat++) {
      assert.deepEqual(strip(plain(rules.viewFor(state, seat))), strip(old.json(`viewFor(${seat})`)), `${where}：席${seat}の見え方が違う`);
    }
    if (rules.result(state)) return state;
    old.run('cpuStep(version)');
    const seat = state.turn;
    const before = structuredClone(state);
    const answer = [].concat(withRandom(random, () => chooseAction(rules.viewFor(state, seat))));
    for (const action of answer) {
      const done = withRandom(random, () => rules.apply(state, seat, action));
      assert.ok(!done.error, `${where}：${JSON.stringify(action)} ${done.error}`);
      if (onStep) onStep(action, state, done);
      if (answer.length === 1) assert.deepEqual(state, before, '渡した状態が変わった');
      state = done.state;
    }
  }
  throw Error(`seed ${seed}：終わらない`);
}
