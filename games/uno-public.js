(function (root) {
  'use strict';

  const colors = ['R', 'Y', 'G', 'B'];
  const values = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'S', 'R', 'D2'];
  const unsigned = value => Number.isSafeInteger(value) && value >= 0;
  const cardsCount = value => unsigned(value) && value <= 108;

  // 同じ許可リストをゲームの送信前とハブの中継前に適用する。
  function validate(view) {
    if (!view || !Array.isArray(view.names) || view.names.length < 2 || view.names.length > 6) return null;
    const names = [...view.names];
    const n = names.length;
    const validArray = (items, check) => Array.isArray(items) && items.length === n && [...items].every(check);
    const validSeat = seat => unsigned(seat) && seat < n;
    const { discard, deckCount, turn, direction, phase, color, pending, winner, gained } = view;
    if (!names.every(name => typeof name === 'string' && name.length <= 32) ||
        !validArray(view.handCounts, cardsCount) || !validArray(view.scores, unsigned) ||
        !cardsCount(deckCount) || !validSeat(turn) || ![-1, 1].includes(direction) ||
        !['play', 'color', 'over'].includes(phase) || !colors.includes(color) ||
        !cardsCount(pending) || !unsigned(gained) ||
        (phase === 'over' ? !validSeat(winner) : winner !== null) ||
        !discard || !(discard.c === 'W' ? ['W', 'W4'].includes(discard.v) :
          colors.includes(discard.c) && values.includes(discard.v))) return null;

    return { names, handCounts: [...view.handCounts], scores: [...view.scores], deckCount,
      discard: { c: discard.c, v: discard.v }, turn, direction, phase, color, pending, winner, gained };
  }

  function project(state, seats) {
    return validate({
      names: seats.map(seat => seat.name),
      handCounts: state.hands.map(hand => hand.length),
      scores: state.scores,
      deckCount: state.deck.length,
      discard: state.discard.at(-1),
      turn: state.turn, direction: state.dir, phase: state.phase, color: state.color,
      pending: state.pending, winner: state.winner, gained: state.gained
    });
  }

  root.UnoPublic = Object.freeze({ project, validate });
})(globalThis);
