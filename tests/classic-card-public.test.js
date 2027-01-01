import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../games/classic-card-public.js';

const { daifugo, sevens } = globalThis.ClassicCardPublic;
const seats = [{ id: 'PRIVATE-PEER', name: 'One' }, { id: 'PRIVATE-PEER-2', name: 'Two' }];

function daifugoState() {
  return {
    hands: [['H4', 'H5'], ['S3', 'JK']], deck: ['C14', 'H15'], phase: 'exchange', turn: 1,
    round: 2, points: [2, 0], prevTitles: ['daifugo', 'daihinmin'], titles: [null, null],
    passed: [false, false], order: [], fouls: [], rev: false, jback: false,
    bind: { parity: 0, suit: 'H', other: ['PRIVATE-BIND'] },
    field: { by: 1, play: { cards: ['D9'], debug: 'PRIVATE-FIELD' } },
    gives: [{ from: 0, to: 1, got: ['H4', 'H5'] }], pending: { p: 0, cards: ['S3'] },
    log: ['PRIVATE-EXCHANGE'], flash: 'PRIVATE-FLASH'
  };
}

function sevensState() {
  return {
    hands: [['H4', 'H5'], ['S3', 'S4']], deck: ['C12', 'H13'], phase: 'play', turn: 1,
    board: { internal: 'PRIVATE-BOARD' }, placed: ['C7', 'D7', 'S7', 'H7', 'H6'],
    passes: [3, 2], finished: [], out: [], last: 'H6', burst: ['PRIVATE-BURST'], log: 'PRIVATE-LOG'
  };
}

for (const [game, adapter, makeState] of [['daifugo', daifugo, daifugoState], ['sevens', sevens, sevensState]]) {
  test(game + ' public snapshot is independent of concealed card values and deck order', () => {
    const gameState = makeState();
    const view = adapter.project(gameState, seats);
    assert.ok(view);
    assert.deepEqual(view.handCounts, [2, 2]);
    assert.equal(view.turn, 1);
    const modified = makeState();
    modified.hands = [['D12', 'D13'], ['D4', 'D5']];
    modified.deck.reverse();
    assert.deepEqual(adapter.project(modified, seats), view);
    const serialized = JSON.stringify(view);
    for (const secret of gameState.hands.flat().concat(gameState.deck)) assert.ok(!serialized.includes(secret));
    assert.doesNotMatch(serialized, /PRIVATE-|"(?:hands|deck|gives|pending|burst|log|board)"/);
    assert.deepEqual(adapter.validate({ ...gameState, ...view }), view);
    assert.equal(adapter.validate({ ...view, handCounts: gameState.hands }), null);
  });
}

test('Daifugo leaves exchange, local-rule selections and past tricks out of the public state', () => {
  const game = daifugoState();
  const view = daifugo.project(game, seats);
  assert.equal(view.phase, 'exchange');
  assert.deepEqual(view.field, { by: 1, cards: ['D9'] });
  assert.deepEqual(view.bind, { parity: 0, suit: 'H' });
  assert.equal(daifugo.validate({ ...view, field: { by: 1, cards: ['PRIVATE'] } }), null);
  const end = daifugo.project({ ...game, phase: 'roundEnd', order: [0, 1], titles: game.prevTitles }, seats);
  assert.deepEqual(end.order, [0, 1]);
  assert.deepEqual(end.handCounts, [2, 2]);
  assert.doesNotMatch(JSON.stringify(end), /H4|H5|S3|JK|PRIVATE/);
});

test('Sevens exposes only cards already placed on the public table and ignores private placement metadata', () => {
  const game = sevensState();
  const view = sevens.project(game, seats);
  assert.deepEqual(view.placed, ['C7', 'D7', 'H6', 'H7', 'S7']);
  assert.equal(sevens.validate({ ...view, last: 'H4' }), null);
  const end = sevens.project({ ...game, phase: 'over', finished: [0], out: [1], hands: [['H4'], []] }, seats);
  assert.deepEqual(end.finished, [0]);
  assert.deepEqual(end.out, [1]);
  assert.deepEqual(end.handCounts, [1, 0]);
  assert.doesNotMatch(JSON.stringify(end), /H4|PRIVATE/);
});
