// 通信（games/core/net.js）のテスト。本物の PeerJS の代わりに、小さな偽物（fake-peer.js）を使う。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fake, settle } from './fake-peer.js';
import { createNet } from '../games/core/net.js';

// 呼ばれたことを順に書き留める handlers
function recorder() {
  const log = [];
  const handlers = {};
  for (const name of ['onRoom', 'onOpen', 'onData', 'onClose', 'onError']) handlers[name] = value => log.push([name, value]);
  return { log, handlers, names: () => log.map(x => x[0]) };
}
async function hostRoom(net) {
  const r = recorder();
  net.host(r.handlers);
  // 部屋ができるか、あきらめるまで待つ（最大5秒）
  for (let i = 0; i < 50 && r.log.length === 0; i++) await new Promise(done => setTimeout(done, 100));
  return { ...r, code: r.log[0][1] };
}

test('部屋を作って入り、送り合い、切れたら相手だけに知らせる', async () => {
  const a = createNet('game'), b = createNet('game');
  const host = await hostRoom(a), guest = recorder();
  assert.match(host.code, /^[A-Z2-9]$/);
  b.join(host.code, guest.handlers);
  await settle();
  a.send({ n: 1 }); b.send({ n: 2 });
  await settle();
  assert.deepEqual(host.log.slice(1), [['onOpen', undefined], ['onData', { n: 2 }]]);
  assert.deepEqual(guest.log, [['onOpen', undefined], ['onData', { n: 1 }]]);
  assert.ok(a.connected && b.connected);
  b.close();
  await settle();
  assert.equal(host.names().at(-1), 'onClose');
  assert.equal(guest.names().includes('onClose'), false, '自分で切ったのに知らせが来た');
  assert.equal(a.connected, false);
  a.close();
});

test('2人そろった部屋には、3人目は入れない', async () => {
  const a = createNet('game'), b = createNet('game'), c = createNet('game');
  const host = await hostRoom(a), second = recorder(), third = recorder();
  b.join(host.code, second.handlers); await settle();
  c.join(host.code, third.handlers); await settle();
  assert.deepEqual(third.log.find(x => x[0] === 'onData'), ['onData', { type: 'full' }]);
  b.send({ still: true }); await settle();
  assert.deepEqual(host.log.at(-1), ['onData', { still: true }], '先にいた人との通信が切れた');
  [a, b, c].forEach(n => n.close());
});

test('部屋がない・名前の違うゲームどうしは、つながらずに1回だけ知らせる', async () => {
  const a = createNet('game1'), b = createNet('game2');
  const host = await hostRoom(a), guest = recorder();
  b.join(host.code, guest.handlers); await settle();
  assert.deepEqual(guest.log, [['onError', 'join']]);
  assert.deepEqual(host.names(), ['onRoom']);
  a.close(); b.close();
});

test('コードが使用中なら作り直し、ずっとだめなら知らせる', async () => {
  const a = createNet('game');
  fake.taken = 5;
  assert.deepEqual((await hostRoom(a)).names(), ['onRoom']);
  a.close();
  fake.taken = 1000;
  assert.deepEqual((await hostRoom(a)).log, [['onError', 'room']]);
  fake.taken = 0;
  a.close();
});

test('待っている途中でやめたら、後から知らせが来ない', async () => {
  const a = createNet('game'), r = recorder();
  a.host(r.handlers); a.close(); await settle();
  a.join('A', r.handlers); a.close(); await settle();
  assert.deepEqual(r.log, []);
});
