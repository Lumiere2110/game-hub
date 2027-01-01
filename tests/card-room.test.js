// 手札ゲームの通信（room.js）と、3人以上のときの進行役（session.js）のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { fake, settle } from './fake-peer.js';
import { createRoom } from '../games/core/room.js';
import { createSession, createGuestSession } from '../games/core/session.js';
import { rules } from '../games/uno/rules.js';
import { chooseAction } from '../games/uno/cpu.js';
import { makeRandom, pick } from './compare-old.js';

function recorder() {
  const log = [], handlers = {};
  for (const name of ['onRoom', 'onOpen', 'onData', 'onClose', 'onLeave', 'onError']) handlers[name] = (...values) => log.push([name, ...values]);
  return { log, handlers, of: name => log.filter(x => x[0] === name) };
}
async function open(count) {
  const host = createRoom('card-test'), h = recorder();
  host.host(6, h.handlers);
  await settle();
  const code = h.of('onRoom')[0][1];
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  const guests = [];
  for (let i = 0; i < count; i++) {
    const room = createRoom('card-test'), r = recorder();
    room.join(code, r.handlers);
    await settle();
    guests.push({ room, r, id: r.of('onOpen')[0][1] });
  }
  return { host, h, guests, code };
}

test('部屋：何人でも入れて、届いたものは送った人の番号つきで渡る', async () => {
  const { host, h, guests: [a, b] } = await open(2);
  a.room.sendToHost({ type: 'hello', from: 'a' });
  b.room.sendToHost({ type: 'hello', from: 'b' });
  b.room.sendToHost('文字だけ');
  await settle();
  assert.deepEqual(h.of('onData').map(x => x.slice(1)), [[a.id, { type: 'hello', from: 'a' }], [b.id, { type: 'hello', from: 'b' }]]);
  host.sendTo(b.id, { secret: 1 });
  host.sendTo('いない人', { secret: 2 });
  await settle();
  assert.equal(a.r.of('onData').length, 0, 'ほかの人に届いた');
  assert.deepEqual(b.r.of('onData'), [['onData', { secret: 1 }]]);
  a.room.close();
  await settle();
  assert.deepEqual(h.of('onLeave'), [['onLeave', a.id]]);
  assert.equal(a.r.of('onClose').length, 0, '自分で抜けたのに、切れた知らせが出た');
  host.close();
  await settle();
  assert.equal(b.r.of('onClose').length, 1);
  assert.equal(h.of('onLeave').length, 1, '自分で閉じたのに、抜けた知らせが出た');
});

test('部屋：コードが重なったら作り直し、ない部屋に入ろうとしたら1回だけ知らせる', async () => {
  fake.taken = 3;
  const { host, h } = await open(0);
  assert.equal(h.of('onRoom').length, 1);
  assert.equal(h.of('onError').length, 0);
  host.close();
  const room = createRoom('card-test'), r = recorder();
  room.join('ZZZZZZ', r.handlers);
  await settle();
  assert.deepEqual(r.log, [['onError']]);
});

test('進行役：3人以上のオンラインで、それぞれに自分の手札だけが届き、ほかの人の番には操作できない', () => {
  const original = Math.random;
  Math.random = makeRandom(4);
  try {
    const names = ['ホスト', 'A', 'B', 'CPU1'], updates = {}, guests = {};
    const timers = [], realTimeout = globalThis.setTimeout;
    globalThis.setTimeout = fn => { timers.push(fn); return 0; };
    try {
      const session = createSession({
        rules, chooseAction, players: ['me', 'guest', 'guest', 'cpu'], newGame: previous => rules.setup({ names }, previous),
        onUpdate: update => { updates[0] = update; },
        sendToGuest: (message, seat) => guests[seat].receiveUpdate(JSON.parse(JSON.stringify(message)))
      });
      for (const seat of [1, 2]) guests[seat] = createGuestSession({
        onUpdate: update => { updates[seat] = update; },
        send: message => session.receive(JSON.parse(JSON.stringify(message.action)), seat)
      });
      session.start();
      let moves = 0;
      const moved = new Set();
      for (; moves < 400 && !updates[0].result; moves++) {
        const state = session.getState(), turn = state.turn;
        for (const seat of [0, 1, 2]) {
          updates[seat].view.hands.forEach((hand, i) => assert.equal(Array.isArray(hand), i === seat));
          assert.equal(updates[seat].actions.length > 0, seat === turn);
          if (seat !== turn) {
            assert.equal(seat ? session.receive({ type: 'draw' }, seat) : session.act({ type: 'draw' }), false, '人の番に引けた');
          }
        }
        assert.equal(session.receive({ type: 'draw' }, 0), false, 'ホストの席を名乗れた');
        assert.equal(session.receive({ type: 'draw' }, 3), false, 'CPU の席を名乗れた');
        assert.equal(session.getState(), state);
        moved.add(turn);
        if (turn === 3) timers.at(-1)();
        else if (moves === 30) { /* 途中で A が抜けたら、CPU が続ける */ break; }
        else (turn ? guests[turn] : session).act(pick(updates[turn].actions, Math.random));
      }
      assert.deepEqual([...moved].sort(), [0, 1, 2, 3]);
      session.replaceWithCpu(1, state => ({ ...state, names: ['ホスト', 'A(CPU)', 'B', 'CPU1'] }));
      assert.equal(session.receive({ type: 'draw' }, 1), false, '抜けた人が操作できた');
      for (; moves < 3000 && !updates[0].result; moves++) {
        const turn = session.getState().turn;
        if (turn === 1 || turn === 3) timers.at(-1)();
        else {
          const { view } = updates[turn];
          for (const action of [].concat(chooseAction(view))) (turn ? guests[turn] : session).act(action);
        }
      }
      assert.ok(updates[0].result, '終わらない');
      assert.deepEqual(updates[2].result, updates[0].result);
      const scores = session.getState().scores;
      session.start();
      assert.deepEqual(session.getState().scores, scores, '得点が引き継がれない');
      assert.equal(updates[2].result, null);
    } finally { globalThis.setTimeout = realTimeout; }
  } finally { Math.random = original; }
});
