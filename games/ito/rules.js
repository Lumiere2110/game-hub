// ito（クモノイト・協力モード）のルール。画面のことは何も知らない。
// レベル n では1人 n 枚。ライフがなくなる前に、目標のレベルまで小さい順に出し切れば勝ち。
//
// 席 … 0 から。0 はホスト。-1 は「1台で遊ぶ」の端末で、だれの分でも操作できる
// 操作（action） … { type: 'expr', idx, text, seat } idx 枚目のカードを言葉で表す / { type: 'play', seat } 一番小さいカードを出す
//                  { type: 'reroll' } テーマを変える / { type: 'next' } 次のレベルへ（seat は 1台のときだけ使う）
import { THEMES } from './themes.js';

export const START_LIVES = 3, EXPR_LENGTH = 20, MAX_NUMBER = 100;

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
// そのレベルで1人に配る枚数（全員に行きわたる数まで）
export const cardsPerPlayer = (level, players) => Math.min(level, Math.floor(MAX_NUMBER / players));
const canLead = seat => seat <= 0;       // 先に進められるのは、ホストか1台の端末

// ---------- 状態を変える関数（G は apply などが作った写し） ----------
function nextTheme(G) {
  if (!G.themes.length) G.themes = shuffle(THEMES.slice());
  G.theme = G.themes.pop();
  G.exprs = G.hands.map(hand => hand.map(() => ''));
}
function nextLevel(G) {
  G.level++;
  // テーマを先に決めてから配る
  if (!G.themes.length) G.themes = shuffle(THEMES.slice());
  G.theme = G.themes.pop();
  const count = cardsPerPlayer(G.level, G.names.length);
  const numbers = shuffle(Array.from({ length: MAX_NUMBER }, (_, i) => i + 1));
  G.hands = G.names.map(() => numbers.splice(0, count).sort((a, b) => a - b));
  G.exprs = G.hands.map(hand => hand.map(() => ''));
  G.line = [];                // 出たカード { seat, n, kind: 'ok' | 'bad'（早すぎた） | 'lost'（捨てられた） }
  G.phase = 'play';           // play → clear（次のレベルへ） / win / fail
}
function checkClear(G) {
  if (G.hands.every(hand => !hand.length)) G.phase = G.level >= G.goal ? 'win' : 'clear';
}
// 席の手札を全部場に出して捨てる
function discardAll(G, seat) {
  G.hands[seat].forEach(n => G.line.push({ seat, n, kind: 'lost' }));
  G.hands[seat] = [];
}
// 一番小さいカードを出す。まだ出ていないもっと小さいカードがあれば失敗（ライフ−1、そのカードは捨てる）
function play(G, seat) {
  const n = G.hands[seat].shift();
  G.exprs[seat].shift();
  const lower = [];
  G.hands.forEach((hand, i) => {
    while (hand.length && hand[0] < n) { lower.push({ seat: i, n: hand.shift(), kind: 'lost' }); G.exprs[i].shift(); }
  });
  lower.sort((a, b) => a.n - b.n);
  G.line.push(...lower, { seat, n, kind: lower.length ? 'bad' : 'ok' });
  if (lower.length) G.lives--;
  if (G.lives <= 0) { G.phase = 'fail'; G.hands.forEach((_, i) => discardAll(G, i)); } else checkClear(G);
}

export const rules = {
  // goal … 目標のレベル
  setup({ names, goal = 3 }) {
    const G = { names, level: 0, goal, lives: START_LIVES, themes: shuffle(THEMES.slice()) };
    nextLevel(G);
    return G;
  },

  legalActions(G, seat) {
    if (G.phase === 'clear') return canLead(seat) ? [{ type: 'next' }] : [];
    if (G.phase !== 'play') return [];
    const mine = seat < 0
      ? G.hands.flatMap((hand, i) => hand.length ? [{ type: 'play', seat: i }, { type: 'expr', seat: i }] : [])
      : G.hands[seat].length ? [{ type: 'play' }, { type: 'expr' }] : [];
    return [...mine, ...(canLead(seat) && !G.line.length ? [{ type: 'reroll' }] : [])];
  },

  apply(state, seat, action) {
    const G = structuredClone(state), type = action?.type;
    const who = seat < 0 ? action?.seat : seat;
    if (type === 'play') {
      if (G.phase !== 'play' || !G.hands[who]?.length) return { error: '出せるカードがない' };
      play(G, who);
    } else if (type === 'expr') {
      const list = G.exprs[who];
      if (G.phase !== 'play' || !list || !Number.isInteger(action.idx) || action.idx < 0 || action.idx >= list.length) return { error: 'そのカードはない' };
      list[action.idx] = String(action.text || '').trim().slice(0, EXPR_LENGTH);
    } else if (type === 'reroll') {
      if (!canLead(seat) || G.phase !== 'play' || G.line.length) return { error: 'テーマを変えられない' };
      nextTheme(G);
    } else if (type === 'next') {
      if (!canLead(seat) || G.phase !== 'clear') return { error: '先に進めない' };
      nextLevel(G);
    } else return { error: '知らない操作' };
    return { state: G, events: [{ type }] };
  },

  // 途中で抜けた席：カードは公開して場から外す（進行が止まらないように）
  leave(state, seat) {
    const G = structuredClone(state);
    if (G.phase !== 'play') return G;
    discardAll(G, seat);
    G.exprs[seat] = [];
    checkClear(G);
    return G;
  },

  result: G => G.phase === 'win' || G.phase === 'fail' ? { won: G.phase === 'win' } : null,

  // 他人の手札は枚数だけ伝える
  viewFor({ themes, names, ...G }, seat) {
    return { ...G, hands: G.hands.map((hand, i) => i === seat ? hand : hand.length), me: seat };
  }
};
