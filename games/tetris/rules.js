// テトリスのルール（1人分の盤）。画面・キー操作・通信のことは知らない。
// 対戦は、この盤を人数分ならべて、消した列に応じたおじゃまラインを送り合うだけ。
//
// 盤の状態：
//   board   … 20行×10列。0＝空き、1〜7＝ブロックの色、8＝おじゃま
//   current … 落ちているブロック { type, rotation, row, col }
//   next, hold, canHold, bag … 次のブロック、ホールド、ホールドできるか、これから出る順番
//   score, lines, level, gameOver
//   pendingGarbage … 次のブロックが出るときに下から入るおじゃまの数
//   fallTime       … 前に1段落ちてからの時間（ミリ秒）
//   pieceNumber    … 何個目のブロックか（画面が「新しく出た」と分かるように）
export const COLS = 10, ROWS = 20;
export const SHAPES = {
  I: [ [[1,0],[1,1],[1,2],[1,3]], [[0,2],[1,2],[2,2],[3,2]], [[2,0],[2,1],[2,2],[2,3]], [[0,1],[1,1],[2,1],[3,1]] ],
  O: [ [[0,0],[0,1],[1,0],[1,1]], [[0,0],[0,1],[1,0],[1,1]], [[0,0],[0,1],[1,0],[1,1]], [[0,0],[0,1],[1,0],[1,1]] ],
  T: [ [[0,1],[1,0],[1,1],[1,2]], [[0,1],[1,1],[1,2],[2,1]], [[1,0],[1,1],[1,2],[2,1]], [[0,1],[1,0],[1,1],[2,1]] ],
  S: [ [[0,1],[0,2],[1,0],[1,1]], [[0,1],[1,1],[1,2],[2,2]], [[1,1],[1,2],[2,0],[2,1]], [[0,0],[1,0],[1,1],[2,1]] ],
  Z: [ [[0,0],[0,1],[1,1],[1,2]], [[0,2],[1,1],[1,2],[2,1]], [[1,0],[1,1],[2,1],[2,2]], [[0,1],[1,0],[1,1],[2,0]] ],
  J: [ [[0,0],[1,0],[1,1],[1,2]], [[0,1],[0,2],[1,1],[2,1]], [[1,0],[1,1],[1,2],[2,2]], [[0,1],[1,1],[2,0],[2,1]] ],
  L: [ [[0,2],[1,0],[1,1],[1,2]], [[0,1],[1,1],[2,1],[2,2]], [[1,0],[1,1],[1,2],[2,0]], [[0,0],[0,1],[1,1],[2,1]] ]
};
export const COLOR_ID = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7 };
const GARBAGE = 8;
const KICKS = [[0,0],[0,-1],[0,1],[0,-2],[0,2],[-1,0]];     // 回せないときに、ずらして試す場所
const SCORE_TABLE = [0, 100, 300, 500, 800];                // 1度に消した列の数 → 点数
const GARBAGE_TABLE = [0, 0, 1, 2, 4];                      // 1度に消した列の数 → 送るおじゃまの数
const START_COL = 3;

// 落ちる速さ（1段あたりのミリ秒）。レベルが上がるほど速い
export const gravityMs = level => Math.max(120, 900 - (level - 1) * 70);

// ---------- 盤の計算 ----------
const emptyBoard = () => Array.from({ length: ROWS }, () => Array(COLS).fill(0));

export function collides(board, { type, rotation, row, col }) {
  return SHAPES[type][rotation].some(([dr, dc]) => {
    const r = row + dr, c = col + dc;
    return c < 0 || c >= COLS || r >= ROWS || (r >= 0 && board[r][c] !== 0);
  });
}
export function lockPiece(board, piece) {
  const next = board.map(row => row.slice());
  for (const [dr, dc] of SHAPES[piece.type][piece.rotation]) {
    const r = piece.row + dr, c = piece.col + dc;
    if (r >= 0 && r < ROWS) next[r][c] = COLOR_ID[piece.type];
  }
  return next;
}
export function clearLines(board) {
  const kept = board.filter(row => row.includes(0));
  const cleared = ROWS - kept.length;
  return { board: [...emptyBoard().slice(0, cleared), ...kept], cleared };
}
export function dropped(board, piece) {
  let row = piece.row;
  while (!collides(board, { ...piece, row: row + 1 })) row++;
  return { ...piece, row };
}
function raiseGarbage(board, count) {
  const lines = Array.from({ length: count }, () => {
    const line = Array(COLS).fill(GARBAGE);
    line[Math.floor(Math.random() * COLS)] = 0;      // 1か所だけ穴をあける
    return line;
  });
  return [...board.slice(count), ...lines].slice(-ROWS);
}

// ---------- ブロックを出す ----------
function makeBag() {       // 7種類を1つずつ、ばらばらの順で
  const bag = Object.keys(SHAPES);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}
function draw(state) {
  const bag = state.bag.length ? state.bag : makeBag();
  return { type: bag[0], state: { ...state, bag: bag.slice(1) } };
}
// 置けなければ、そこで終わり
function place(state, type) {
  const current = { type, rotation: 0, row: 0, col: START_COL };
  if (collides(state.board, current)) return { ...state, current: null, gameOver: true };
  return { ...state, current, pieceNumber: state.pieceNumber + 1 };
}
function spawn(state) {
  if (state.pendingGarbage > 0) {
    state = { ...state, board: raiseGarbage(state.board, state.pendingGarbage), pendingGarbage: 0 };
  }
  if (state.next === null) { const first = draw(state); state = { ...first.state, next: first.type }; }
  const type = state.next;
  const following = draw(state);
  return place({ ...following.state, next: following.type }, type);
}

// ---------- 操作 ----------
function rotate(state) {
  const rotation = (state.current.rotation + 1) % 4;
  for (const [kr, kc] of KICKS) {
    const turned = { ...state.current, rotation, row: state.current.row + kr, col: state.current.col + kc };
    if (!collides(state.board, turned)) return { ...state, current: turned };
  }
  return state;
}
function hold(state) {
  if (!state.canHold) return state;
  const stored = { ...state, hold: state.current.type };
  const next = state.hold === null ? spawn(stored) : place(stored, state.hold);
  return next.gameOver && state.hold !== null ? next : { ...next, canHold: false };
}
// ブロックを盤に固定して、そろった列を消し、次のブロックを出す
function lock(state) {
  const { board, cleared } = clearLines(lockPiece(state.board, state.current));
  const lines = state.lines + cleared;
  const next = spawn({
    ...state, board, lines,
    score: state.score + SCORE_TABLE[cleared] * state.level,
    level: Math.floor(lines / 10) + 1
  });
  const garbage = GARBAGE_TABLE[cleared];
  return {
    state: { ...next, canHold: true },
    events: garbage > 0 ? [{ type: 'garbage', amount: garbage }] : []
  };
}
const quiet = state => ({ state, events: [] });

export const rules = {
  cpuFalls: true,                     // CPU のブロックも時間で落ちる

  // 相手の盤を映すだけのときに使う、何もない盤
  empty() {
    return {
      board: emptyBoard(), current: null, next: null, hold: null, canHold: true, bag: [],
      score: 0, lines: 0, level: 1, gameOver: false, pendingGarbage: 0, fallTime: 0, pieceNumber: 0
    };
  },
  setup() { return spawn(rules.empty()); },

  // action は 'left' 'right' 'rotate' 'soft'（1段下げる） 'hard'（一気に落とす） 'hold'
  // 返す events の { type: 'garbage', amount } は、相手に送るおじゃまの数
  apply(state, action) {
    if (!state.current || state.gameOver) return quiet(state);
    const moved = change => ({ ...state.current, ...change });
    const tryMove = piece => quiet(collides(state.board, piece) ? state : { ...state, current: piece });
    switch (action) {
      case 'left': return tryMove(moved({ col: state.current.col - 1 }));
      case 'right': return tryMove(moved({ col: state.current.col + 1 }));
      case 'rotate': return quiet(rotate(state));
      case 'hold': return quiet(hold(state));
      case 'hard': return lock({ ...state, current: dropped(state.board, state.current) });
      case 'soft': {
        const lower = moved({ row: state.current.row + 1 });
        return collides(state.board, lower) ? lock(state) : quiet({ ...state, current: lower });
      }
      default: return quiet(state);
    }
  },

  // 時間を進める。テトリスは消える演出で待たないので、落ちる分だけ
  settle(state) { return quiet(state); },
  fall(state, ms) {
    if (state.gameOver) return quiet(state);
    const fallTime = state.fallTime + ms;
    if (fallTime < gravityMs(state.level)) return quiet({ ...state, fallTime });
    return rules.apply({ ...state, fallTime: 0 }, 'soft');
  },
  canAct: state => !state.gameOver,

  addGarbage(state, amount) { return { ...state, pendingGarbage: state.pendingGarbage + amount }; },

  // 画面・CPU・対戦相手に見せる内容。これから出る順番（bag）は入れない
  viewFor(state) {
    const { bag, pendingGarbage, fallTime, ...shown } = state;
    return shown;
  }
};
