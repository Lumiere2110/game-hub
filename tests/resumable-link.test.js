import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResumableLink } from '../games/core/resumable-link.js';

function transport() {
  const sent = [];
  return {
    sent,
    handlers: null,
    host(handlers) { this.handlers = handlers; },
    join(code, handlers) { this.handlers = handlers; handlers.onOpen(); },
    send(packet) { sent.push(packet); },
    drop() {},
    close() { this.handlers = null; }
  };
}

const hello = fields => ({ type: 'hello', version: 1, ...fields });

test('host gates entry, pauses on loss and resumes only with the original credential', t => {
  const net = transport(), states = [], received = [];
  let link;
  link = createResumableLink(net, {
    onStatus(state) {
      states.push(state);
      if (state === 'resumed') link.send({ type: 'snapshot', revision: 7 });
    },
    onData: data => received.push(data), makeCredential: () => 'original'
  });
  t.after(link.close);
  link.host('assigned-party');
  net.handlers.onData(hello({ admission: 'wrong' }));
  assert.equal(net.sent.at(-1).type, 'rejected');
  net.handlers.onData(hello({ admission: 'assigned-party' }));
  assert.equal(net.sent.at(-1).credential, 'original');
  net.handlers.onClose();
  assert.equal(states.at(-1), 'reconnecting');
  assert.equal(link.ready, false);
  net.handlers.onData({ type: 'action', version: 1 });
  assert.equal(received.length, 0);
  net.handlers.onData(hello({ admission: 'assigned-party', credential: 'wrong' }));
  assert.equal(net.sent.at(-1).type, 'rejected');
  net.handlers.onData(hello({ admission: 'assigned-party', credential: 'original' }));
  assert.equal(states.at(-1), 'resumed');
  assert.equal(net.sent.at(-1).type, 'snapshot');
  assert.equal(net.sent.at(-1).revision, 7);
});

test('returning guest uses saved credential and accepts host state after welcome', t => {
  const net = transport(), received = [], saved = [];
  const link = createResumableLink(net, {
    onStatus() {}, onData: data => received.push(data),
    getCredential: () => 'existing', saveCredential: (...args) => saved.push(args)
  });
  t.after(link.close);
  link.join('ABC234', 'party');
  assert.deepEqual(net.sent[0], hello({ admission: 'party', credential: 'existing' }));
  net.handlers.onData({ type: 'snapshot', version: 1 });
  assert.equal(received.length, 0);
  net.handlers.onData({ type: 'welcome', version: 1, credential: 'wrong' });
  assert.equal(link.ready, false);
  net.handlers.onData({ type: 'welcome', version: 1, credential: 'existing' });
  net.handlers.onData({ type: 'snapshot', version: 1, revision: 7 });
  assert.deepEqual(saved, [['ABC234', 'existing']]);
  assert.equal(received[0].revision, 7);
});

test('host releases the room when the reconnect window expires', async () => {
  const net = transport(), states = [];
  const link = createResumableLink(net, {
    onStatus: state => states.push(state), onData() {}, makeCredential: () => 'original', graceMs: 15
  });
  try {
    link.host(null);
    net.handlers.onData(hello({}));
    net.handlers.onClose();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(net.handlers, null);
    assert.equal(states.at(-1), 'expired');
  } finally { link.close(); }
});

test('guest automatically opens a fresh transport after losing the established channel', async t => {
  const net = transport(), states = [];
  const link = createResumableLink(net, {
    onStatus: state => states.push(state), onData() {}, graceMs: 1000
  });
  t.after(link.close);
  link.join('ABC234', 'party');
  net.handlers.onData({ type: 'welcome', version: 1, credential: 'existing' });
  const oldHandlers = net.handlers;
  oldHandlers.onClose();
  assert.equal(states.at(-1), 'reconnecting');
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.notEqual(net.handlers, oldHandlers);
  assert.deepEqual(net.sent.at(-1), hello({ admission: 'party', credential: 'existing' }));
  net.handlers.onData({ type: 'welcome', version: 1, credential: 'existing' });
  assert.equal(states.at(-1), 'ready');
});
