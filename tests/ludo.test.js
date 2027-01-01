// ルドーのルールと CPU のテスト。分離する前のコードと、毎手同じになるかを比べる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOld, fakeElement } from './old/load-old.js';
import { createClock } from './fake-clock.js';
import { makeRandom, pick } from './compare-old.js';
import { rules, movableTokens, ranking } from '../games/ludo/rules.js';
import { chooseAction } from '../games/ludo/cpu.js';

const withRandom = (random, fn) => { const saved = Math.random; Math.random = random; try { return fn(); } finally { Math.random = saved; } };

test('ルドー：CPU と人が混ざったゲームが、旧版と毎手同じになる（出来事も）', () => {
  const seen = {}, auto = { yes: 0, no: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const kinds = [['cpu', 'human', 'cpu', 'human'], ['human', 'none', 'cpu', 'none'], ['none', 'cpu', 'human', 'cpu'], ['cpu', 'cpu', 'cpu', 'cpu']][seed % 4];
    const clock = createClock(), newRandom = makeRandom(seed), choice = makeRandom(seed + 70);
    // サイコロが回る演出も乱数を使うので、旧版では演出だけ止める
    const element = () => ({ ...fakeElement(), querySelector: fakeElement });
    const old = loadOld('ludo', { ...clock.timers, setInterval() {}, clearInterval() {}, document: { getElementById: element, createElement: element } });
    old.run('f => { Math.random = f; }')(makeRandom(seed));
    const notes = [];
    old.run('f => { showBanner = f; }')(text => notes.push(text));
    old.run(`mode = 'local'; startGame(${JSON.stringify(kinds)}.map(kind => ({ kind, owner: 'local' })))`);
    let state = rules.setup({ active: [0, 1, 2, 3].filter(i => kinds[i] !== 'none') });
    for (let n = 0; n < 3000 && state.phase !== 'over'; n++) {
      const where = `種${seed} の${n}手目`, seat = state.turn;
      let action, waits = true;             // waits … 旧版が自分で進むのを待つ
      const count = old.run('stateVersion');
      if (kinds[seat] === 'cpu') action = withRandom(newRandom, () => chooseAction(state));
      else if (rules.onlyMove(state)) { action = rules.onlyMove(state); auto.yes++; }      // 旧版でも自動で進む
      else {
        waits = false;
        action = pick(rules.legalActions(state, seat), choice);
        if (action.type === 'move') auto.no++;
        old.run(action.type === 'roll' ? 'onRoll()' : `onTokenClick(${seat}, ${action.token})`);
      }
      const done = withRandom(newRandom, () => rules.apply(state, seat, action));
      assert.ok(!done.error, `${where}：${done.error}`);
      state = done.state;
      notes.length = 0;
      // 旧版は演出のタイマーの中で進むので、次の操作を待つところまで時計を進める
      for (let t = 0; t < 400 && (old.run('stateVersion') === count && waits || old.run('busy || (inGame && G.phase === "over")')); t++) clock.advance(10);
      if (old.run('busy') || old.run('stateVersion') === count) assert.fail(where + '：旧版が止まった');
      const theirs = JSON.parse(old.run('JSON.stringify(G)'));
      delete theirs.__hk;
      const { active, ...mine } = state;
      assert.deepEqual(mine, theirs, where);
      for (const e of done.events) { const key = e.type + (e.next || ''); seen[key] = (seen[key] || 0) + 1; }
      const expected = [
        ...done.events.filter(e => e.type === 'roll' && e.next === 'third-six').map(() => '6が3回連続！手番終了'),
        ...done.events.filter(e => e.type === 'capture').map(e => `${'赤緑黄青'[seat]}が${'赤緑黄青'[e.victims[0][0]]}のコマを取った！`),
        ...done.events.filter(e => e.type === 'goal').map(() => `${'赤緑黄青'[seat]}のコマがゴール！`)
      ];
      assert.deepEqual(notes, expected, where + '：出来事が違う');
    }
    assert.equal(state.phase, 'over');
    assert.equal(ranking(state)[0], state.winner);
  }
  for (const key of ['rollchoose', 'rollnone', 'rollthird-six', 'move', 'capture', 'goal', 'again']) assert.ok(seen[key] > 5, key + ' が起きていない：' + JSON.stringify(seen));
  assert.ok(auto.yes > 50 && auto.no > 50, JSON.stringify(auto));
});

test('ルドー：番でない人やおかしな操作は断る', () => {
  const state = rules.setup({ active: [0, 2] });
  assert.ok(rules.apply(state, 2, { type: 'roll' }).error);
  for (const action of [null, {}, { type: 'move', token: 0 }, { type: 'roll', token: 1 }, { type: 'x' }]) assert.ok(rules.apply(state, 0, action).error, JSON.stringify(action));
  const moving = { ...state, phase: 'move', dice: 3, tokens: [[5, -1, -1, 54], ...state.tokens.slice(1)] };
  assert.deepEqual(movableTokens(moving, 0, 3), [0]);
  assert.deepEqual(rules.apply(moving, 0, { type: 'move', token: 3 }), { error: 'illegal' });
  assert.deepEqual(moving.tokens[0], [5, -1, -1, 54], '元の状態が書き換わった');
});

test('ルドー：選べるコマが1つなら自動で進み、一手戻るの記録では人の手に数えない。切れた席は CPU が代わる', async () => {
  const { createSession } = await import('../games/core/session.js');
  const { createClock: clockOf, withClock } = await import('./fake-clock.js');
  const clock = clockOf(), notes = [], sent = [];
  withClock(clock, makeRandom(3), () => {
    const session = createSession({
      rules, chooseAction, autoAction: rules.onlyMove, pauseAfter: () => 900,
      players: { 0: 'me', 2: 'guest' },
      newGame: () => ({ ...rules.setup({ active: [0, 2] }), phase: 'move', dice: 6, tokens: [[10, -1, -1, -1], [-1, -1, -1, -1], [3, 56, 56, 56], [-1, -1, -1, -1]] }),
      undo: { before: (seat, auto) => notes.push([seat, auto]), after() {} },
      sendToGuest: update => sent.push(update), onUpdate() {}
    });
    session.start();
    clock.advance(5000);
    assert.equal(session.getState().phase, 'move', '選べるコマが2か所にあるのに進んだ');
    session.restore({ ...session.getState(), turn: 2, dice: 2 });
    clock.advance(899);
    assert.equal(session.getState().tokens[2][0], 3);
    clock.advance(1);
    assert.equal(session.getState().tokens[2][0], 5);
    assert.deepEqual(notes, [[2, true]]);
    assert.equal(session.getState().turn, 0);
    session.act({ type: 'roll' });
    assert.deepEqual(notes[1], [0, false]);
    session.restore({ ...session.getState(), turn: 2, phase: 'roll' });
    clock.advance(5000);
    assert.equal(notes.length, 2, '人の番なのに、さいころまで自動で振った');
    session.replaceWithCpu(2);
    clock.advance(900);
    assert.deepEqual(notes[2], [2, false]);
    assert.ok(sent.length > 0);
  });
});

test('ルドー：重なったコマだけを小さくしてずらす（2D と 3D で同じ並べ方）', async () => {
  const { layoutTokens, tokenSpot } = await import('../games/ludo/board.js');
  const state = { active: [0, 2], tokens: [[0, 0, 5, -1], [0, 0, 0, 0], [26, 3, 56, 56], [-1, -1, -1, -1]] };
  const items = layoutTokens(state);
  assert.equal(items.length, 8, '遊んでいない色のコマは出さない');
  for (const { seat, token, spot, shift, scale } of items) {
    assert.deepEqual(spot, tokenSpot(seat, token, state.tokens[seat][token]));
    const alone = (seat === 0 && token >= 2) || (seat === 2 && token === 1);
    assert.equal(scale < 1, !alone, `席${seat} コマ${token}`);
    assert.equal(shift.some(v => v !== 0), !alone);
  }
  // 赤の2つと黄の1つが同じマスに重なっている
  const same = items.filter(item => String(item.spot) === '6.5,1.5');
  assert.equal(same.length, 3);
  assert.equal(new Set(same.map(item => String(item.shift))).size, 3);
});
