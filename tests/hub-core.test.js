import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import vm from 'node:vm';
import '../games/hub-core.js';
import '../games/uno-public.js';
import '../games/classic-card-public.js';
import '../games/board-public.js';

const hub = globalThis.GameHub;
const root = join(import.meta.dirname, '..');
const index = readFileSync(join(root, 'index.html'), 'utf8');
const scripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const catalogScript = readFileSync(join(root, 'games/hub-catalog.js'), 'utf8');
const cards = scripts.find(script => script.includes('const catalog =')).split('  const categories')[0];
const catalog = vm.runInNewContext(catalogScript + cards + '\ncatalog', { GameHub: { ...hub }, UnoPublic: globalThis.UnoPublic, ClassicCardPublic: globalThis.ClassicCardPublic, BoardPublic: globalThis.BoardPublic });

test('all game pages keep their canonical URL and registered party mode', () => {
  const pages = readdirSync(join(root, 'games')).filter(name => name.endsWith('.html')).sort();
  assert.deepEqual(Array.from(catalog.games, game => game.id + '.html').sort(), pages);
  for (const game of catalog.games) {
    assert.equal(catalog.byHref(game.href), game);
    assert.equal(game.spectatorPolicy, ['othello', 'gomoku', 'go', 'chess', 'shogi', 'gungi', 'uno', 'daifugo', 'sevens'].includes(game.id) ? 'public' : 'disabled');
    const page = readFileSync(join(root, game.href), 'utf8');
    // ルールと画面を分けたゲームは、組み立て役（core/duel.js や speed/game.js など）が登録する
    assert.equal(/HubParty\.register|create(Duel|CardTable|PartyTable|FallingDuel|SpeedGame|LudoGame)\(/.test(page), game.partyPolicy === 'legacy-room');
  }
  assert.equal(catalog.get('breakout').partyMode, 'local');
  assert.throws(() => hub.createCatalog([catalog.games[0], catalog.games[0]]), /duplicate/);
  for (const script of scripts) new vm.Script(script);
});

const game = catalog.get('othello');
const seats = [
  { id: 'first', role: 'p0', actor: 'human' },
  { id: 'second', role: 'p1', actor: 'human' }
];

test('launch checks supported modes, seat counts, roles and duplicate occupants', () => {
  assert.equal(hub.createLaunch(game, { launchId: 'new', mode: 'online', seats }).gameId, 'othello');
  assert.equal(hub.createLaunch(game, { launchId: 'new', mode: 'local', seats }).mode, 'local');
  assert.equal(hub.createLaunch(game, { launchId: 'new', mode: 'cpu',
    seats: [seats[0], { ...seats[1], actor: 'cpu' }] }).mode, 'cpu');
  for (const invalid of [[seats[0]], [seats[0], seats[0]], [seats[0], { ...seats[1], role: 'wait' }]]) {
    assert.throws(() => hub.createLaunch(game, { launchId: 'new', mode: 'online', seats: invalid }), /Invalid launch/);
  }
  assert.throws(() => hub.createLaunch(catalog.get('breakout'), { launchId: 'new', mode: 'online', seats }), /Invalid launch/);
});

test('only the current game host can report a room and waiting members receive no code', () => {
  const config = hub.createLaunch(game, { launchId: 'new', mode: 'online', seats });
  const state = { phase: 'playing', launch: { id: 'new', config, code: 'AB42', gameHost: 'first' } };
  const message = { id: 'othello3-room-AB42', launchId: 'new' };
  assert.ok(hub.acceptRoom(state, 'first', message, game));
  assert.ok(!hub.acceptRoom(state, 'second', message, game));
  assert.ok(!hub.acceptRoom(state, 'first', { ...message, launchId: 'old' }, game));
  assert.ok(!hub.acceptRoom(state, 'first', { ...message, id: 'uno-room-AB42' }, game));
  assert.equal(hub.stateForMember(state, 'waiting').launch.code, null);
  assert.equal(hub.stateForMember(state, 'second').launch.code, 'AB42');
});

test('parent bridge rejects another source, origin, launch, version or old screen mirror message', () => {
  const source = {};
  const origin = 'https://example.test';
  const event = { origin, source, data: hub.frameMessage('new', { type: 'ready' }) };
  const accept = value => hub.isFrameMessage(value, source, origin, 'new', ['ready']);
  assert.ok(accept(event));
  assert.ok(!accept({ ...event, source: {} }));
  assert.ok(!accept({ ...event, origin: 'https://elsewhere.test' }));
  for (const change of [{ launchId: 'old' }, { protocolVersion: 0 }, { type: 'frame' }]) {
    assert.ok(!accept({ ...event, data: { ...event.data, ...change } }));
  }
  assert.ok(!index.includes('spec-frame'));
});

const origin = 'https://example.test';
function legacyFrame(embedded = true) {
  const source = readFileSync(join(root, 'games/common.js'), 'utf8');
  const window = new EventEmitter();
  const document = new EventEmitter();
  const outgoing = [];
  const peers = [];
  class Peer extends EventEmitter {
    constructor(id) { super(); this.id = id; peers.push(this); }
    destroy() { this.destroyed = true; this.emit('close'); }
  }
  window.Peer = Peer;
  window.parent = embedded ? { postMessage: (message, target) => outgoing.push({ message, target }) } : window;
  window.addEventListener = window.on.bind(window);
  document.addEventListener = document.on.bind(document);
  document.createElement = () => ({});
  document.head = { appendChild() {} };
  document.body = {};
  document.readyState = 'loading';
  document.getElementById = () => null;
  document.documentElement = { classList: { add() {} } };
  vm.runInNewContext(source, { window, document, MutationObserver: class { observe() {} }, location: { origin, search: '?party=1&t=new' }, URLSearchParams });
  return { window, document, outgoing, peers, deliver(message, overrides) {
    window.emit('message', { source: window.parent, origin,
      data: hub.frameMessage('new', message), ...overrides });
  } };
}

test('legacy host reports an open PeerJS room and disposes its peer on exit', () => {
  const frame = legacyFrame();
  frame.window.HubParty.register({
    host(name) { assert.equal(name, 'Host'); new frame.window.Peer('othello3-room-AB42'); },
    join() { assert.fail('host must not join'); }
  });
  frame.document.emit('DOMContentLoaded');
  assert.equal(frame.outgoing[0].message.type, 'ready');
  frame.deliver({ type: 'init', gameHost: true, mode: 'online', name: 'Host' });
  assert.equal(frame.outgoing.length, 1);
  frame.peers[0].emit('open', frame.peers[0].id);
  assert.equal(frame.outgoing[1].message.type, 'roomReady');
  assert.equal(frame.outgoing[1].message.id, 'othello3-room-AB42');
  assert.equal(frame.outgoing[1].target, origin);
  frame.deliver({ type: 'init', gameHost: true, mode: 'online', name: 'Host' });
  assert.equal(frame.peers.length, 1);
  frame.window.emit('pagehide');
  assert.ok(frame.peers[0].destroyed);
  frame.peers[0].emit('open', frame.peers[0].id);
  assert.equal(frame.outgoing.length, 2);
});

test('legacy guest joins once, whether code arrives with init or later', () => {
  for (const codeAtInit of [false, true]) {
    const frame = legacyFrame();
    const calls = [];
    frame.window.HubParty.register({ host() { assert.fail('guest must not host'); },
      join: (...args) => calls.push(args) });
    frame.document.emit('DOMContentLoaded');
    frame.deliver({ type: 'init', mode: 'online', name: 'Guest', code: codeAtInit ? 'AB42' : null });
    frame.deliver({ type: 'room', code: 'NOPE' }, { origin: 'https://elsewhere.test' });
    frame.deliver({ type: 'room', code: 'NOPE' }, { source: {} });
    assert.equal(calls.length, Number(codeAtInit));
    frame.deliver({ type: 'room', code: 'AB42' });
    frame.deliver({ type: 'room', code: 'AB42' });
    assert.deepEqual(calls, [['Guest', 'AB42']]);
  }
  const standalone = legacyFrame(false);
  assert.equal(standalone.window.HubParty.inParty, false);
  standalone.document.emit('DOMContentLoaded');
  assert.equal(standalone.outgoing.length, 0);
});

test('session releases its driver and ignores updates and input after disposal', () => {
  let update;
  let unsubscribed = 0;
  let disposed = 0;
  const session = hub.createSession({
    getView: () => 0,
    dispatch(action) { update(action); },
    subscribe(listener) { update = listener; return () => unsubscribed++; },
    dispose() { disposed++; }
  });
  const received = [];
  session.subscribe(value => received.push(value));
  session.dispatch(1);
  session.dispose();
  session.dispose();
  update(2);
  assert.deepEqual(session.dispatch(3), { ok: false, reason: 'disposed' });
  assert.deepEqual(received, [1]);
  assert.equal(session.getView(), 1);
  assert.equal(unsubscribed, 1);
  assert.equal(disposed, 1);
});




test('only the launch host can publish an allowlisted Othello spectator DTO', () => {
  const config = hub.createLaunch(game, { launchId: 'new', mode: 'online', seats });
  const state = { phase: 'playing', launch: { id: 'new', config, code: 'ABC234',
    admission: 'private', gameHost: 'first' } };
  const view = { board: Array.from({ length: 8 }, () => Array(8).fill(0)), turn: 1, action: 'hidden' };
  const message = { launchId: 'new', sequence: 1, view };
  const snapshot = hub.acceptPublicSnapshot(state, 'first', message, game);
  assert.deepEqual(Object.keys(snapshot.view), ['board', 'turn']);
  assert.equal(hub.acceptPublicSnapshot(state, 'second', message, game), null);
  assert.equal(hub.acceptPublicSnapshot(state, 'first', { ...message, launchId: 'old' }, game), null);
  assert.equal(hub.acceptPublicSnapshot(state, 'first', { ...message, view: { board: [], turn: 1 } }, game), null);
  const spectator = hub.stateForMember(state, 'spectator');
  assert.equal(spectator.launch.code, null);
  assert.equal(spectator.launch.admission, null);
});

test('UNO spectator party packets contain only the newest public state and no access details', () => {
  const uno = catalog.get('uno');
  const players = seats.map(seat => ({ ...seat, role: 'play' }));
  const config = hub.createLaunch(uno, { launchId: 'uno-game', mode: 'online', seats: players });
  const state = { phase: 'playing', launch: { id: 'uno-game', config, gameHost: 'first',
    code: 'PLAYER-ONLY-CODE', admission: 'PLAYER-ONLY-ADMISSION' } };
  const view = { names: ['One', 'Two'], handCounts: [7, 7], scores: [0, 0], deckCount: 93,
    discard: { c: 'R', v: '0', id: 'PRIVATE-ID' }, turn: 1, direction: 1, phase: 'play',
    color: 'R', pending: 0, winner: null, gained: 0, deck: ['SECRET-DECK'], hands: [['SECRET-HAND']] };
  const message = { launchId: 'uno-game', sequence: 1, view };
  assert.equal(hub.acceptPublicSnapshot(state, 'spectator', message, uno), null);
  state.launch.publicView = hub.acceptPublicSnapshot(state, 'first', message, uno);
  assert.equal(hub.acceptPublicSnapshot(state, 'first', message, uno), null);
  const spectatorPacket = hub.stateForMember(state, 'spectator');
  assert.equal(spectatorPacket.launch.publicView.view.deckCount, 93);
  assert.deepEqual(spectatorPacket.launch.publicView.view.discard, { c: 'R', v: '0' });
  assert.doesNotMatch(JSON.stringify(spectatorPacket), /SECRET-|PRIVATE-|PLAYER-ONLY-/);
  assert.equal(hub.stateForMember(state, 'second').launch.code, 'PLAYER-ONLY-CODE');
});

for (const id of ['daifugo', 'sevens']) {
  test(id + ' party forwards only the game host’s public snapshot to spectators', () => {
    const game = catalog.get(id);
    const config = hub.createLaunch(game, { launchId: 'cards', mode: 'online',
      seats: seats.map(seat => ({ ...seat, role: 'play' })) });
    const state = { phase: 'playing', launch: { id: 'cards', config, gameHost: 'first',
      code: 'PLAYER-ONLY-CODE', admission: 'PLAYER-ONLY-ADMISSION' } };
    const view = { names: ['One', 'Two'], handCounts: [7, 7], turn: 1, phase: 'play',
      ...(id === 'daifugo' ? {
        round: 1, points: [0, 0], prevTitles: [null, null], titles: [null, null],
        passed: [false, false], order: [], fouls: [], rev: false, jback: false, bind: {}, field: null
      } : { placed: ['D7'], passes: [3, 3], finished: [], out: [], last: null }),
      hands: [['SECRET-HAND']], deck: ['SECRET-DECK'], gives: [{ got: ['SECRET-EXCHANGE'] }] };
    const message = { launchId: 'cards', sequence: 1, view };
    assert.equal(hub.acceptPublicSnapshot(state, 'spectator', message, game), null);
    assert.equal(hub.acceptPublicSnapshot(state, 'first', { ...message, launchId: 'old' }, game), null);
    const snapshot = hub.acceptPublicSnapshot(state, 'first', message, game);
    assert.ok(snapshot);
    state.launch.publicView = snapshot;
    const spectator = hub.stateForMember(state, 'spectator');
    assert.deepEqual(spectator.launch.publicView.view.handCounts, [7, 7]);
    assert.doesNotMatch(JSON.stringify(spectator), /SECRET-|PLAYER-ONLY-/);
    assert.equal(hub.stateForMember(state, 'second').launch.code, 'PLAYER-ONLY-CODE');
  });
}
