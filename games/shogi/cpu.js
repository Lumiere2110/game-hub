// 将棋の CPU。何手か先まで読んで、一番よさそうな手を選ぶ。
// 画面やタイマーは使わない。点の付け方と読み方は、分離する前のコードと同じ。
import { rules, isInCheck, applyMove, genLegalMoves, toAction } from './rules.js';

const AI_DEPTH = 3;     // 読む手数

// view は rules.viewFor(state, 自分の席) の結果。打つ手がなければ null
export function chooseAction(view) {
  if (view.turn !== view.me || rules.result(view)) return null;
  return toAction(findBestMove(view, AI_DEPTH));
}

// 駒の点数（持ち駒も同じ点数で数える）
const BASE_VALUE = { p:100, l:300, n:350, s:500, g:550, b:800, r:1000, k:0 };
// 盤の上の駒の点数（成ると上がる）
function pieceValue(piece) {
  if (!piece.promoted) return BASE_VALUE[piece.type];
  if (piece.type==='b') return 1050;
  if (piece.type==='r') return 1250;
  return 550;
}
// 盤の点数。先手が有利なら正、後手が有利なら負
function evaluate(state) {
  let score = 0;
  for (const p of state.board) { if (!p) continue; const v = pieceValue(p); score += p.color==='s' ? v : -v; }
  for (const t of Object.keys(state.hand.s)) score += state.hand.s[t] * BASE_VALUE[t];
  for (const t of Object.keys(state.hand.g)) score -= state.hand.g[t] * BASE_VALUE[t];
  return score;
}
// 先に調べる順の目安。駒を取る手と成る手ほど高い
function moveOrderScore(m) {
  if (m.type==='drop') return m.pieceType==='p' ? -10 : 50;
  let s = m.promote ? 400 : 0;
  if (m.captured) s += pieceValue(m.captured)*10 - pieceValue(m.piece);
  return s;
}
// よさそうな手から先に調べると、省ける枝が増えて速くなる
function orderMoves(moves) { return moves.slice().sort((a,b)=>moveOrderScore(b)-moveOrderScore(a)); }

// 先読み。手番の人から見た点数を返す。alpha と beta は「調べても結果が変わらない」枝を省くための値
function negamax(state, depth, alpha, beta, colorMul) {
  const moves = genLegalMoves(state);
  if (moves.length === 0) return isInCheck(state, state.turn) ? -100000 - depth : 0;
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
  if (moves.length===0) return null;
  const colorMul = state.turn==='s' ? 1 : -1;
  let bestMove=moves[0], bestVal=-Infinity, alpha=-Infinity, beta=Infinity;
  for (const m of moves) {
    const ns = applyMove(state, m);
    const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
    if (val>bestVal) { bestVal=val; bestMove=m; }
    if (bestVal>alpha) alpha=bestVal;
  }
  return bestMove;
}
