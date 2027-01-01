// オセロのルールだけを書いたファイル。
// 画面・通信・タイマーは使わない（だから、2D でも 3D でも、CPU戦でもオンラインでも同じものを使える）。
//
// state（ゲームの状態）の形：
//   board … 8×8 の二次元配列。board[行][列] が EMPTY / BLACK / WHITE
//   turn  … 今の手番（BLACK か WHITE）
// action（操作）の形：
//   { type: 'place', r: 行, c: 列 }

export const EMPTY = 0, BLACK = 1, WHITE = 2;
const SIZE = 8;
// 石をはさむ向き（縦・横・斜めの8方向）
const DIRS = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];

export function opponent(player) { return player === BLACK ? WHITE : BLACK; }
function inBounds(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }

// ---------- 盤の計算（CPU の先読みでも使う） ----------

// (r, c) に置いたときにひっくり返る石の一覧。1つもなければ、そこには置けない
export function getFlips(board, r, c, player) {
  if (board[r][c] !== EMPTY) return [];
  const opp = opponent(player);
  const flips = [];
  for (const [dr, dc] of DIRS) {
    // この向きに続く相手の石を集める
    const line = [];
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc) && board[nr][nc] === opp) {
      line.push([nr, nc]);
      nr += dr; nc += dc;
    }
    // その先に自分の石があれば、はさめている
    if (line.length > 0 && inBounds(nr, nc) && board[nr][nc] === player) flips.push(...line);
  }
  return flips;
}

// 置ける場所の一覧（返る石 flips つき）
export function validMoves(board, player) {
  const moves = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const flips = getFlips(board, r, c, player);
    if (flips.length > 0) moves.push({ r, c, flips });
  }
  return moves;
}

// 石を置いた後の新しい盤を返す（元の盤は変えない）
export function placeDisc(board, move, player) {
  const next = board.map(row => row.slice());
  next[move.r][move.c] = player;
  for (const [r, c] of move.flips) next[r][c] = player;
  return next;
}

export function countDiscs(board) {
  let black = 0, white = 0;
  for (const row of board) for (const cell of row) {
    if (cell === BLACK) black++;
    else if (cell === WHITE) white++;
  }
  return { black, white };
}

// ---------- 全ゲーム共通の形（進行役が呼ぶ入り口） ----------
export const rules = {
  // 最初の状態を作る
  setup() {
    const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
    board[3][3] = WHITE; board[3][4] = BLACK;
    board[4][3] = BLACK; board[4][4] = WHITE;
    return { board, turn: BLACK };
  },

  // その席（BLACK か WHITE）が今できる操作。自分の番でなければ空
  legalActions(state, seat) {
    if (seat !== state.turn) return [];
    return validMoves(state.board, seat).map(({ r, c }) => ({ type: 'place', r, c }));
  },

  // 操作を1つ進める。元の state は変えず、{ state, events } を返す。
  // できない操作なら { error } を返す（オンラインで届いた操作もここで確かめる）。
  // events は「何が起きたか」の一覧。描画側はこれを見て演出する
  apply(state, seat, action) {
    if (rules.result(state)) return { error: 'ゲームは終わっています' };
    if (seat !== state.turn) return { error: '自分の番ではありません' };
    const move = action && action.type === 'place'
      && validMoves(state.board, seat).find(m => m.r === action.r && m.c === action.c);
    if (!move) return { error: 'そこには置けません' };

    const board = placeDisc(state.board, move, seat);
    const events = [
      { type: 'place', seat, r: move.r, c: move.c },
      { type: 'flip', seat, cells: move.flips }
    ];

    // 次の人が置けなければパスになり、同じ人がもう一度打つ。2人とも置けなければ終わり
    let turn = opponent(seat);
    if (validMoves(board, turn).length === 0) {
      if (validMoves(board, seat).length > 0) {
        events.push({ type: 'pass', seat: turn });
        turn = seat;
      } else {
        events.push({ type: 'end', ...judge(board) });
      }
    }
    return { state: { board, turn }, events };
  },

  // 勝敗。{ winner, black, white } を返す（引き分けは winner が null）。まだ続くなら null
  result(state) {
    const canMove = validMoves(state.board, BLACK).length > 0 || validMoves(state.board, WHITE).length > 0;
    return canMove ? null : judge(state.board);
  },

  // その席に見せてよい情報。オセロは隠す情報がないので、全員に同じものを見せる
  viewFor(state, seat) {
    return { board: state.board.map(row => row.slice()), turn: state.turn, me: seat };
  }
};

// 石の数を数えて勝者を決める
function judge(board) {
  const { black, white } = countDiscs(board);
  return { winner: black === white ? null : (black > white ? BLACK : WHITE), black, white };
}
