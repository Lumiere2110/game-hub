// ぷよぷよの CPU。見えている盤だけで、次の操作を1つ選ぶ。
// 向きと列の組み合わせを全部試し、得点が高くて盤が低くなる置き方へ動かす。
import { COLS, ROWS, fits, dropped, putPair, resolveAll } from './rules.js';

function totalHeight(board) {
  let total = 0;
  for (let c = 0; c < COLS; c++) {
    const top = board.findIndex(row => row[c] !== 0);
    if (top >= 0) total += ROWS - top;
  }
  return total;
}
function findBest(board, { colorA, colorB }) {
  let best = null;
  for (let orientation = 0; orientation < 4; orientation++) {
    for (let axisC = 0; axisC < COLS; axisC++) {
      const start = { axisR: 0, axisC, orientation, colorA, colorB };
      if (!fits(board, start)) continue;
      const after = resolveAll(putPair(board, dropped(board, start)));
      const score = after.score * 3 - totalHeight(after.board) * 0.5;
      if (!best || score > best.score) best = { orientation, axisC, score };
    }
  }
  return best;
}

export function chooseAction({ board, pair }) {
  const best = findBest(board, pair);
  if (!best) return 'hard';
  if (pair.orientation !== best.orientation) return 'rotate';
  if (pair.axisC !== best.axisC) return pair.axisC < best.axisC ? 'right' : 'left';
  return 'hard';
}
