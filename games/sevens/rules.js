// 七並べのルール。画面のことは何も知らない。
//
// カード … 「スート+ランク」の文字（例: S7, H13）。A=1, J=11, Q=12, K=13
// 操作（action） … { type: 'play', card } / { type: 'pass' }
export const SUITS = ['S', 'H', 'D', 'C'];
export const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
export const PASS_LIMIT = 3;
export const rankOf = card => +card.slice(1);
export const suitOf = card => card[0];
export const rankLabel = rank => RANK_LABEL[rank] || String(rank);

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
const sortHand = hand => hand.sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

// 手札のうち、場の端につながるカード
export function playableCards(board, hand) {
  return hand.filter(card => {
    const ends = board[suitOf(card)], rank = rankOf(card);
    return rank === ends.lo - 1 || rank === ends.hi + 1;
  });
}

const isActive = (G, seat) => G.hands[seat].length > 0 && !G.out.includes(seat);
function nextActive(G, from) {
  for (let k = 1; k <= G.n; k++) {
    const seat = (from + k) % G.n;
    if (isActive(G, seat)) return seat;
  }
  return -1;
}

// ---------- 状態を変える関数（G は apply が作った写し） ----------
// 脱落者のカードは7から離れた位置にも置かれるので、場の端は7から連続して埋まっている範囲で判断する
function place(G, card) {
  G.placed.push(card);
  for (const s of SUITS) {
    let lo = 7, hi = 7;
    while (lo > 1 && G.placed.includes(s + (lo - 1))) lo--;
    while (hi < 13 && G.placed.includes(s + (hi + 1))) hi++;
    G.board[s] = { lo, hi };
  }
}
// 手番を次の人へ。残りが1人になったら終わり
function goNext(G, seat, events) {
  const left = G.hands.map((_, i) => i).filter(i => isActive(G, i));
  if (left.length > 1) { G.turn = nextActive(G, seat); return; }
  G.finished.push(...left);
  G.phase = 'over';
  events.push({ type: 'end', winner: ranking(G)[0] });
}
// 上がった順、そのあとに「後で脱落した人ほど上」
const ranking = G => [...G.finished, ...G.out.slice().reverse()];

function play(G, seat, card, events) {
  G.hands[seat] = G.hands[seat].filter(c => c !== card);
  place(G, card);
  G.last = card;
  events.push({ type: 'play', seat, card });
  G.log = `${G.names[seat]}：${SUIT_MARK[suitOf(card)]}${rankLabel(rankOf(card))}`;
  if (!G.hands[seat].length) {
    G.finished.push(seat);
    G.log += `　${G.names[seat]}が上がり！`;
  }
  goNext(G, seat, events);
}
function pass(G, seat, events) {
  G.last = null;
  if (G.passes[seat] > 0) {
    G.passes[seat]--;
    G.log = `${G.names[seat]}：パス（残り${G.passes[seat]}回）`;
    events.push({ type: 'pass', seat });
  } else {
    // パスの回数を使い切っていたら脱落。手札はすべて場に置く
    const cards = G.hands[seat];
    G.out.push(seat);
    G.burst.push(...cards);
    for (const card of cards) place(G, card);
    G.hands[seat] = [];
    G.log = `${G.names[seat]}はパスの上限を超えたので脱落`;
    events.push({ type: 'out', seat, cards });
  }
  goNext(G, seat, events);
}

export const rules = {
  // names … 席の順の名前
  setup({ names }) {
    const n = names.length;
    const deck = [];
    for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push(s + r);
    shuffle(deck);
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((card, i) => hands[i % n].push(card));
    const first = hands.findIndex(hand => hand.includes('D7'));
    const G = {
      n, names: [...names],
      hands: hands.map(hand => sortHand(hand.filter(card => rankOf(card) !== 7))),   // 7は最初から場に並べる
      board: Object.fromEntries(SUITS.map(s => [s, { lo: 7, hi: 7 }])),              // 7から続いている範囲
      placed: SUITS.map(s => s + 7),
      burst: [],             // 脱落した人が置いたカード
      passes: Array(n).fill(PASS_LIMIT),
      finished: [],          // 上がった順
      out: [],               // 脱落した順
      turn: first,
      phase: 'play',         // 'play' | 'over'
      last: null,
      log: `${names[first]}が♦7を持っていたので最初の番です`
    };
    // 7しか持っていなかった人はその時点で上がり
    G.hands.forEach((hand, seat) => { if (!hand.length) G.finished.push(seat); });
    if (!isActive(G, G.turn)) G.turn = nextActive(G, G.turn);
    return G;
  },

  legalActions(G, seat) {
    if (G.phase !== 'play' || G.turn !== seat) return [];
    return [...playableCards(G.board, G.hands[seat]).map(card => ({ type: 'play', card })), { type: 'pass' }];
  },

  apply(state, seat, action) {
    const legal = action && rules.legalActions(state, seat).find(a => a.type === action.type && a.card === action.card);
    if (!legal) return { error: 'その操作はできません' };
    const G = structuredClone(state), events = [];
    if (legal.type === 'play') play(G, seat, legal.card, events); else pass(G, seat, events);
    return { state: G, events };
  },

  result: G => G.phase === 'over' ? { winner: ranking(G)[0], ranking: ranking(G) } : null,

  // ほかの人の手札は枚数だけにする
  viewFor(G, seat) {
    return { ...G, hands: G.hands.map((hand, i) => i === seat ? hand : hand.length), me: seat };
  },

  // 通信が切れた人の代わりを CPU がするとき
  takeOver(state, seat) {
    return { ...state, log: `${state.names[seat]}：切断したためCPUが代わります` };
  }
};
