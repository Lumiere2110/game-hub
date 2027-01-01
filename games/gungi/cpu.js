// 軍議の CPU。何手か先まで読んで、一番よさそうな手を選ぶ。
// 画面やタイマーは使わない。点の付け方と読み方は、分離する前のコードと同じ。
import { rules, SIZE, topOf, applyMove, genLegalMoves, toAction } from './rules.js';

const AI_DEPTH = 2;     // 読む手数

// view は rules.viewFor(state, 自分の席) の結果。打つ手がなければ null
export function chooseAction(view) {
  if (view.turn !== view.me || rules.result(view)) return null;
  return toAction(findBestMove(view, AI_DEPTH));
}

// 駒の点数。帥は、上に駒を重ねて隠してあるほうがよいと考える
const VALUES = { sui:100000, taishou:900, yumi:600, samurai:500, ninja:450, kiba:400, hei:100, toride:200 };
// 盤の点数。先手が有利なら正、後手が有利なら負
function evaluate(state) {
  let score = 0;
  for (let i=0;i<SIZE*SIZE;i++) {
    const stack = state.cells[i];
    for (let h=0; h<stack.length; h++) {
      const p = stack[h];
      let v = VALUES[p.type];
      if (p.type === 'sui') v = (h === stack.length-1) ? -100 : 350;
      score += p.color==='s' ? v : -v;
    }
  }
  return score;
}
// 先に調べる順の目安。高い駒を取る手ほど高い
function moveScore(state, m) {
  const t = topOf(state, m.to.r, m.to.c);
  if (t && t.color !== state.turn) return VALUES[t.type]*10;
  return 0;
}
// よさそうな手から先に調べると、省ける枝が増えて速くなる
function orderMoves(state, moves) { return moves.slice().sort((a,b) => moveScore(state,b) - moveScore(state,a)); }

// 先読み。手番の人から見た点数を返す。alpha と beta は「調べても結果が変わらない」枝を省くための値
function negamax(state, depth, alpha, beta, colorMul) {
  const moves = genLegalMoves(state);
  if (moves.length === 0) return -99000 - depth;
  if (depth === 0) return colorMul * evaluate(state);
  const ordered = orderMoves(state, moves);
  let best = -Infinity;
  for (const m of ordered) {
    const { state: ns, captured } = applyMove(state, m.from, m.to);
    if (captured && captured.type === 'sui') return 99000 + depth;
    const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}
// 1手ずつ試し、先読みの点が一番高い手を選ぶ
function findBestMove(state, depth) {
  const moves = orderMoves(state, genLegalMoves(state));
  if (moves.length === 0) return null;
  const colorMul = state.turn === 's' ? 1 : -1;
  let bestMove = moves[0], bestVal = -Infinity, alpha=-Infinity, beta=Infinity;
  for (const m of moves) {
    const { state: ns, captured } = applyMove(state, m.from, m.to);
    if (captured && captured.type === 'sui') return m;
    const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
    if (val > bestVal) { bestVal = val; bestMove = m; }
    if (bestVal > alpha) alpha = bestVal;
  }
  return bestMove;
}
