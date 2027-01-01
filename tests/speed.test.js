// スピードのルール・CPU・時計のテスト。分離する前のコードと同じ動きかを比べる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOld } from './old/load-old.js';
import { createClock, withClock } from './fake-clock.js';
import { makeRandom, pick } from './compare-old.js';
import { rules } from '../games/speed/rules.js';
import { chooseAction, thinkTime, LEVELS } from '../games/speed/cpu.js';
import { createSpeedSession } from '../games/speed/session.js';

test('スピード：CPU戦が、時計も含めて旧版と同じになる', () => {
  const ends = { 0: 0, 1: 0, '-1': 0 }; let flips = 0;
  for (let seed = 1; seed <= 90; seed++) {
    const level = Object.keys(LEVELS)[seed % 3], random = makeRandom(seed + 900);
    const oldClock = createClock(), newClock = createClock(), newRandom = makeRandom(seed), calls = [];
    const old = loadOld('speed', oldClock.timers);
    old.run('f => { Math.random = f; }')(makeRandom(seed));
    old.run(`calls = []; call = (text, ms = 900) => calls.push([text, ms]); startCpu('${level}')`);
    const session = createSpeedSession({ players: ['me', 'cpu'], chooseAction, thinkTime: () => thinkTime(level),
      onUpdate() {}, onCall: (text, ms) => calls.push([text, ms]) });
    const asNew = fn => withClock(newClock, newRandom, fn);
    asNew(() => session.start());
    let before = 0;
    for (let n = 0; n < 4000 && session.getState().phase !== 'over'; n++) {
      oldClock.advance(50);
      asNew(() => newClock.advance(50));
      const moves = rules.legalActions(session.getState(), 0);
      if (moves.length && random() < (seed % 2 ? 0.05 : 0.01)) {
        const action = pick(moves, random);
        old.run(`act(${action.slot}, ${action.pile})`);
        asNew(() => session.act(action));
      }
      const { flips: count, ...theirs } = JSON.parse(old.run('JSON.stringify(G)'));
      assert.deepEqual(session.getState(), theirs, `種${seed} の${n}`);
      assert.deepEqual(calls.map(c => [...c]), JSON.parse(old.run('JSON.stringify(calls)')), `種${seed} の${n}：合図が違う`);
      if (count > before + 1 || count > 1 && count !== before) flips++;
      before = count;
    }
    const end = session.getState();
    assert.equal(end.phase, 'over', `種${seed}：終わらなかった`);
    ends[end.winner]++;
  }
  assert.ok(ends[0] > 5 && ends[1] > 5 && flips > 20, JSON.stringify({ ends, flips }));
});

test('スピード：見せる内容に山札の中身がなく、おかしな操作は断る', () => {
  const state = rules.apply(rules.setup(), null, { type: 'flip' }).state;
  for (const seat of [0, 1]) {
    const text = JSON.stringify(rules.viewFor(state, seat));
    for (const player of state.players) for (const card of player.deck) assert.ok(!text.includes(`"${card}"`), card + ' が見えている');
  }
  const bad = [null, {}, { type: 'play' }, { type: 'play', slot: 9, pile: 0 }, { type: 'play', slot: 0, pile: 5 }, { type: 'play', slot: '__proto__', pile: 0 }];
  for (const action of bad) assert.ok(rules.apply(state, 1, action).error, JSON.stringify(action));
});

test('スピード：通信相手は自分の席だけを動かせて、台札の出し直しは頼めない', () => {
  const clock = createClock(), sent = [];
  withClock(clock, makeRandom(4), () => {
    const session = createSpeedSession({ players: ['me', 'guest'], onUpdate() {}, onCall() {}, sendToGuest: m => sent.push(m) });
    session.start();
    assert.equal(session.receive({ type: 'play', slot: 0, pile: 0 }), false, '合図の前に出せた');
    clock.advance(2700);
    assert.deepEqual(sent.filter(m => m.type === 'call').map(m => m.text).slice(0, 4), ['3', '2', '1', 'スピード！']);
    const before = session.getState();
    assert.equal(session.receive({ type: 'flip' }), false);
    assert.equal(session.getState(), before);
    for (let k = 0; k < 400 && session.getState().phase !== 'over'; k++) {
      const [mine] = rules.legalActions(session.getState(), 0), [theirs] = rules.legalActions(session.getState(), 1);
      if (mine) session.act(mine);
      if (theirs) session.receive(theirs);
      clock.advance(200);
    }
    const last = sent.filter(m => m.type === 'state').at(-1).view;
    assert.equal(last.phase, 'over');
    assert.equal(last.result, { 0: 'lose', 1: 'win', '-1': 'draw' }[session.getState().winner]);
    assert.ok(!sent.some(m => 'players' in m || (m.view && typeof m.view.deck !== 'number')), '山札の中身を送っている');
  });
});
