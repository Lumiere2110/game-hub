// 大富豪のカードと、出せるかどうかの判断。状態は変えない。
// 引数の S は「全体の状態」でも「席から見た内容」でもよいので、ルール・CPU・画面のどれからも使える。
//
// カード … 「スート+ランク」の文字（例: S3, H12）。11=J 12=Q 13=K 14=A 15=2、ジョーカーは JK（16）
// 手（play） … 出したカードの組を調べた結果
//   同じ数字の組 { type: 'group', n, rank, cards }   階段 { type: 'seq', n, lo, hi, cards }
export const SUITS = ['S', 'H', 'D', 'C'];
export const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' };
export const JOKER = 'JK';
export const JOKER_RANK = 16;
export const rankOf = card => card === JOKER ? JOKER_RANK : +card.slice(1);
export const suitOf = card => card[0];
export const rankLabel = rank => RANK_LABEL[rank] || String(rank);
export const cardText = card => card === JOKER ? 'JOKER' : SUIT_MARK[suitOf(card)] + rankLabel(rankOf(card));
export const sortHand = hand => hand.sort((a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

// ---------- 出したカードの組を調べる ----------
// 同じ数字の組（ジョーカーは代用可）か、同じスート3枚以上の階段。どちらでもなければ null
export function analyze(cards) {
  if (!cards || !cards.length) return null;
  const normal = cards.filter(c => c !== JOKER);
  const n = cards.length;
  if (normal.length === 0) return n === 1 ? { type: 'group', n: 1, rank: JOKER_RANK, cards } : null;
  const ranks = normal.map(rankOf);
  if (ranks.every(r => r === ranks[0])) return { type: 'group', n, rank: ranks[0], cards };
  if (n >= 3 && normal.every(c => suitOf(c) === suitOf(normal[0]))) {
    const sorted = ranks.slice().sort((a, b) => a - b);
    if (new Set(sorted).size !== sorted.length) return null;
    const min = sorted[0], max = sorted[sorted.length - 1];
    if (max - min + 1 > n) return null;
    let lo = min;
    if (lo + n - 1 > 15) lo = 15 - n + 1;
    if (lo < 3) return null;
    return { type: 'seq', n, lo, hi: lo + n - 1, cards };
  }
  return null;
}
const isLoneJoker = play => play.type === 'group' && play.rank === JOKER_RANK;
export const isSpade3Return = (play, field, R) =>
  !!(R.spade3 && field && isLoneJoker(field) && field.n === 1 && play.n === 1 && play.cards[0] === 'S3');
export const hasEight = play => play.type === 'group' ? play.rank === 8 : (play.lo <= 8 && 8 <= play.hi);
export const cardsOfRank = (play, rank) => play.cards.filter(c => c !== JOKER && rankOf(c) === rank).length;

// ---------- 強さ ----------
// 革命とJバックを合わせた「今の強さの向き」。true なら弱い数字ほど強い
export const isReversed = S => !!S.rev !== !!S.jback;
const rankKey = play => play.type === 'group' ? play.rank : play.lo;
// 前の手から見て、強い方向へいくつ進んだか（＋1なら1）
export const stepOf = (prev, play, rev) => rev ? rankKey(prev) - rankKey(play) : rankKey(play) - rankKey(prev);
export function canBeat(play, field, rev) {
  if (!field) return true;
  if (play.type !== field.type || play.n !== field.n) return false;
  if (play.type === 'group') {
    if (field.rank === JOKER_RANK) return false;
    if (play.rank === JOKER_RANK) return true;
  }
  return stepOf(field, play, rev) > 0;
}

// ---------- 縛り ----------
const normalsOf = play => play.cards.filter(c => c !== JOKER);
export const suitKey = play => {
  const normals = normalsOf(play);
  return normals.length === play.n ? normals.map(suitOf).sort().join('') : '';
};
function suitsFit(play, key) {
  const pool = key.split('');
  for (const c of normalsOf(play)) {
    const i = pool.indexOf(suitOf(c));
    if (i < 0) return false;
    pool.splice(i, 1);
  }
  return true;
}
export function bindText(S) {
  const b = S.bind || {}, out = [];
  if (b.num) out.push('数字縛り');
  if ('parity' in b) out.push(b.parity ? '奇数縛り' : '偶数縛り');
  if (b.suit) out.push('マーク縛り ' + b.suit.split('').map(s => SUIT_MARK[s]).join(''));
  return out;
}

// ---------- 出せるか・反則か ----------
// ローカルルールと縛りも含めて、この手を場に出せるか
export function legalPlay(play, S) {
  const field = S.field && S.field.play;
  if (!field) return true;
  const R = S.rules || {}, b = S.bind || {};
  if (isSpade3Return(play, field, R)) return true;
  const rev = isReversed(S);
  if (!canBeat(play, field, rev)) return false;
  if (isLoneJoker(play)) return true;                 // ジョーカー1枚出しは縛りに関係なく出せる
  if ((R.kaidan || b.num) && field.rank !== JOKER_RANK && stepOf(field, play, rev) !== 1) return false;
  if ('parity' in b && (play.type !== 'group' || play.rank % 2 !== b.parity)) return false;
  return !b.suit || suitsFit(play, b.suit);
}
// 上がりの手が反則なら、その理由（反則でなければ null）
export function foulOf(play, S) {
  const R = S.rules || {};
  if (R.jokerFinish && play.cards.includes(JOKER)) return 'ジョーカー上がり';
  if (R.threeFinish && S.rev && cardsOfRank(play, 3) > 0) return '3上がり';
  return null;
}
