// 囲碁の CPU。置ける場所に1つずつ点を付け、一番高いところに置く（先読みはしない）。
// 画面やタイマーは使わない。点の付け方は、分離する前のコードと同じ。
import { SIZE, EMPTY, NEI, idx, inB, opponent, groupAt, legalMoves } from './rules.js';

const AI_PASS_THRESHOLD = 8;    // 相手がパスした後、一番よい手でもこの点より低ければパスする

// view は rules.viewFor(state, 自分の席) の結果。自分の番でなければ null
// random は同じくらいの手から選ぶための乱数（テストでは決まった値を渡す）
export function chooseAction(view, random = Math.random) {
  if (view.turn !== view.me) return null;
  const best = chooseAIMove(view.board, view.me, new Set(view.history), random);
  if (!best || (view.passStreak >= 1 && best.score < AI_PASS_THRESHOLD)) return { type: 'pass' };
  return { type: 'place', r: best.move.r, c: best.move.c };
}

// (r, c) の石のかたまりの呼吸点の数
function countLibertiesAt(board, r, c) { const g = groupAt(board, r, c); return g ? g.liberties.size : 0; }

// 一番点の高い手。石を取る・相手を追いつめる・石の近くに打つ手が高く、取られそうな手は低い
function chooseAIMove(board, color, history, random) {
  const moves = legalMoves(board, color, history);
  if (moves.length === 0) return null;
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    let score = 0;
    score += m.result.captured * 1000;
    const ownLib = countLibertiesAt(m.result.board, m.r, m.c);
    if (ownLib === 1 && m.result.captured === 0) score -= 500;
    score += ownLib * 2;
    const enemy = opponent(color);
    const seen = new Set();
    for (const [dr,dc] of NEI) {
      const nr = m.r+dr, nc = m.c+dc;
      if (!inB(nr,nc)) continue;
      if (m.result.board[idx(nr,nc)] === enemy) {
        const key = idx(nr,nc);
        if (seen.has(key)) continue;
        const g = groupAt(m.result.board, nr, nc);
        for (const [sr,sc] of g.stones) seen.add(idx(sr,sc));
        if (g.liberties.size === 1) score += 30 * g.stones.length;
      }
    }
    let nearby = 0;
    for (let dr=-2; dr<=2; dr++) for (let dc=-2; dc<=2; dc++) {
      const nr=m.r+dr, nc=m.c+dc;
      if (inB(nr,nc) && board[idx(nr,nc)] !== EMPTY) nearby++;
    }
    score += Math.min(nearby, 4) * 3;
    score += random() * 2;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return { move: best, score: bestScore };
}
