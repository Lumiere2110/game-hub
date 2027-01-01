// テトリスの画面（2D）。届いた内容を描くだけで、ルールは進めない。
import { COLS, ROWS, SHAPES, COLOR_ID, gravityMs } from './rules.js';

const COLORS = ['transparent', '#4dd8e8', '#e8d24d', '#b04de8', '#4de87a', '#e84d4d', '#4d6fe8', '#e89a4d', '#6a6a78'];
const QUICK_MS = 70;            // 操作したときに動いて見える時間
const SIDE_MS = 90;             // 横の動きは、落ちる速さに関係なくこれより長くしない

function addDivs(container, count, className) {
  return Array.from({ length: count }, () => {
    const el = document.createElement('div');
    el.className = className;
    container.appendChild(el);
    return el;
  });
}

// 1人分の盤。name は 'a'（左）か 'b'（右）
function createBoard(name) {
  const $ = part => document.getElementById(`${part}-${name}`);
  const cells = addDivs($('board'), ROWS * COLS, 'tcell');
  const nextCells = addDivs($('next'), 16, 'next-cell');
  const holdCells = addDivs($('hold'), 16, 'next-cell');
  // 落ちているブロックは、なめらかに動かすため盤の上に重ねた4つの四角で描く
  const blocks = addDivs(addDivs($('board'), 1, 'piece-overlay')[0], 4, 'piece-block');
  for (const block of blocks) { block.style.width = 100 / COLS + '%'; block.style.height = 100 / ROWS + '%'; }
  let shownPiece = null;        // 前に描いたブロックの番号

  function drawPiece({ current, level, pieceNumber }, quick) {
    const isNew = pieceNumber !== shownPiece;
    shownPiece = pieceNumber;
    const ms = quick ? QUICK_MS : gravityMs(level);
    blocks.forEach((block, i) => {
      const [dr, dc] = current ? SHAPES[current.type][current.rotation][i] : [0, 0];
      const visible = current && current.row + dr >= 0;
      block.style.display = visible ? 'block' : 'none';
      if (!visible) return;
      block.style.background = COLORS[COLOR_ID[current.type]];
      // 出たばかりのブロックは、前の場所からすべって来ないように、すぐその場所へ置く
      const slide = `top ${ms}ms linear, left ${Math.min(ms, SIDE_MS)}ms ease-out`;
      block.style.transition = isNew ? 'none' : slide;
      block.style.top = (current.row + dr) * 100 / ROWS + '%';
      block.style.left = (current.col + dc) * 100 / COLS + '%';
      if (isNew) { void block.offsetWidth; block.style.transition = slide; }
    });
  }
  // 「次」と「ホールド」の小さな枠
  function drawSmall(list, type, opacity = '') {
    for (const el of list) { el.style.background = 'transparent'; el.style.opacity = opacity; }
    if (type) for (const [r, c] of SHAPES[type][0]) list[r * 4 + c].style.background = COLORS[COLOR_ID[type]];
  }

  return (view, quick) => {
    view.board.forEach((row, r) => row.forEach((v, c) => { cells[r * COLS + c].style.background = COLORS[v]; }));
    drawPiece(view, quick);
    drawSmall(nextCells, view.next);
    drawSmall(holdCells, view.hold, view.canHold ? '1' : '0.4');
    $('stats').innerHTML = `SCORE ${Number(view.score)}<br>LINES ${Number(view.lines)}`;
  };
}

export function createView() {
  const boards = [createBoard('a'), createBoard('b')];
  return { show: (seat, view, quick) => boards[seat](view, quick) };
}
