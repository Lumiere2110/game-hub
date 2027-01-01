// ルドーのルール。画面のことは何も知らない。
//
// 席 … 0 赤、1 緑、2 黄、3 青。遊ばない色は active に入らない
// 状態 … tokens[席][コマ] = 進んだ数。-1＝陣地、0〜50＝外側の道、51〜55＝自分の色の通路、56＝ゴール
//        turn、phase（'roll'＝サイコロを振る | 'move'＝コマを選ぶ | 'over'）、dice、sixCount（6が続いた回数）、winner
// 操作 … { type: 'roll' } | { type: 'move', token }
// 出来事 … 画面はこれを順に見せるだけで、ルールは演出を待たない
//   { type: 'roll', seat, value, next }   next … 'choose'（コマを選ぶ） | 'none'（動かせない） | 'third-six'（6が3回で終わり）
//   { type: 'move', seat, token, steps }  steps … 通るマス（進んだ数の一覧）
//   { type: 'capture', seat, victims }    victims … 陣地に戻るコマ [[席, コマ], …]
//   { type: 'goal', seat }
//   { type: 'again', seat, six }          もう一度振れる。six … 6が出たことだけが理由
export const START = -1, LAST_TRACK = 50, FINISH = 56, TRACK_LENGTH = 52;
const OFFSETS = [0, 13, 26, 39];                               // 色ごとのスタートの位置
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);   // コマを取られないマス（スタートと★）

// 進んだ数 → 外側の道のどのマスか
export const trackCell = (seat, steps) => (steps + OFFSETS[seat]) % TRACK_LENGTH;
export const isOnTrack = steps => steps >= 0 && steps <= LAST_TRACK;

export function movableTokens(state, seat, dice) {
  return [0, 1, 2, 3].filter(token => {
    const at = state.tokens[seat][token];
    return at === START ? dice === 6 : at < FINISH && at + dice <= FINISH;     // ゴールにはぴったりの目が必要
  });
}
export const destination = (at, dice) => at === START ? 0 : at + dice;

// そのマスにいる相手のコマ
export function opponentsAt(state, seat, cell) {
  return state.active.filter(other => other !== seat).flatMap(other =>
    state.tokens[other].flatMap((at, token) => isOnTrack(at) && trackCell(other, at) === cell ? [[other, token]] : []));
}
function nextTurn(state) {
  const { active, turn } = state;
  return { ...state, turn: active[(active.indexOf(turn) + 1) % active.length], phase: 'roll', sixCount: 0 };
}

function roll(state) {
  const seat = state.turn, value = 1 + Math.floor(Math.random() * 6);
  const rolled = { ...state, dice: value, sixCount: state.sixCount + (value === 6 ? 1 : 0) };
  const event = next => [{ type: 'roll', seat, value, next }];
  if (rolled.sixCount >= 3) return { state: nextTurn(rolled), events: event('third-six') };
  if (!movableTokens(rolled, seat, value).length) {
    return { state: value === 6 ? rolled : nextTurn(rolled), events: event('none') };
  }
  return { state: { ...rolled, phase: 'move' }, events: event('choose') };
}

function move(state, token) {
  const seat = state.turn, dice = state.dice, from = state.tokens[seat][token], to = destination(from, dice);
  const tokens = state.tokens.map(list => [...list]);
  tokens[seat][token] = to;
  const first = from === START ? 0 : from + 1;
  const events = [{ type: 'move', seat, token, steps: Array.from({ length: to - first + 1 }, (_, i) => first + i) }];

  const cell = trackCell(seat, to);
  const victims = isOnTrack(to) && !SAFE.has(cell) ? opponentsAt(state, seat, cell) : [];
  for (const [other, t] of victims) tokens[other][t] = START;
  if (victims.length) events.push({ type: 'capture', seat, victims });
  const goal = to === FINISH;
  if (goal) events.push({ type: 'goal', seat });

  const moved = { ...state, tokens };
  if (tokens[seat].every(at => at === FINISH)) return { state: { ...moved, phase: 'over', winner: seat }, events };
  const bonus = victims.length > 0 || goal;
  if (dice !== 6 && !bonus) return { state: nextTurn(moved), events };
  events.push({ type: 'again', seat, six: !bonus });
  return { state: { ...moved, phase: 'roll', sixCount: dice === 6 ? state.sixCount : 0 }, events };
}

export const rules = {
  // active … 遊ぶ色の席番号（2つ以上、小さい順）
  setup({ active }) {
    return {
      active, tokens: Array.from({ length: 4 }, () => Array(4).fill(START)),
      turn: active[0], phase: 'roll', dice: null, sixCount: 0, winner: null
    };
  },
  legalActions(state, seat) {
    if (seat !== state.turn) return [];
    if (state.phase === 'roll') return [{ type: 'roll' }];
    if (state.phase === 'move') return movableTokens(state, seat, state.dice).map(token => ({ type: 'move', token }));
    return [];
  },
  apply(state, seat, action) {
    const legal = action && rules.legalActions(state, seat).some(a => a.type === action.type && a.token === action.token);
    if (!legal) return { error: 'illegal' };
    return action.type === 'roll' ? roll(state) : move(state, action.token);
  },
  result: state => state.phase === 'over' ? { winner: state.winner } : null,
  viewFor: state => state,           // 隠すものがないゲームなので、全員に同じ内容を見せる

  // 選べるコマが1つだけ（または、どれを選んでも同じ）なら、その操作。人の代わりに自動で進める
  onlyMove(state) {
    if (state.phase !== 'move') return null;
    const moves = movableTokens(state, state.turn, state.dice);
    const places = new Set(moves.map(token => state.tokens[state.turn][token]));
    return places.size === 1 ? { type: 'move', token: moves[0] } : null;
  }
};

export const goalCount = (state, seat) => state.tokens[seat].filter(at => at === FINISH).length;
// 順位：ゴールしたコマの数が多い順、同じなら進んだ数が多い順
export function ranking(state) {
  const score = seat => goalCount(state, seat) * 100 + state.tokens[seat].reduce((sum, at) => sum + Math.max(at, 0), 0);
  return [...state.active].sort((a, b) => score(b) - score(a));
}
