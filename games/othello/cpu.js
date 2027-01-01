// オセロの CPU。何手か先まで読んで、一番よさそうな手を選ぶ。
// 画面やタイマーは使わない（「考えているふり」の待ち時間は進行役の仕事）。
import { BLACK, opponent, validMoves, placeDisc, countDiscs } from './rules.js';

// マスごとの点数。角は取られないので高く、角の隣は角を取られやすいので低い
const WEIGHTS = [
  [120,-20,20,5,5,20,-20,120],
  [-20,-40,-5,-5,-5,-5,-40,-20],
  [20,-5,15,3,3,15,-5,20],
  [5,-5,3,3,3,3,-5,5],
  [5,-5,3,3,3,3,-5,5],
  [20,-5,15,3,3,15,-5,20],
  [-20,-40,-5,-5,-5,-5,-40,-20],
  [120,-20,20,5,5,20,-20,120]
];
const NORMAL_DEPTH = 4;      // ふだん読む手数
const ENDGAME_EMPTY = 10;    // 空きマスがこれ以下なら、最後まで読み切る

// view は rules.viewFor(state, 自分の席) の結果。打つ手がなければ null
export function chooseAction(view) {
  const me = view.me;
  const moves = orderMoves(validMoves(view.board, me));
  if (view.turn !== me || moves.length === 0) return null;

  const { black, white } = countDiscs(view.board);
  const empty = 64 - black - white;
  const depth = empty <= ENDGAME_EMPTY ? empty : NORMAL_DEPTH;

  let best = moves[0], bestScore = -Infinity;
  for (const move of moves) {
    const next = placeDisc(view.board, move, me);
    const score = search(next, opponent(me), depth - 1, bestScore, Infinity, me);
    if (score > bestScore) { bestScore = score; best = move; }
  }
  return { type: 'place', r: best.r, c: best.c };
}

// 先読み（ミニマックス法）。自分の番は一番高い点、相手の番は一番低い点になる手を選ぶと考える。
// alpha と beta は「これ以上調べても結果が変わらない」枝を省くための値
function search(board, player, depth, alpha, beta, me) {
  if (depth <= 0) return evaluate(board, me);
  const moves = validMoves(board, player);
  if (moves.length === 0) {
    if (validMoves(board, opponent(player)).length === 0) return finalScore(board, me);
    return search(board, opponent(player), depth - 1, alpha, beta, me);   // パス
  }
  const isMe = player === me;
  let best = isMe ? -Infinity : Infinity;
  for (const move of orderMoves(moves)) {
    const score = search(placeDisc(board, move, player), opponent(player), depth - 1, alpha, beta, me);
    if (isMe) { best = Math.max(best, score); alpha = Math.max(alpha, score); }
    else { best = Math.min(best, score); beta = Math.min(beta, score); }
    if (beta <= alpha) break;
  }
  return best;
}

// 途中の盤の点数：マスの点数 ＋ 置ける場所の多さ ＋ 石の数（終盤ほど重くする）
function evaluate(board, me) {
  const opp = opponent(me);
  let position = 0, mine = 0, theirs = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if (board[r][c] === me) { position += WEIGHTS[r][c]; mine++; }
    else if (board[r][c] === opp) { position -= WEIGHTS[r][c]; theirs++; }
  }
  const mobility = ratio(validMoves(board, me).length, validMoves(board, opp).length);
  const discs = ratio(mine, theirs);
  const progress = (mine + theirs) / 64;
  return position + mobility * 2 + discs * 3 * progress;
}
// 2つの数の差を -100〜100 で表す
function ratio(a, b) { return a + b > 0 ? 100 * (a - b) / (a + b) : 0; }

// 決着した盤の点数：石の差だけで決める
function finalScore(board, me) {
  const { black, white } = countDiscs(board);
  return (me === BLACK ? black - white : white - black) * 1000;
}

// よさそうなマスから先に調べると、省ける枝が増えて速くなる
function orderMoves(moves) {
  return moves.slice().sort((a, b) => WEIGHTS[b.r][b.c] - WEIGHTS[a.r][a.c]);
}
