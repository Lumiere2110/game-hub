import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../games/uno-public.js';

const { project, validate } = globalThis.UnoPublic;
const seats = [{ id: 'PRIVATE-PEER', name: '黒' }, { id: 'PRIVATE-PEER-2', name: '白' }];

function state() {
  return {
    hands: [[{ id: 'PRIVATE-HAND-1', c: 'R', v: '4' }], [{ id: 'PRIVATE-HAND-2', c: 'G', v: '5' }]],
    deck: [{ id: 'PRIVATE-TOP-DECK', c: 'B', v: '1' }, { id: 'PRIVATE-NEXT-DECK', c: 'W', v: 'W4' }],
    discard: [{ id: 'PRIVATE-PAST-DISCARD', c: 'R', v: '0' }, { id: 'PRIVATE-CARD-ID', c: 'Y', v: '2' }],
    drawn: { id: 'PRIVATE-DRAW', c: 'Y', v: '3' },
    logs: ['PRIVATE-LOG'], uno: [false, true], scores: [0, 0], turn: 1, dir: -1,
    phase: 'play', color: 'Y', pending: 0, winner: null, gained: 0
  };
}

test('UNO snapshots depend on counts, not private cards or the order of the deck', () => {
  const original = state();
  const view = project(original, seats);
  assert.deepEqual(view, {
    names: ['黒', '白'], handCounts: [1, 1], scores: [0, 0], deckCount: 2,
    discard: { c: 'Y', v: '2' }, turn: 1, direction: -1, phase: 'play', color: 'Y',
    pending: 0, winner: null, gained: 0
  });
  const modified = state();
  modified.hands[0][0] = { id: 'OTHER-PRIVATE-HAND', c: 'G', v: '7' };
  modified.deck.reverse();
  modified.drawn = null;
  assert.deepEqual(project(modified, seats), view);
  assert.ok(!JSON.stringify(view).includes('PRIVATE-'));
});

test('UNO snapshot drops private fields even at the end of a round', () => {
  const game = state();
  game.phase = 'over';
  game.winner = 1;
  game.gained = 4;
  game.hands[1] = [];
  const view = project(game, seats);
  assert.deepEqual(view.handCounts, [1, 0]);
  assert.equal(view.winner, 1);
  assert.deepEqual(validate({
    ...view, hands: game.hands, deck: game.deck, drawn: game.drawn, logs: game.logs,
    discard: game.discard.at(-1)
  }), view);
  assert.equal(validate({ ...view, handCounts: game.hands }), null);
  assert.equal(validate({ ...view, deckCount: game.deck }), null);
  assert.equal(validate({ ...view, handCounts: Array(2) }), null);
});
