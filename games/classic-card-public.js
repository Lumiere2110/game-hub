(function (root) {
  'use strict';

  const unsigned = value => Number.isSafeInteger(value) && value >= 0;
  const boundedArray = (values, size, check) =>
    Array.isArray(values) && values.length === size && [...values].every(check);
  const publicSeats = (values, n) => Array.isArray(values) && values.length <= n &&
    [...values].every(seat => unsigned(seat) && seat < n) && new Set(values).size === values.length;
  const daifugoCard = /^(?:JK|[SHDC](?:[3-9]|1[0-5]))$/;
  const sevensCard = /^[SHDC](?:[1-9]|1[0-3])$/;
  const validCard = (card, pattern) => typeof card === 'string' && pattern.test(card);
  const cardList = (list, max, pattern) => Array.isArray(list) && list.length <= max &&
    [...list].every(card => validCard(card, pattern)) && new Set(list).size === list.length;
  const titles = new Set([null, 'daifugo', 'fugo', 'heimin', 'hinmin', 'daihinmin']);

  function validateTable(view, phases, endPhase) {
    if (!view || !Array.isArray(view.names)) return null;
    const { names, handCounts, phase, turn } = view;
    const n = names.length;
    if (n < 2 || n > 6 || ![...names].every(name => typeof name === 'string' && name.length <= 32) ||
        !boundedArray(handCounts, n, count => unsigned(count) && count <= 53) ||
        !phases.includes(phase) ||
        (!(unsigned(turn) && turn < n) && !(phase === endPhase && turn === -1))) return null;
    return { names: [...names], handCounts: [...handCounts], phase, turn };
  }

  function publicTable(state, seats) {
    return {
      names: seats.map(seat => seat.name),
      handCounts: state.hands.map(hand => hand.length),
      phase: state.phase,
      turn: state.turn
    };
  }

  function validateDaifugo(view) {
    const table = validateTable(view, ['exchange', 'play', 'roundEnd'], 'roundEnd');
    if (!table) return null;
    const n = table.names.length;
    const { round, points, prevTitles, field, passed, order, fouls, rev, jback, bind } = view;
    if (!unsigned(round) || round < 1 || !boundedArray(points, n, unsigned) ||
        !boundedArray(view.titles, n, title => titles.has(title)) ||
        !boundedArray(prevTitles, n, title => titles.has(title)) ||
        !boundedArray(passed, n, value => typeof value === 'boolean') ||
        !publicSeats(order, n) || !publicSeats(fouls, n) ||
        typeof rev !== 'boolean' || typeof jback !== 'boolean' ||
        !bind || typeof bind !== 'object' ||
        (field !== null && (!field || !unsigned(field.by) || field.by >= n ||
          !cardList(field.cards, 53, daifugoCard) || !field.cards.length))) return null;
    const publicBind = {};
    if (bind.num === true) publicBind.num = true;
    if (bind.parity === 0 || bind.parity === 1) publicBind.parity = bind.parity;
    if (typeof bind.suit === 'string' && /^[SHDC]{1,13}$/.test(bind.suit)) publicBind.suit = bind.suit;

    return { ...table, round, points: [...points], prevTitles: [...prevTitles], titles: [...view.titles],
      passed: [...passed], order: [...order], fouls: [...fouls], rev, jback, bind: publicBind,
      field: field && { by: field.by, cards: [...field.cards] } };
  }

  function projectDaifugo(state, seats) {
    return validateDaifugo({
      ...publicTable(state, seats),
      round: state.round, points: state.points, prevTitles: state.prevTitles, titles: state.titles,
      passed: state.passed, order: state.order, fouls: state.fouls, rev: state.rev, jback: state.jback, bind: state.bind,
      field: state.field && { by: state.field.by, cards: state.field.play.cards }
    });
  }

  function validateSevens(view) {
    const table = validateTable(view, ['play', 'over'], 'over');
    if (!table) return null;
    const n = table.names.length;
    const { placed, passes, finished, out, last } = view;
    if (!cardList(placed, 52, sevensCard) ||
        !boundedArray(passes, n, value => unsigned(value) && value <= 3) ||
        !publicSeats(finished, n) || !publicSeats(out, n) ||
        (table.phase === 'over' && finished.length + out.length === 0) ||
        (last !== null && !placed.includes(last))) return null;

    return { ...table, placed: [...placed].sort(), passes: [...passes],
      finished: [...finished], out: [...out], last };
  }

  function projectSevens(state, seats) {
    return validateSevens({
      ...publicTable(state, seats), placed: state.placed, passes: state.passes,
      finished: state.finished, out: state.out, last: state.last
    });
  }

  root.ClassicCardPublic = Object.freeze({
    daifugo: Object.freeze({ project: projectDaifugo, validate: validateDaifugo }),
    sevens: Object.freeze({ project: projectSevens, validate: validateSevens })
  });
})(globalThis);
