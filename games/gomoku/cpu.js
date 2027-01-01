// 五目並べの CPU。置ける場所に1つずつ点を付け、一番高いところに置く（先読みはしない）。
// 画面やタイマーは使わない。点の付け方は、分離する前のコードと同じ。
import { SIZE, EMPTY, DIRS4, opponent, inBounds } from './rules.js';

// view は rules.viewFor(state, 自分の席) の結果。打つ手がなければ null
export function chooseAction(view) {
  if (view.turn !== view.me) return null;
  const move = findBestMove(view.board, view.me);
  return move ? { type: 'place', r: move.r, c: move.c } : null;
}

// 石の並び方の点数。open は両端が空いている形
const SHAPE_SCORE = { five: 100000, openFour: 10000, four: 1500, openThree: 1200, three: 150, openTwo: 100, two: 15, one: 1 };

// (r, c) に置いたとき、1つの向きにできる並びの点数
function lineScore(b, r, c, dr, dc, player) {
  // (r, c) に自分の石を置いたと考えて、続いている数を数える
  let count = 1;
  let nr = r + dr, nc = c + dc;
  while (inBounds(nr, nc) && b[nr][nc] === player) { count++; nr += dr; nc += dc; }
  const frontOpen = inBounds(nr, nc) && b[nr][nc] === EMPTY;
  let br = r - dr, bc = c - dc;
  while (inBounds(br, bc) && b[br][bc] === player) { count++; br -= dr; bc -= dc; }
  const backOpen = inBounds(br, bc) && b[br][bc] === EMPTY;
  const openEnds = (frontOpen ? 1 : 0) + (backOpen ? 1 : 0);
  if (count >= 5) return SHAPE_SCORE.five;
  if (count === 4) return openEnds === 2 ? SHAPE_SCORE.openFour : (openEnds === 1 ? SHAPE_SCORE.four : 0);
  if (count === 3) return openEnds === 2 ? SHAPE_SCORE.openThree : (openEnds === 1 ? SHAPE_SCORE.three : 0);
  if (count === 2) return openEnds === 2 ? SHAPE_SCORE.openTwo : (openEnds === 1 ? SHAPE_SCORE.two : 0);
  return openEnds > 0 ? SHAPE_SCORE.one : 0;
}

// (r, c) に置いたときの、4つの向きの合計点
function evaluatePoint(b, r, c, player) {
  let total = 0;
  for (const [dr, dc] of DIRS4) total += lineScore(b, r, c, dr, dc, player);
  return total;
}

// 調べる場所：すでにある石から2マス以内の空き。盤が空なら真ん中
function candidateMoves(b) {
  const set = new Set();
  let any = false;
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    if (b[r][c] === EMPTY) continue;
    any = true;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && b[nr][nc] === EMPTY) set.add(nr * SIZE + nc);
    }
  }
  if (!any) return [{ r: (SIZE / 2) | 0, c: (SIZE / 2) | 0 }];
  return Array.from(set).map(v => ({ r: (v / SIZE) | 0, c: v % SIZE }));
}

// 自分が得をする点と、相手に置かれると困る点を足して比べる
function findBestMove(b, aiC) {
  const humanC = opponent(aiC);
  const moves = candidateMoves(b);
  let best = moves[0], bestScore = -Infinity;
  for (const m of moves) {
    const myScore = evaluatePoint(b, m.r, m.c, aiC);
    const oppScore = evaluatePoint(b, m.r, m.c, humanC);
    const score = myScore >= SHAPE_SCORE.five ? Infinity : myScore + oppScore * 1.05;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}
