// 盤ゲーム5本に共通の部分のテスト：観戦者に見せる情報と、進行役（文字の席・答えに時間がかかる CPU）
import test from 'node:test';
import assert from 'node:assert/strict';
import '../games/board-public.js';
import { createSession, createGuestSession } from '../games/core/session.js';
import { makeRandom, pick } from './compare-old.js';

const names = ['gomoku', 'go', 'chess', 'shogi', 'gungi'];
const games = Object.fromEntries(await Promise.all(names.map(async name => [name, (await import(`../games/${name}/rules.js`)).rules])));
const validate = globalThis.BoardPublic;
const TURNS = { gomoku: 225, go: 120, chess: 120, shogi: 60, gungi: 150 };

for (const name of names) {
  const rules = games[name];
  test(`${name}：観戦者には盤だけが届き、結果も同じになる`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const random = makeRandom(seed);
      let state = rules.setup();
      for (let n = 0; n < TURNS[name]; n++) {
        const view = rules.viewFor(state, state.turn);
        const shown = validate[name]({ ...view, secret: 'ひみつ' });
        assert.ok(shown, `${n}手目の盤が断られた`);
        for (const key of ['secret', 'me', 'history']) assert.ok(!(key in shown), key);
        for (const key of Object.keys(shown)) assert.deepEqual(shown[key], view[key], key);
        assert.deepEqual(rules.result(JSON.parse(JSON.stringify(shown))), rules.result(state));
        if (rules.result(state)) break;
        state = rules.apply(state, state.turn, pick(rules.legalActions(state, state.turn), random)).state;
      }
    }
  });
  test(`${name}：形のおかしい内容は観戦者へ配らない`, () => {
    const good = validate[name](rules.viewFor(rules.setup(), 1));
    assert.ok(good);
    for (const bad of [null, 'x', [], {}, { ...good, turn: 9 }, { ...good, last: { r: 99, c: 0 } }, { ...good, last: 'x' }]) {
      assert.equal(validate[name](bad), null, JSON.stringify(bad)?.slice(0, 60));
    }
    const key = good.cells ? 'cells' : 'board';
    assert.equal(validate[name]({ ...good, [key]: good[key].slice(1) }), null);
    assert.equal(validate[name]({ ...good, [key]: [{ type: '<img>', color: 'w' }, ...good[key].slice(1)] }), null);
    assert.equal(validate[name]({ ...good, [key]: Array(good[key].length) }), null);
  });

  test(`${name}：オンラインで、ホストと参加者の盤がいつも同じになる`, () => {
    const random = makeRandom(5), a = rules.setup().turn;
    const second = { 1: 2, w: 'b', s: 'g' }[a];
    let host, hostView, guestView;
    const guest = createGuestSession({
      send: m => host.receive(JSON.parse(JSON.stringify(m.action))), onUpdate: u => { guestView = u; }
    });
    host = createSession({
      rules, players: { [a]: 'me', [second]: 'guest' }, onUpdate: u => { hostView = u; },
      sendToGuest: m => guest.receiveUpdate(JSON.parse(JSON.stringify(m)))
    });
    host.start();
    for (let n = 0; n < 40 && !hostView.result; n++) {
      const [side, view] = n % 2 ? [guest, guestView] : [host, hostView];
      assert.ok(view.actions.length > 0, `${n}手目：番の人が操作できない`);
      assert.equal((n % 2 ? hostView : guestView).actions.length, 0, '相手の番に操作できる');
      side.act(pick(view.actions, random));
      const { me, ...left } = hostView.view, { me: _, ...right } = guestView.view;
      assert.deepEqual(right, JSON.parse(JSON.stringify(left)));
    }
  });
}

test('CPU の答えが後から届いても、やめた対戦や戻した盤には使わない', async () => {
  const rules = games.shogi, answers = [];
  let latest;
  const session = createSession({
    rules, players: { s: 'me', g: 'cpu' }, onUpdate: u => { latest = u; },
    chooseAction: view => new Promise(resolve => answers.push(() => resolve(rules.legalActions(view, view.turn)[0])))
  });
  const tick = () => new Promise(resolve => setTimeout(resolve, 5));
  session.start();
  const first = session.getState();
  session.act(latest.actions[0]); await tick();
  session.restore(first);                       // CPU が考えている間に一手戻す
  answers[0](); await tick();
  assert.deepEqual(session.getState(), first, '戻した盤に、古い答えで指した');
  session.act(latest.actions[0]); await tick();
  answers[1](); await tick();
  assert.equal(latest.view.turn, 's', '新しい答えでは指す');
  session.act(latest.actions[0]); await tick();
  const before = session.getState();
  session.stop();
  answers[2](); await tick();
  assert.equal(session.getState(), before, 'やめた後に指した');
});
