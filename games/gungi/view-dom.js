// 軍議の盤（HTML の要素で描く）。駒を選ぶ → 行き先を選ぶ → 操作を1つ渡す、までを受け持つ。
import { SIZE, topOf } from './rules.js';

const KANJI = { sui:'帥', taishou:'将', samurai:'侍', ninja:'忍', kiba:'馬', yumi:'弓', hei:'兵', toride:'砦' };

export function createView({ onAction }) {
  const boardEl = document.getElementById('board');
  const isAt = (square, r, c) => !!square && square.r === r && square.c === c;
  let shown = null;             // 最後に渡された内容
  let selected = null;          // 選んでいる駒の場所 { r, c }

  const targets = () => selected ? shown.actions.filter(a => isAt(a.from, selected.r, selected.c)) : [];

  function onCellClick(r, c) {
    if (shown.actions.length === 0) return;
    const move = targets().find(a => isAt(a.to, r, c));
    if (move) { onAction(move); return; }
    const top = topOf(shown.view, r, c);
    selected = top && top.color === shown.view.turn ? { r, c } : null;
    drawBoard();
  }

  // 重なっているマスには、段の数と、下に隠れた駒の色を出す
  function drawStack(cell, stack) {
    const top = stack[stack.length - 1];
    const span = document.createElement('span');
    span.className = 'piece ' + top.color;
    span.textContent = KANJI[top.type];
    cell.appendChild(span);
    if (stack.length === 1) return;
    const badge = document.createElement('div');
    badge.className = 'stack-badge';
    badge.textContent = stack.length;
    const bar = document.createElement('div');
    bar.className = 'buried-bar';
    for (const piece of stack.slice(0, -1)) {
      const seg = document.createElement('span');
      seg.className = piece.color;
      bar.appendChild(seg);
    }
    cell.append(badge, bar);
  }

  function drawBoard() {
    const { view } = shown;
    const moves = targets();
    boardEl.innerHTML = '';
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      if (view.last && isAt(view.last.from, r, c)) cell.classList.add('last-from');
      if (view.last && isAt(view.last.to, r, c)) cell.classList.add('last-to');
      if (isAt(selected, r, c)) cell.classList.add('selected');
      const stack = view.cells[r * SIZE + c];
      if (stack.length > 0) drawStack(cell, stack);
      if (moves.some(a => isAt(a.to, r, c))) {
        const top = topOf(view, r, c);
        const dot = document.createElement('div');
        dot.className = 'dot-hint' + (top && top.color !== view.turn ? ' capture' : '');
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
      drawBoard();
      boardEl.classList.toggle('disabled', content.actions.length === 0);
    }
  };
}
