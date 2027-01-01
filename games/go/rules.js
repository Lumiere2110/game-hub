// 囲碁（9路盤・中国式・コミなし）のルールだけを書いたファイル。画面・通信・タイマーは使わない。
// ルールの計算は、分離する前のコードをそのまま移したもの（同じ動きかどうかは tests/ で確かめている）。
//
// state（ゲームの状態）の形：
//   board      … 81個の配列。board[行 * 9 + 列] が EMPTY / BLACK / WHITE
//   turn       … 今の手番（BLACK か WHITE）
//   history    … これまでに出た盤面の一覧（同じ形に戻す手を禁じるため）
//   passStreak … 続けてパスした回数。2 で終局
//   captures   … 取った石の数 { 1: 黒が取った数, 2: 白が取った数 }
//   last       … 最後に置いた場所 { r, c }。パスの後や最初は null
// action（操作）の形：
//   { type: 'place', r: 行, c: 列 }
//   { type: 'pass' }

export const SIZE = 9;
export const EMPTY = 0, BLACK = 1, WHITE = 2;
export const NEI = [[-1,0],[1,0],[0,-1],[0,1]];
export function idx(r,c){return r*SIZE+c;}
export function inB(r,c){return r>=0&&r<SIZE&&c>=0&&c<SIZE;}
function emptyBoard(){ return new Array(SIZE*SIZE).fill(EMPTY); }
export function opponent(p){ return p===BLACK?WHITE:BLACK; }
function boardKey(board){ return board.join(''); }

// (r, c) の石とつながっているかたまり。stones＝石の一覧、liberties＝まわりの空き点（呼吸点）
export function groupAt(board, r, c) {
  const color = board[idx(r,c)];
  if (color === EMPTY) return null;
  const stones = [];
  const liberties = new Set();
  const seen = new Set([idx(r,c)]);
  const stack = [[r,c]];
  while (stack.length) {
    const [cr,cc] = stack.pop();
    stones.push([cr,cc]);
    for (const [dr,dc] of NEI) {
      const nr=cr+dr, nc=cc+dc;
      if (!inB(nr,nc)) continue;
      const v = board[idx(nr,nc)];
      if (v === EMPTY) liberties.add(idx(nr,nc));
      else if (v === color && !seen.has(idx(nr,nc))) { seen.add(idx(nr,nc)); stack.push([nr,nc]); }
    }
  }
  return { color, stones, liberties };
}

// 石を置いた結果 { board, captured }。置けない場所（石がある・自殺手）なら null
function playMove(board, r, c, color) {
  if (board[idx(r,c)] !== EMPTY) return null;
  const nb = board.slice();
  nb[idx(r,c)] = color;
  const enemy = opponent(color);
  let capturedCount = 0;
  const seenGroups = new Set();
  for (const [dr,dc] of NEI) {
    const nr=r+dr, nc=c+dc;
    if (!inB(nr,nc)) continue;
    if (nb[idx(nr,nc)] === enemy && !seenGroups.has(idx(nr,nc))) {
      const g = groupAt(nb, nr, nc);
      for (const [sr,sc] of g.stones) seenGroups.add(idx(sr,sc));
      if (g.liberties.size === 0) {
        for (const [gr,gc] of g.stones) nb[idx(gr,gc)] = EMPTY;
        capturedCount += g.stones.length;
      }
    }
  }
  const ownGroup = groupAt(nb, r, c);
  if (ownGroup.liberties.size === 0) return null;
  return { board: nb, captured: capturedCount };
}

// 終局の点数（石の数＋陣地）。owner は陣地の持ち主
function scoreBoard(board) {
  const visited = new Array(SIZE*SIZE).fill(false);
  let black = 0, white = 0;
  const territoryOwner = new Array(SIZE*SIZE).fill(EMPTY);   // 空き点ごとの持ち主
  for (let i=0;i<SIZE*SIZE;i++) {
    if (board[i] === BLACK) black++;
    else if (board[i] === WHITE) white++;
  }
  for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
    if (board[idx(r,c)] !== EMPTY || visited[idx(r,c)]) continue;
    const region = [];
    const borderColors = new Set();
    const stack = [[r,c]];
    visited[idx(r,c)] = true;
    while (stack.length) {
      const [cr,cc] = stack.pop();
      region.push([cr,cc]);
      for (const [dr,dc] of NEI) {
        const nr=cr+dr, nc=cc+dc;
        if (!inB(nr,nc)) continue;
        const v = board[idx(nr,nc)];
        if (v === EMPTY) { if (!visited[idx(nr,nc)]) { visited[idx(nr,nc)]=true; stack.push([nr,nc]); } }
        else borderColors.add(v);
      }
    }
    // 1色だけに囲まれていれば、その色の陣地
    if (borderColors.size === 1) {
      const owner = borderColors.has(BLACK) ? BLACK : WHITE;
      if (owner === BLACK) black += region.length; else white += region.length;
      for (const [tr,tc] of region) territoryOwner[idx(tr,tc)] = owner;
    }
  }
  return { black, white, owner: territoryOwner };
}

// 置ける場所の一覧。history にある盤面へ戻る手は除く（コウ）
export function legalMoves(board, color, history) {
  const moves = [];
  for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
    if (board[idx(r,c)] !== EMPTY) continue;
    const res = playMove(board, r, c, color);
    if (!res) continue;
    if (history.has(boardKey(res.board))) continue;
    moves.push({ r, c, result: res });
  }
  return moves;
}

// ---------- 全ゲーム共通の形（進行役が呼ぶ入り口） ----------
export const rules = {
  setup() {
    const board = emptyBoard();
    return { board, turn: BLACK, history: [boardKey(board)], passStreak: 0, captures: { [BLACK]: 0, [WHITE]: 0 }, last: null };
  },

  // その席が今できる操作。パスはいつでもできる。自分の番でなければ空
  legalActions(state, seat) {
    if (seat !== state.turn || rules.result(state)) return [];
    const places = legalMoves(state.board, seat, new Set(state.history));
    return [...places.map(({ r, c }) => ({ type: 'place', r, c })), { type: 'pass' }];
  },

  // 操作を1つ進める。元の state は変えず、{ state, events } を返す。できない操作なら { error }
  apply(state, seat, action) {
    if (rules.result(state)) return { error: 'ゲームは終わっています' };
    if (seat !== state.turn) return { error: '自分の番ではありません' };
    if (action && action.type === 'pass') {
      const next = { ...state, turn: opponent(seat), passStreak: state.passStreak + 1, last: null };
      const events = [{ type: 'pass', seat }];
      const end = rules.result(next);
      if (end) events.push({ type: 'end', ...end });
      return { state: next, events };
    }

    const move = action && action.type === 'place'
      && legalMoves(state.board, seat, new Set(state.history)).find(m => m.r === action.r && m.c === action.c);
    if (!move) return { error: 'そこには置けません' };
    const { r, c, result } = move;
    // 取られた石の場所：前は相手の石があり、今は空いているところ
    const taken = [];
    state.board.forEach((stone, i) => {
      if (stone !== EMPTY && result.board[i] === EMPTY) taken.push({ r: Math.floor(i / SIZE), c: i % SIZE });
    });
    const events = [{ type: 'place', seat, r, c }];
    if (taken.length > 0) events.push({ type: 'capture', seat, cells: taken });
    return {
      state: {
        board: result.board,
        turn: opponent(seat),
        history: [...state.history, boardKey(result.board)],
        passStreak: 0,
        captures: { ...state.captures, [seat]: state.captures[seat] + result.captured },
        last: { r, c }
      },
      events
    };
  },

  // 勝敗。{ winner, black, white, owner } を返す（引き分けは winner が null）。まだ続くなら null
  result(state) {
    if (state.passStreak < 2) return null;
    const { black, white, owner } = scoreBoard(state.board);
    return { winner: black === white ? null : (black > white ? BLACK : WHITE), black, white, owner };
  },

  // その席に見せてよい情報。隠す情報がないゲームなので、全員に同じものを見せる
  viewFor(state, seat) { return { ...structuredClone(state), me: seat }; }
};
