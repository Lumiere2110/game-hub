// 盤ゲーム5本の、観戦者に見せてよい情報。
// 形が正しいものだけを、決めた項目だけ写して返す（おかしな内容なら null）。
// ゲームの送信前と、ハブが観戦者へ配る前の両方で使う。
(function (root) {
  'use strict';

  const isObject = value => Boolean(value) && typeof value === 'object';
  const count = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
  const list = (value, size, check) => Array.isArray(value) && value.length === size && [...value].every(check);

  // マスの場所 { r, c }
  const square = (value, size) => isObject(value) && count(value.r, size - 1) && count(value.c, size - 1);
  const copySquare = value => value && { r: value.r, c: value.c };
  // 最後の手 { from, to }。from は、将棋で駒を打ったときだけ null
  const lastMove = (value, size, canDrop) => value === null || (isObject(value) && square(value.to, size) &&
    (square(value.from, size) || (canDrop && value.from === null)));
  const copyLast = value => value && { from: copySquare(value.from), to: copySquare(value.to) };
  const piece = (value, types, colors) => isObject(value) && types.includes(value.type) && colors.includes(value.color);

  function gomoku(view) {
    if (!isObject(view) || ![1, 2].includes(view.turn) || !(view.last === null || square(view.last, 15)) ||
        !list(view.board, 15, row => list(row, 15, cell => count(cell, 2)))) return null;
    return { board: view.board.map(row => [...row]), turn: view.turn, last: copySquare(view.last) };
  }

  function go(view) {
    if (!isObject(view) || ![1, 2].includes(view.turn) || !(view.last === null || square(view.last, 9)) ||
        !list(view.board, 81, cell => count(cell, 2)) || !count(view.passStreak, 2) ||
        !isObject(view.captures) || ![1, 2].every(seat => count(view.captures[seat], 100000))) return null;
    return { board: [...view.board], turn: view.turn, last: copySquare(view.last), passStreak: view.passStreak,
      captures: { 1: view.captures[1], 2: view.captures[2] } };
  }

  function chess(view) {
    const rights = ['wk', 'wq', 'bk', 'bq'];
    if (!isObject(view) || !['w', 'b'].includes(view.turn) || !lastMove(view.last, 8, false) ||
        !list(view.board, 64, cell => cell === null || piece(cell, ['k', 'q', 'r', 'b', 'n', 'p'], ['w', 'b'])) ||
        !isObject(view.castling) || !rights.every(name => typeof view.castling[name] === 'boolean') ||
        !(view.ep === null || square(view.ep, 8)) || !count(view.halfmove, 1000)) return null;
    return { board: view.board.map(cell => cell && { type: cell.type, color: cell.color }), turn: view.turn,
      castling: Object.fromEntries(rights.map(name => [name, view.castling[name]])),
      ep: copySquare(view.ep), halfmove: view.halfmove, last: copyLast(view.last) };
  }

  function shogi(view) {
    const inHand = ['p', 'l', 'n', 's', 'g', 'b', 'r'];
    if (!isObject(view) || !['s', 'g'].includes(view.turn) || !lastMove(view.last, 9, true) ||
        !list(view.board, 81, cell => cell === null ||
          (piece(cell, [...inHand, 'k'], ['s', 'g']) && typeof cell.promoted === 'boolean')) ||
        !isObject(view.hand) || !['s', 'g'].every(color => isObject(view.hand[color]) &&
          inHand.every(type => count(view.hand[color][type], 18)))) return null;
    const copyHand = hand => Object.fromEntries(inHand.map(type => [type, hand[type]]));
    return { board: view.board.map(cell => cell && { type: cell.type, color: cell.color, promoted: cell.promoted }),
      turn: view.turn, hand: { s: copyHand(view.hand.s), g: copyHand(view.hand.g) }, last: copyLast(view.last) };
  }

  function gungi(view) {
    const types = ['sui', 'taishou', 'yumi', 'samurai', 'ninja', 'kiba', 'hei', 'toride'];
    if (!isObject(view) || !['s', 'g'].includes(view.turn) || !lastMove(view.last, 9, false) ||
        !list(view.cells, 81, stack => Array.isArray(stack) && stack.length <= 3 &&
          [...stack].every(cell => piece(cell, types, ['s', 'g'])))) return null;
    return { cells: view.cells.map(stack => stack.map(cell => ({ type: cell.type, color: cell.color }))),
      turn: view.turn, last: copyLast(view.last) };
  }

  root.BoardPublic = Object.freeze({ gomoku, go, chess, shogi, gungi });
})(globalThis);
