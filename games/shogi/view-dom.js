// 将棋の盤と持ち駒（HTML の要素で描く）。駒を選ぶ → 行き先を選ぶ → 操作を1つ渡す、までを受け持つ。
import { isInCheck } from './rules.js';

const KANJI = { p:'歩', l:'香', n:'桂', s:'銀', g:'金', b:'角', r:'飛', k:'王' };
const KANJI_GOTE_KING = '玉';
const KANJI_PROMOTED = { p:'と', l:'杏', n:'圭', s:'全', b:'馬', r:'龍' };
const HAND_ORDER = ['r','b','g','s','n','l','p'];

function glyphFor(piece) {
  if (piece.type === 'k') return piece.color === 's' ? KANJI.k : KANJI_GOTE_KING;
  return piece.promoted ? KANJI_PROMOTED[piece.type] : KANJI[piece.type];
}

export function createView({ onAction, showOverlay, hideOverlay }) {
  const boardEl = document.getElementById('board');
  const isAt = (square, r, c) => !!square && square.r === r && square.c === c;
  let shown = null;             // 最後に渡された内容
  let selected = null;          // 選んでいる盤の駒の場所 { r, c }
  let selectedDrop = null;      // 選んでいる持ち駒の種類

  function targets() {
    if (selected) return shown.actions.filter(a => a.type === 'move' && isAt(a.from, selected.r, selected.c));
    if (selectedDrop) return shown.actions.filter(a => a.type === 'drop' && a.pieceType === selectedDrop);
    return [];
  }

  function onCellClick(r, c) {
    if (shown.actions.length === 0) return;
    const moves = targets().filter(a => isAt(a.to, r, c));
    if (moves.length > 1) { askPromotion(moves); return; }
    if (moves.length === 1) { onAction(moves[0]); return; }
    const piece = shown.view.board[r * 9 + c];
    selected = piece && piece.color === shown.view.turn ? { r, c } : null;
    selectedDrop = null;
    draw();
  }
  function onHandClick(type) {
    selectedDrop = selectedDrop === type ? null : type;     // 同じ持ち駒をもう一度押すと、選ぶのをやめる
    selected = null;
    draw();
  }

  // 成るかどうかを選べるとき
  function askPromotion(moves) {
    const choose = promote => () => { hideOverlay(); onAction(moves.find(a => a.promote === promote)); };
    showOverlay('成りますか？', '', [
      { label: '成る', primary: true, onClick: choose(true) },
      { label: '成らない', primary: true, onClick: choose(false) }
    ]);
  }

  function drawBoard() {
    const { view } = shown;
    const inCheck = isInCheck(view, view.turn);
    const moves = targets();
    boardEl.innerHTML = '';
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      if (view.last && isAt(view.last.from, r, c)) cell.classList.add('last-from');
      if (view.last && isAt(view.last.to, r, c)) cell.classList.add('last-to');
      if (isAt(selected, r, c)) cell.classList.add('selected');
      const piece = view.board[r * 9 + c];
      if (piece) {
        if (inCheck && piece.type === 'k' && piece.color === view.turn) cell.classList.add('check');
        const span = document.createElement('span');
        span.className = 'piece ' + piece.color + (piece.promoted ? ' promoted' : '');
        span.textContent = glyphFor(piece);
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

  function drawHand(color) {
    const { view, actions } = shown;
    const handEl = document.getElementById('hand-' + color);
    const canUse = actions.length > 0 && view.turn === color;
    handEl.innerHTML = '';
    for (const type of HAND_ORDER) {
      const count = view.hand[color][type];
      if (count <= 0) continue;
      const btn = document.createElement('div');
      btn.className = 'hand-piece' + (color === 'g' ? ' gote' : '');
      if (!canUse) btn.classList.add('disabled');
      if (canUse && selectedDrop === type) btn.classList.add('selected');
      const glyph = document.createElement('span');
      glyph.textContent = KANJI[type];
      if (color === 'g') { glyph.style.display = 'inline-block'; glyph.style.transform = 'rotate(180deg)'; }
      const countEl = document.createElement('span');
      countEl.className = 'cnt';
      countEl.textContent = 'x' + count;
      btn.append(glyph, countEl);
      if (canUse) btn.addEventListener('click', () => onHandClick(type));
      handEl.appendChild(btn);
    }
  }
  function draw() { drawBoard(); drawHand('s'); drawHand('g'); }

  return {
    show(content) {
      shown = content;
      selected = selectedDrop = null;
      const { view, actions, playing } = content;
      draw();
      boardEl.classList.toggle('disabled', actions.length === 0);
      for (const color of ['s', 'g']) {
        const warn = playing && view.turn === color && isInCheck(view, color);
        document.getElementById('status-' + color).textContent = warn ? '王手！' : '';
      }
    }
  };
}
