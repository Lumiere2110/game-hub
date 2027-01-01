// =====================================================================
//  五目並べ コアロジック（描画方式から完全に分離したモデル層）
//  既存 games/gomoku.html のルール・AI・状態形式と100%互換
// =====================================================================

export const SIZE = 15;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export const DIRS4 = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1]
];

// 15路盤の星（9点）
export const STAR_POINTS = [
  [3, 3], [3, 7], [3, 11],
  [7, 3], [7, 7], [7, 11],
  [11, 3], [11, 7], [11, 11]
];

// 固定カメラのプリセット定義（Three.js / CSS 2.5D 共通キー）
export const CAMERA_PRESETS = {
  standard: { label: '標準（固定）', threeElevDeg: 52, threeFov: 36, cssTiltDeg: 34, cssPerspective: 980 },
  low:      { label: 'ローアングル', threeElevDeg: 36, threeFov: 35, cssTiltDeg: 46, cssPerspective: 860 },
  high:     { label: 'ハイアングル', threeElevDeg: 68, threeFov: 34, cssTiltDeg: 18, cssPerspective: 1180 }
};

export function opponent(p) {
  return p === BLACK ? WHITE : BLACK;
}

export function inBounds(r, c) {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

export function emptyBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
}

export function cloneBoard(b) {
  return b.map(row => row.slice());
}

export function hasEmpty(b) {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === EMPTY) return true;
    }
  }
  return false;
}

export function countStones(b) {
  let black = 0;
  let white = 0;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === BLACK) black++;
      else if (b[r][c] === WHITE) white++;
    }
  }
  return { black, white, total: black + white };
}

// 5つ以上並んだら勝利（長連勝ち、禁じ手なし：既存 games/gomoku.html と同一仕様）
export function checkWinAt(b, r, c, player) {
  for (const [dr, dc] of DIRS4) {
    const line = [[r, c]];
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc) && b[nr][nc] === player) {
      line.push([nr, nc]);
      nr += dr;
      nc += dc;
    }
    nr = r - dr;
    nc = c - dc;
    while (inBounds(nr, nc) && b[nr][nc] === player) {
      line.unshift([nr, nc]);
      nr -= dr;
      nc -= dc;
    }
    if (line.length >= 5) return line;
  }
  return null;
}

// 全合法手（空き交点すべて）
export function getAllLegalMoves(b) {
  const moves = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === EMPTY) moves.push({ r, c });
    }
  }
  return moves;
}

// 既設の石の周囲2マス以内にある合法手（初手は天元付近）
export function getCandidateMoves(b) {
  const set = new Set();
  let any = false;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === EMPTY) continue;
      any = true;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc) && b[nr][nc] === EMPTY) {
            set.add(nr * SIZE + nc);
          }
        }
      }
    }
  }
  if (!any) return [{ r: (SIZE / 2) | 0, c: (SIZE / 2) | 0 }];
  return Array.from(set).map(v => ({ r: (v / SIZE) | 0, c: v % SIZE }));
}

// 既存 games/gomoku.html と同等のパターン評価AI
const SHAPE_SCORE = {
  five: 100000,
  openFour: 10000,
  four: 1500,
  openThree: 1200,
  three: 150,
  openTwo: 100,
  two: 15,
  one: 1
};

function lineScore(b, r, c, dr, dc, player) {
  let count = 1;
  let nr = r + dr;
  let nc = c + dc;
  while (inBounds(nr, nc) && b[nr][nc] === player) {
    count++;
    nr += dr;
    nc += dc;
  }
  const frontOpen = inBounds(nr, nc) && b[nr][nc] === EMPTY;
  let br = r - dr;
  let bc = c - dc;
  while (inBounds(br, bc) && b[br][bc] === player) {
    count++;
    br -= dr;
    bc -= dc;
  }
  const backOpen = inBounds(br, bc) && b[br][bc] === EMPTY;
  const openEnds = (frontOpen ? 1 : 0) + (backOpen ? 1 : 0);
  if (count >= 5) return SHAPE_SCORE.five;
  if (count === 4) return openEnds === 2 ? SHAPE_SCORE.openFour : (openEnds === 1 ? SHAPE_SCORE.four : 0);
  if (count === 3) return openEnds === 2 ? SHAPE_SCORE.openThree : (openEnds === 1 ? SHAPE_SCORE.three : 0);
  if (count === 2) return openEnds === 2 ? SHAPE_SCORE.openTwo : (openEnds === 1 ? SHAPE_SCORE.two : 0);
  return openEnds > 0 ? SHAPE_SCORE.one : 0;
}

function evaluatePoint(b, r, c, player) {
  let total = 0;
  for (const [dr, dc] of DIRS4) {
    total += lineScore(b, r, c, dr, dc, player);
  }
  return total;
}

export function findBestMove(b, aiColor) {
  const humanColor = opponent(aiColor);
  const moves = getCandidateMoves(b);
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const myScore = evaluatePoint(b, m.r, m.c, aiColor);
    const oppScore = evaluatePoint(b, m.r, m.c, humanColor);
    const score = myScore >= SHAPE_SCORE.five ? Infinity : myScore + oppScore * 1.05;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

// 座標表示用ヘルパー（例: r=7, c=7 -> "H8"）
export function coordLabel(r, c) {
  const col = String.fromCharCode(65 + c);
  const row = SIZE - r;
  return `${col}${row}`;
}
