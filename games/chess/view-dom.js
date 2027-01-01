// チェスの盤（HTML の要素で描く）。駒を選ぶ → 行き先を選ぶ → 操作を1つ渡す、までを受け持つ。
import { idx, isInCheck } from './rules.js';

const PIECE_GLYPH = {
  w: { k:'♔', q:'♕', r:'♖', b:'♗', n:'♘', p:'♙' },
  b: { k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟' }
};

export function createView({ onAction, showOverlay, hideOverlay }) {
  const boardEl = document.getElementById('board');
  const isAt = (square, r, c) => !!square && square.r === r && square.c === c;
  let shown = null;             // 最後に渡された内容
  let selected = null;          // 選んでいる駒の場所 { r, c }

  const targets = () => selected ? shown.actions.filter(a => isAt(a.from, selected.r, selected.c)) : [];

  function onCellClick(r, c) {
    if (shown.actions.length === 0) return;
    const moves = targets().filter(a => isAt(a.to, r, c));
    if (moves.length > 1) { askPromotion(moves); return; }
    if (moves.length === 1) { onAction(moves[0]); return; }
    const piece = shown.view.board[idx(r, c)];
    selected = piece && piece.color === shown.view.turn ? { r, c } : null;
    drawBoard();
  }

  // ポーンが奥に着いたときは、昇格する駒を選んでもらう
  function askPromotion(moves) {
    const glyphs = PIECE_GLYPH[shown.view.turn];
    const buttons = ['q', 'r', 'b', 'n'].map(type => `<button class="promo-btn" data-promo="${type}">${glyphs[type]}</button>`);
    showOverlay('昇格する駒を選んでください', '', [], `<div id="promo-picker">${buttons.join('')}</div>`);
    document.querySelectorAll('.promo-btn').forEach(btn => btn.addEventListener('click', () => {
      hideOverlay();
      onAction(moves.find(a => a.promotion === btn.dataset.promo));
    }));
  }

  function drawBoard() {
    const { view } = shown;
    const inCheck = isInCheck(view, view.turn);
    const moves = targets();
    boardEl.innerHTML = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
      if (view.last && isAt(view.last.from, r, c)) cell.classList.add('last-from');
      if (view.last && isAt(view.last.to, r, c)) cell.classList.add('last-to');
      if (isAt(selected, r, c)) cell.classList.add('selected');
      const piece = view.board[idx(r, c)];
      if (piece) {
        if (inCheck && piece.type === 'k' && piece.color === view.turn) cell.classList.add('check');
        const span = document.createElement('span');
        span.className = 'piece ' + piece.color;
        span.textContent = PIECE_GLYPH[piece.color][piece.type];
        cell.appendChild(span);
      }
      if (moves.some(a => isAt(a.to, r, c))) {
        const dot = document.createElement('div');
        dot.className = 'dot-hint' + (piece ? ' capture' : '');
        cell.appendChild(dot);
      }
      cell.addEventListener('click', () => onCellClick(r, c));
      boardEl.appendChild(cell);
    }
  }

  return {
    show(content) {
      shown = content;
      selected = null;
      const { view, actions, playing } = content;
      drawBoard();
      boardEl.classList.toggle('disabled', actions.length === 0);
      for (const color of ['w', 'b']) {
        const warn = playing && view.turn === color && isInCheck(view, color);
        document.getElementById('status-' + color).textContent = warn ? 'チェック！' : '';
      }
    }
  };
}
