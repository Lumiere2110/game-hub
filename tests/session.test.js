// 進行役（games/core/session.js）のテスト。オセロのルールを使って確かめる。
// CPU戦・同じ画面・オンラインの3つが、同じ進行役で最後まで進むことを見る。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, createGuestSession } from '../games/core/session.js';
import { rules, BLACK, WHITE } from '../games/othello/rules.js';
import { chooseAction } from '../games/othello/cpu.js';

const PASS_MS = 1600, CPU_MS = 1000;
const pauseAfter = events => events.some(e => e.type === 'pass') ? PASS_MS : 0;
// 通信では、相手に届くのは「写し」になる。テストでも同じにする
const copy = data => JSON.parse(JSON.stringify(data));

// 毎回同じ順で出る乱数
function makePicker(seed) {
  return list => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return list[Math.floor(seed / 2147483648 * list.length)];
  };
}

// ホストと参加者をつないだ対戦を作る
function makeOnline(undo = null) {
  const sent = [];                       // ホストが送ったもの
  const host = {}, guest = {};           // それぞれの画面に最後に出た内容
  let guestSession = null;
  const hostSession = createSession({
    rules, players: { [BLACK]: 'me', [WHITE]: 'guest' }, pauseAfter, undo,
    sendToGuest: m => { sent.push(copy(m)); guestSession.receiveUpdate(copy(m)); },
    onUpdate: u => Object.assign(host, u)
  });
  guestSession = createGuestSession({
    send: m => hostSession.receive(copy(m).action),
    onUpdate: u => Object.assign(guest, u)
  });
  hostSession.start();
  return { hostSession, guestSession, host, guest, sent };
}

test('同じ画面：手番の人の操作が順番に出て、最後まで進む', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const pick = makePicker(seed);
    let now = null;
    const session = createSession({ rules, players: { [BLACK]: 'me', [WHITE]: 'me' }, onUpdate: u => { now = u; } });
    session.start();
    while (!now.result) {
      assert.equal(now.view.me, now.view.turn);
      assert.ok(now.actions.length > 0);
      assert.ok(session.act(pick(now.actions)));
    }
    assert.deepEqual(now.actions, []);
  }
});

test('CPU戦：待ち時間の後に CPU が打ち、人の番を飛ばさない', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cpuPasses = 0, humanPasses = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const pick = makePicker(seed), me = seed % 2 ? BLACK : WHITE;
    let now = null;
    const session = createSession({
      rules, chooseAction, cpuDelay: CPU_MS, pauseAfter,
      players: { [me]: 'me', [3 - me]: 'cpu' }, onUpdate: u => { now = u; }
    });
    session.start();
    while (!now.result) {
      const before = now;
      const pass = now.events.find(e => e.type === 'pass');
      if (pass) pass.seat === me ? humanPasses++ : cpuPasses++;
      if (now.view.turn === me) {
        t.mock.timers.tick(60000);
        assert.equal(now, before, '人の番なのに勝手に進んだ');
        session.act(pick(now.actions));
      } else {
        assert.deepEqual(now.actions, [], 'CPU の番なのに操作できる');
        assert.equal(session.act(rules.legalActions(session.getState(), now.view.turn)[0]), false);
        const wait = CPU_MS + pauseAfter(now.events);
        t.mock.timers.tick(wait - 1);
        assert.equal(now, before, 'CPU が早く打ちすぎた');
        t.mock.timers.tick(1);
        assert.notEqual(now, before, 'CPU が打たない');
      }
    }
  }
  assert.ok(cpuPasses + humanPasses > 0, 'パスのある対局を調べていない');
});

test('やめた後や戻した後に、予約していた CPU の手が動かない', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = null;
  const session = createSession({
    rules, chooseAction, cpuDelay: CPU_MS, players: { [BLACK]: 'me', [WHITE]: 'cpu' }, onUpdate: u => { now = u; }
  });
  session.start();
  const first = session.getState();
  session.act(now.actions[0]);
  session.restore(first);
  t.mock.timers.tick(60000);
  assert.equal(session.getState(), first, '戻した後に CPU が打った');
  session.act(now.actions[0]);
  const after = session.getState();
  session.stop();
  t.mock.timers.tick(60000);
  assert.equal(session.getState(), after, 'やめた後に CPU が打った');
});

test('オンライン：両方の画面がいつも同じ盤になり、最後まで進む', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const pick = makePicker(seed);
    const { hostSession, guestSession, host, guest } = makeOnline();
    while (!host.result) {
      const hostTurn = host.view.turn === BLACK;
      assert.equal(host.actions.length > 0, hostTurn);
      assert.equal(guest.actions.length > 0, !hostTurn);
      (hostTurn ? hostSession : guestSession).act(pick((hostTurn ? host : guest).actions));
      assert.deepEqual(guest.view.board, host.view.board);
      assert.equal(guest.view.turn, host.view.turn);
      assert.deepEqual(guest.events, host.events);
      assert.deepEqual(guest.result, host.result);
    }
  }
});

test('オンライン：ホストの番に届いた操作や、おかしな操作は断る', () => {
  const { hostSession, guest, sent } = makeOnline();
  const before = hostSession.getState();
  for (const bad of [rules.legalActions(before, BLACK)[0], null, undefined, 'x', { type: 'place', r: 99, c: 0 }]) {
    assert.equal(hostSession.receive(bad), false);
  }
  assert.equal(hostSession.getState(), before);
  assert.equal(sent.length, 6, '断ったときは今の状態を送り直す');
  assert.deepEqual(guest.view.board, before.board);
});

test('オンライン：参加者は返事が来るまで続けて操作できない', () => {
  const sent = [], shown = [];
  const session = createGuestSession({ send: m => sent.push(m), onUpdate: u => shown.push(u) });
  const action = { type: 'place', r: 2, c: 3 };
  assert.equal(session.act(action), false, 'まだ始まっていないのに送った');
  session.receiveUpdate({ type: 'update', view: {}, events: [], actions: [action], result: null });
  assert.equal(session.act(action), true);
  assert.equal(session.act(action), false);
  assert.deepEqual(sent, [{ type: 'action', action }]);
  assert.deepEqual(shown.at(-1).actions, []);
});

test('一手戻るの記録は、成功した操作の前と後に1回ずつ呼ばれる', () => {
  const calls = [];
  const { hostSession, host } = makeOnline({ before: seat => calls.push(['before', seat]), after: ok => calls.push(['after', ok]) });
  hostSession.receive({ type: 'place', r: 2, c: 3 });       // ホストの番なので断られる
  hostSession.act(host.actions[0]);
  assert.deepEqual(calls, [['before', BLACK], ['after', true]]);
});
