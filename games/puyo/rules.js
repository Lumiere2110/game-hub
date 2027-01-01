// ぷよぷよのルール（1人分の盤）。画面・キー操作・通信のことは知らない。
// 対戦は、この盤を人数分ならべて、消した得点に応じたおじゃまぷよを送り合うだけ。
//
// 盤の状態：
//   board … 12行×6列。0＝空き、1〜4＝色、5＝おじゃま
//   pair  … 落ちている2つ1組 { axisR, axisC, orientation, colorA, colorB }。連鎖の間は null
//   next  … 次の組 { a, b }
//   score, gameOver, pendingGarbage（次の組が出るときに降るおじゃまの数）, fallTime
//   chain   … 今の連鎖の数（連鎖のあと少しの間は、表示のために残る）
//   popping … はじけている途中のマス（行×6＋列）の一覧。なければ null
//   timer   … 次にすること { step, ms }。連鎖は「落ちる → はじける → 消える」を1段ずつ進める
export const COLS = 6, ROWS = 12;
const EMPTY = 0, OJAMA = 5, COLOR_COUNT = 4;
const START_COL = 2;
const GROUP_SIZE = 4;                 // この数以上つながると消える
const SCORE_PER_GARBAGE = 70;         // この得点ごとに、おじゃまを1つ送る
const NEIGHBORS = [[-1,0],[1,0],[0,-1],[0,1]];
const CHILD = [[-1,0],[0,1],[1,0],[0,-1]];      // 向きごとの、軸でない方のぷよの位置
const KICKS = [[0,0],[0,-1],[0,1],[-1,0]];      // 回せないときに、ずらして試す場所
// 連鎖を見せる時間（ミリ秒）
const LOCK_MS = 120, FALL_MS = 240, NO_FALL_MS = 60, POP_MS = 560, AFTER_POP_MS = 220, CHAIN_LABEL_MS = 700;
const GRAVITY_MS = 500;
// 得点の倍率：連鎖の数・色の数・つながった数で決まる
const CHAIN_POWER = [0,8,16,32,64,96,128,160,192,224,256,288,320,352,384,416,448,480,512];
const COLOR_BONUS = [0,3,6,12,24];
const groupBonus = size => size <= 4 ? 0 : size <= 10 ? size - 3 : 10;
const atMost = (table, index) => table[Math.min(index, table.length - 1)];

// ---------- 盤の計算 ----------
const emptyBoard = () => Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY));
const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const isFree = (board, r, c) => c >= 0 && c < COLS && r < ROWS && (r < 0 || board[r][c] === EMPTY);

export function childPos(pair) {
  const [dr, dc] = CHILD[pair.orientation];
  return { r: pair.axisR + dr, c: pair.axisC + dc };
}
export function fits(board, pair) {
  const child = childPos(pair);
  return isFree(board, pair.axisR, pair.axisC) && isFree(board, child.r, child.c);
}
export function dropped(board, pair) {
  let axisR = pair.axisR;
  while (fits(board, { ...pair, axisR: axisR + 1 })) axisR++;
  return { ...pair, axisR };
}
export function putPair(board, pair) {
  const next = board.map(row => row.slice());
  const child = childPos(pair);
  if (pair.axisR >= 0) next[pair.axisR][pair.axisC] = pair.colorA;
  if (child.r >= 0) next[child.r][child.c] = pair.colorB;
  return next;
}
// 浮いているぷよを下まで落とす
function dropAll(board) {
  const next = emptyBoard();
  for (let c = 0; c < COLS; c++) {
    const column = board.map(row => row[c]).filter(v => v !== EMPTY);
    column.forEach((v, i) => { next[ROWS - column.length + i][c] = v; });
  }
  return next;
}
// 4つ以上つながった色の集まりを探す
function findGroups(board) {
  const seen = new Set(), groups = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const color = board[r][c];
    if (color === EMPTY || color === OJAMA || seen.has(r * COLS + c)) continue;
    const cells = [[r, c]];
    seen.add(r * COLS + c);
    for (const [cr, cc] of cells) for (const [dr, dc] of NEIGHBORS) {      // cells は調べながら増える
      const nr = cr + dr, nc = cc + dc, key = nr * COLS + nc;
      if (!inside(nr, nc) || seen.has(key) || board[nr][nc] !== color) continue;
      seen.add(key);
      cells.push([nr, nc]);
    }
    if (cells.length >= GROUP_SIZE) groups.push({ color, cells });
  }
  return groups;
}
// 消えるマス：つながった色と、そのとなりのおじゃま
function cellsToPop(board, groups) {
  const keys = new Set();
  for (const { cells } of groups) for (const [r, c] of cells) {
    keys.add(r * COLS + c);
    for (const [dr, dc] of NEIGHBORS) {
      if (inside(r + dr, c + dc) && board[r + dr][c + dc] === OJAMA) keys.add((r + dr) * COLS + c + dc);
    }
  }
  return [...keys];
}
const removeCells = (board, keys) => board.map((row, r) => row.map((v, c) => keys.includes(r * COLS + c) ? EMPTY : v));
function popScore(groups, chain) {
  const count = groups.reduce((sum, g) => sum + g.cells.length, 0);
  const colors = new Set(groups.map(g => g.color)).size;
  const bonus = atMost(CHAIN_POWER, chain - 1) + atMost(COLOR_BONUS, colors - 1) +
    groups.reduce((sum, g) => sum + groupBonus(g.cells.length), 0);
  return count * 10 * Math.max(1, bonus);
}
// 連鎖を最後まで一気に計算する（CPU が置く場所を考えるときに使う）
export function resolveAll(board) {
  let score = 0;
  for (let chain = 1; ; chain++) {
    board = dropAll(board);
    const groups = findGroups(board);
    if (!groups.length) return { board, score };
    score += popScore(groups, chain);
    board = removeCells(board, cellsToPop(board, groups));
  }
}

// ---------- おじゃまと新しい組 ----------
// 6列に同じ数ずつ、余りは start の列から順に1つずつ降らせる。入りきらなければ overflow
function dropGarbage(board, total, start) {
  const next = board.map(row => row.slice());
  let overflow = false;
  for (let c = 0; c < COLS; c++) {
    const order = (c - start + COLS) % COLS;
    const count = Math.floor(total / COLS) + (order < total % COLS ? 1 : 0);
    if (!count) continue;
    const top = board.findIndex(row => row[c] !== EMPTY);
    const floor = top < 0 ? ROWS : top;
    if (floor < count) overflow = true;
    for (let r = Math.max(0, floor - count); r < floor; r++) next[r][c] = OJAMA;
  }
  return { board: next, overflow };
}
const randomColor = () => 1 + Math.floor(Math.random() * COLOR_COUNT);
const randomPair = () => ({ a: randomColor(), b: randomColor() });
const lose = state => ({ ...state, pair: null, gameOver: true });

function spawn(state) {
  if (state.pendingGarbage > 0) {
    const { board, overflow } = dropGarbage(state.board, state.pendingGarbage, Math.floor(Math.random() * COLS));
    state = { ...state, board, pendingGarbage: 0 };
    if (overflow) return lose(state);
  }
  const colors = state.next || randomPair();
  state = { ...state, next: randomPair() };
  const pair = { axisR: 0, axisC: START_COL, orientation: 0, colorA: colors.a, colorB: colors.b };
  return fits(state.board, pair) ? { ...state, pair } : lose(state);
}

// ---------- 操作 ----------
function rotate(state) {
  const orientation = (state.pair.orientation + 1) % 4;
  for (const [kr, kc] of KICKS) {
    const turned = { ...state.pair, orientation, axisR: state.pair.axisR + kr, axisC: state.pair.axisC + kc };
    if (fits(state.board, turned)) return { ...state, pair: turned };
  }
  return state;
}
// 組を盤に固定して、連鎖の処理を始める
function lock(state) {
  return {
    ...state, board: putPair(state.board, state.pair), pair: null,
    chain: 0, popping: null, chainScore: 0, timer: { step: 'fall', ms: LOCK_MS }
  };
}

// ---------- 連鎖を1段ずつ進める ----------
const STEPS = {
  fall(state) {
    const board = dropAll(state.board);
    const fell = String(board) !== String(state.board);
    return quiet({ ...state, board, timer: { step: 'pop', ms: fell ? FALL_MS : NO_FALL_MS } });
  },
  pop(state) {
    const groups = findGroups(state.board);
    if (!groups.length) return finishChain(state);
    const chain = state.chain + 1;
    return quiet({
      ...state, chain, popping: cellsToPop(state.board, groups),
      chainScore: state.chainScore + popScore(groups, chain), timer: { step: 'remove', ms: POP_MS }
    });
  },
  remove(state) {
    return quiet({
      ...state, board: removeCells(state.board, state.popping), popping: null,
      timer: { step: 'fall', ms: AFTER_POP_MS }
    });
  },
  // 次の組は動かせるまま、「○連鎖！」の表示だけを消す
  hideChain(state) { return quiet({ ...state, chain: 0, timer: null }); }
};
function finishChain(state) {
  const garbage = Math.floor(state.chainScore / SCORE_PER_GARBAGE);
  return {
    state: spawn({
      ...state, score: state.score + state.chainScore, chainScore: 0,
      timer: { step: 'hideChain', ms: CHAIN_LABEL_MS }
    }),
    events: garbage > 0 ? [{ type: 'garbage', amount: garbage }] : []
  };
}
const quiet = state => ({ state, events: [] });

export const rules = {
  cpuFalls: false,                    // CPU の組は時間では落ちず、置く場所が決まったら落とす

  // 相手の盤を映すだけのときに使う、何もない盤
  empty() {
    return {
      board: emptyBoard(), pair: null, next: null, score: 0, gameOver: false, pendingGarbage: 0,
      fallTime: 0, chain: 0, popping: null, chainScore: 0, timer: null
    };
  },
  setup() { return spawn(rules.empty()); },

  // action は 'left' 'right' 'rotate' 'soft'（1段下げる） 'hard'（一気に落とす）
  apply(state, action) {
    if (!rules.canAct(state)) return quiet(state);
    const tryMove = pair => quiet(fits(state.board, pair) ? { ...state, pair } : state);
    switch (action) {
      case 'left': return tryMove({ ...state.pair, axisC: state.pair.axisC - 1 });
      case 'right': return tryMove({ ...state.pair, axisC: state.pair.axisC + 1 });
      case 'rotate': return quiet(rotate(state));
      case 'hard': return quiet(lock({ ...state, pair: dropped(state.board, state.pair) }));
      case 'soft': {
        const lower = { ...state.pair, axisR: state.pair.axisR + 1 };
        return quiet(fits(state.board, lower) ? { ...state, pair: lower } : lock(state));
      }
      default: return quiet(state);
    }
  },

  // 時間を進める（1）：連鎖の処理。待ち時間が過ぎた分だけ段を進める
  // 返す events の { type: 'garbage', amount } は、相手に送るおじゃまの数
  settle(state, ms) {
    const events = [];
    while (state.timer && ms > 0) {
      if (state.timer.ms > ms) return { state: { ...state, timer: { ...state.timer, ms: state.timer.ms - ms } }, events };
      ms -= state.timer.ms;
      const done = STEPS[state.timer.step](state);
      state = done.state;
      events.push(...done.events);
    }
    return { state, events };
  },
  // 時間を進める（2）：組が落ちる
  fall(state, ms) {
    if (!rules.canAct(state)) return quiet(state);
    const fallTime = state.fallTime + ms;
    if (fallTime < GRAVITY_MS) return quiet({ ...state, fallTime });
    return rules.apply({ ...state, fallTime: 0 }, 'soft');
  },
  canAct: state => !!state.pair && !state.gameOver,

  addGarbage(state, amount) { return { ...state, pendingGarbage: state.pendingGarbage + amount }; },

  // 画面・CPU・対戦相手に見せる内容
  viewFor(state) {
    const { pendingGarbage, fallTime, chainScore, timer, ...shown } = state;
    return shown;
  }
};
