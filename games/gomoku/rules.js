// 五目並べのルールだけを書いたファイル。画面・通信・タイマーは使わない。
// ルールの計算は、分離する前のコードをそのまま移したもの（同じ動きかどうかは tests/ で確かめている）。
//
// state（ゲームの状態）の形：
//   board … 15×15 の二次元配列。board[行][列] が EMPTY / BLACK / WHITE
//   turn  … 今の手番（BLACK か WHITE）
//   last  … 最後に置いた場所 { r, c }。まだなければ null
// action（操作）の形：
//   { type: 'place', r: 行, c: 列 }

export const SIZE = 15;
export const EMPTY = 0, BLACK = 1, WHITE = 2;
// 石の並ぶ向き（縦・横・斜め2つ）
export const DIRS4 = [[1,0],[0,1],[1,1],[1,-1]];

export function opponent(player) { return player === BLACK ? WHITE : BLACK; }
export function inBounds(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }

// (r, c) を通って5つ以上並んでいれば、その石の一覧を返す。なければ null
function checkWinAt(b, r, c, player) {
  for (const [dr, dc] of DIRS4) {
    const line = [[r, c]];
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc) && b[nr][nc] === player) { line.push([nr, nc]); nr += dr; nc += dc; }
    nr = r - dr; nc = c - dc;
    while (inBounds(nr, nc) && b[nr][nc] === player) { line.unshift([nr, nc]); nr -= dr; nc -= dc; }
    if (line.length >= 5) return line;
  }
  return null;
}

// ---------- 全ゲーム共通の形（進行役が呼ぶ入り口） ----------
export const rules = {
  setup() {
    return { board: Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY)), turn: BLACK, last: null };
  },

  // その席が今できる操作。自分の番でなければ空
  legalActions(state, seat) {
    if (seat !== state.turn || rules.result(state)) return [];
    const actions = [];
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      if (state.board[r][c] === EMPTY) actions.push({ type: 'place', r, c });
    }
    return actions;
  },

  // 操作を1つ進める。元の state は変えず、{ state, events } を返す。できない操作なら { error }
  apply(state, seat, action) {
    if (rules.result(state)) return { error: 'ゲームは終わっています' };
    if (seat !== state.turn) return { error: '自分の番ではありません' };
    const ok = rules.legalActions(state, seat).some(a => action && action.type === 'place' && a.r === action.r && a.c === action.c);
    if (!ok) return { error: 'そこには置けません' };

    const { r, c } = action;
    const board = state.board.map(row => row.slice());
    board[r][c] = seat;
    const next = { board, turn: opponent(seat), last: { r, c } };
    const events = [{ type: 'place', seat, r, c }];
    const end = rules.result(next);
    if (end) events.push({ type: 'end', ...end });
    return { state: next, events };
  },

  // 勝敗。{ winner, line } を返す（line は並んだ石。引き分けはどちらも null）。まだ続くなら null
  result({ board, last }) {
    if (!last) return null;
    const winner = board[last.r][last.c];
    const line = checkWinAt(board, last.r, last.c, winner);
    if (line) return { winner, line };
    const full = board.every(row => row.every(cell => cell !== EMPTY));
    return full ? { winner: null, line: null } : null;
  },

  // その席に見せてよい情報。隠す情報がないゲームなので、全員に同じものを見せる
  viewFor(state, seat) { return { ...structuredClone(state), me: seat }; }
};
