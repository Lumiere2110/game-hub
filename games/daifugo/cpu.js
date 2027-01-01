// 大富豪の CPU。自分の席から見える内容（rules.viewFor の結果）だけで決める。
import { JOKER, JOKER_RANK, SUITS, analyze, foulOf, isReversed, legalPlay, rankOf } from './cards.js';
import { isActive } from './rules.js';

// 手札から出せる組を全部作る
function allPlays(hand) {
  const found = [];
  const joker = hand.includes(JOKER);
  const byRank = {};
  for (const c of hand) if (c !== JOKER) (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c);
  for (const same of Object.values(byRank)) {
    for (let n = 1; n <= same.length; n++) {
      found.push(same.slice(0, n));
      if (joker) found.push(same.slice(0, n).concat(JOKER));
    }
  }
  if (joker) found.push([JOKER]);
  for (const s of SUITS) {                       // 階段
    for (let lo = 3; lo <= 13; lo++) {
      for (let length = 3; lo + length - 1 <= 15; length++) {
        const cards = [];
        let missing = 0;
        for (let r = lo; r < lo + length; r++) {
          if (hand.includes(s + r)) cards.push(s + r); else missing++;
        }
        if (missing === 0) found.push(cards);
        else if (missing === 1 && joker && cards.length >= 2) found.push(cards.concat(JOKER));
        if (missing > 1) break;
      }
    }
  }
  return found.map(analyze).filter(Boolean);
}

const strengthOf = (rank, rev) => rev ? 18 - rank : rank;
function strength(play, rev) {
  const rank = play.type === 'group' ? play.rank : play.lo;
  return rank === JOKER_RANK ? 20 : strengthOf(rank, rev);
}

// 出すカード。パスするなら null
function choosePlay(view) {
  const hand = view.hands[view.me], field = view.field && view.field.play, rev = isReversed(view);
  let plays = allPlays(hand).filter(play => legalPlay(play, view));
  if (!plays.length) return null;
  const finisher = plays.find(play => play.n === hand.length && !foulOf(play, view));
  if (finisher) return finisher.cards;
  // 反則上がりになる手は、ほかに出せる手があれば避ける
  const safe = plays.filter(play => play.n !== hand.length);
  if (safe.length) plays = safe;
  const countOf = {};
  for (const c of hand) countOf[rankOf(c)] = (countOf[rankOf(c)] || 0) + 1;
  // 手札が弱いときは革命を狙う
  const average = hand.reduce((sum, c) => sum + rankOf(c), 0) / hand.length;
  if (!field && !view.rev && average < 8.5) {
    const revolution = plays.find(play => play.type === 'group' && play.n >= 4 && !play.cards.includes(JOKER));
    if (revolution) return revolution.cards;
  }
  const score = play => {                        // 小さいほど先に出す
    let s = strength(play, rev);
    if (play.cards.includes(JOKER)) s += 8;
    if (play.type === 'group' && play.rank !== JOKER_RANK && play.n < countOf[play.rank]) s += 2.5;   // 組を崩さない
    if (play.type === 'group' && play.n >= 4) s += 6;                                                  // 革命は温存
    if (!field) s -= play.n * 0.6;                                                                     // 親のときは枚数を多く出す
    return s + Math.random() * 0.5;
  };
  plays.sort((a, b) => score(a) - score(b));
  // 場があり、強いカードしか出せないときは温存してパスすることがある
  if (field && strength(plays[0], rev) >= 14 && hand.length > 4 && Math.random() < 0.6) return null;
  return plays[0].cards;
}

// 7渡し・10捨てで手放すカード（弱い順）
function weakest(view, count) {
  const power = c => c === JOKER ? 99 : strengthOf(rankOf(c), view.rev);
  return view.hands[view.me].slice().sort((a, b) => power(a) - power(b)).slice(0, count);
}

export function chooseAction(view) {
  const me = view.me;
  if (view.phase !== 'play' || view.turn !== me) return null;
  if (view.pending) {
    const { type, k } = view.pending.steps[0];
    const cards = weakest(view, k);
    if (type === 'ten') return { type, cards };
    // 7渡しは、手札がいちばん少ない相手（上がりそうな人）に渡す
    const others = view.hands.map((_, seat) => seat).filter(seat => seat !== me && isActive(view, seat));
    others.sort((a, b) => view.hands[a] - view.hands[b]);
    return { type, cards, to: others[0] };
  }
  const cards = choosePlay(view);
  return cards ? { type: 'play', cards } : { type: 'pass' };
}
