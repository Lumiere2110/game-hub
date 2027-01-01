// チェスの CPU。何手か先まで読んで、一番よさそうな手を選ぶ。
// 画面やタイマーは使わない。点の付け方と読み方は、分離する前のコードと同じ。
import { rules, idx, isInCheck, applyMove, genLegalMoves, insufficientMaterial, toAction } from './rules.js';

const AI_DEPTH = 3;     // 読む手数

// view は rules.viewFor(state, 自分の席) の結果。打つ手がなければ null
export function chooseAction(view) {
  if (view.turn !== view.me || rules.result(view)) return null;
  return toAction(findBestMove(view, AI_DEPTH));
}

// 駒の点数と、マスごとの点数（駒をよい場所に置くほど高い）
const VALUES = { p:100, n:320, b:330, r:500, q:900, k:20000 };
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20]
};

// 盤の点数。白が有利なら正、黒が有利なら負
function evaluate(state) {
  let score = 0;
  const board = state.board;
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[idx(r,c)];
    if (!p) continue;
    const table = PST[p.type];
    const pstIdx = p.color==='w' ? idx(r,c) : idx(7-r,c);
    const val = VALUES[p.type] + table[pstIdx];
    score += p.color==='w' ? val : -val;
  }
  return score;
}

// 先に調べる順の目安。安い駒で高い駒を取る手ほど高い
function moveScore(m) {
  if (!m.captured) return m.promotion ? 800 : 0;
  return VALUES[m.captured.type]*10 - VALUES[m.piece.type];
}
// よさそうな手から先に調べると、省ける枝が増えて速くなる
function orderMoves(moves) { return moves.slice().sort((a,b)=>moveScore(b)-moveScore(a)); }

// 先読み。手番の人から見た点数を返す。alpha と beta は「調べても結果が変わらない」枝を省くための値
function negamax(state, depth, alpha, beta, colorMul) {
  const moves = genLegalMoves(state);
  if (moves.length === 0) {
    if (isInCheck(state, state.turn)) return -100000 - depth;
    return 0;
  }
  if (state.halfmove >= 100 || insufficientMaterial(state.board)) return 0;
  if (depth === 0) return colorMul * evaluate(state);
  const ordered = orderMoves(moves);
  let best = -Infinity;
  for (const m of ordered) {
    const ns = applyMove(state, m);
    const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// 1手ずつ試し、先読みの点が一番高い手を選ぶ
function findBestMove(state, depth) {
  const moves = orderMoves(genLegalMoves(state));
  if (moves.length === 0) return null;
  const colorMul = state.turn === 'w' ? 1 : -1;
  let bestMove = moves[0], bestVal = -Infinity;
  let alpha = -Infinity, beta = Infinity;
  for (const m of moves) {
    const ns = applyMove(state, m);
    const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
    if (val > bestVal) { bestVal = val; bestMove = m; }
    if (bestVal > alpha) alpha = bestVal;
  }
  return bestMove;
}
