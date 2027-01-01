// みんなで遊ぶゲームで使う、進行役（session.js）の「1台で共有」「空席」「返事を待たない」のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, createGuestSession } from '../games/core/session.js';
import { rules } from '../games/zeninicchi/rules.js';

const copy = value => JSON.parse(JSON.stringify(value));

test('1台で共有：だれの答えも見せずに、全員の操作を受け付ける', () => {
  let latest;
  const session = createSession({
    rules, shared: true, players: ['me', 'me', 'me'], onUpdate: u => { latest = u; },
    newGame: () => rules.setup({ names: ['A', 'B', 'C'], rounds: 1 })
  });
  session.start();
  assert.deepEqual(latest.actions.map(a => a.seat), [0, 1, 2]);
  session.act({ type: 'answer', seat: 1, text: 'ひみつ' });
  assert.deepEqual(latest.view.answers, [null, '✓', null]);
  assert.equal(session.act({ type: 'answer', seat: 1, text: 'もう一度' }), false);
  for (const seat of [0, 2]) session.act({ type: 'answer', seat, text: 'ヒミツ' });
  assert.equal(latest.view.result.all, true);
  session.act({ type: 'next' });
  assert.deepEqual(latest.result, { success: 1, total: 1 });
  session.start();
  assert.equal(latest.result, null);
});

test('オンライン：全員が同時に答えられ、ほかの人の席は名乗れず、抜けた人は待たない', () => {
  const shown = {}, guests = {};
  const session = createSession({
    rules, players: ['me', 'guest', 'guest'], onUpdate: u => { shown[0] = u; },
    newGame: () => rules.setup({ names: ['A', 'B', 'C'] }),
    sendToGuest: (message, seat) => guests[seat].receiveUpdate(copy(message))
  });
  for (const seat of [1, 2]) guests[seat] = createGuestSession({
    wait: false, onUpdate: u => { shown[seat] = u; }, send: message => session.receive(copy(message.action), seat)
  });
  session.start();
  for (const seat of [0, 1, 2]) assert.deepEqual(shown[seat].actions, [{ type: 'answer' }]);
  guests[2].act({ type: 'answer', seat: 1, text: 'あ' });                 // 席1 のふりをしても、自分の答えになる
  assert.deepEqual(session.getState().answers, [null, null, 'あ']);
  assert.deepEqual(shown[1].view.answers, [null, null, '✓']);
  session.act({ type: 'answer', text: 'あ' });
  assert.equal(shown[0].view.phase, 'answer');
  session.leave(1, state => rules.leave(state, 1));
  assert.equal(shown[0].view.phase, 'reveal');
  assert.equal(shown[2].view.result.all, true);
  assert.equal(session.receive({ type: 'answer', text: 'い' }, 1), false, '抜けた人が操作できた');
  assert.deepEqual(shown[2].actions, [], '参加者が先に進められる');
});

test('返事を待たない設定では、送っても入力欄を閉じない', () => {
  const sent = [], updates = [];
  for (const wait of [true, false]) {
    const guest = createGuestSession({ wait, send: m => sent.push(m), onUpdate: u => updates.push(u) });
    guest.receiveUpdate({ view: {}, events: [], actions: [{ type: 'expr' }], result: null });
    updates.length = 0;
    guest.act({ type: 'expr' });
    assert.equal(updates.length, wait ? 1 : 0);
  }
  assert.equal(sent.length, 2);
});
