// テトリスの CPU。見えている盤だけで、次の操作を1つ選ぶ。
// 置ける場所を全部試し、「低くて、穴がなくて、でこぼこが少ない」盤になる置き方へ動かす。
import { COLS, ROWS, collides, lockPiece, clearLines, dropped } from './rules.js';

const HOLD_MARGIN = 15;        // ホールドした方がこれだけ良くなるなら入れ替える

function evaluate(board, cleared) {
  const heights = [];
  let holes = 0, bumps = 0;
  for (let c = 0; c < COLS; c++) {
    const top = board.findIndex(row => row[c] !== 0);
    heights.push(top < 0 ? 0 : ROWS - top);
    for (let r = Math.max(top, 0); r < ROWS; r++) if (top >= 0 && board[r][c] === 0) holes++;
  }
  for (let c = 0; c < COLS - 1; c++) bumps += Math.abs(heights[c] - heights[c + 1]);
  const total = heights.reduce((a, b) => a + b, 0);
  return -0.51 * total + 0.76 * cleared - 0.36 * holes - 0.18 * bumps;
}
export function findBest(board, type) {
  let best = null;
  for (let rotation = 0; rotation < 4; rotation++) {
    for (let col = -2; col < COLS + 2; col++) {
      const start = { type, rotation, row: 0, col };
      if (collides(board, start)) continue;
      const after = clearLines(lockPiece(board, dropped(board, start)));
      const score = evaluate(after.board, after.cleared);
      if (!best || score > best.score) best = { rotation, col, score };
    }
  }
  return best;
}

export function chooseAction(view) {
  const { board, current, hold, next, canHold } = view;
  const best = findBest(board, current.type);
  if (canHold) {
    const swapped = findBest(board, hold ?? next);
    if (swapped && best && swapped.score > best.score + HOLD_MARGIN) return 'hold';
  }
  if (!best) return 'hard';
  if (current.rotation !== best.rotation) return 'rotate';
  if (current.col !== best.col) return current.col < best.col ? 'right' : 'left';
  return 'hard';
}
