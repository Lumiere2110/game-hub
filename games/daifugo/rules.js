// 大富豪のルール（進み方）。画面のことは何も知らない。カードの組や強さの判断は cards.js。
//
// 操作（action）
//   { type: 'play', cards } / { type: 'pass' }
//   { type: 'give', cards }        ラウンドの初めのカード交換で渡す
//   { type: 'seven', cards, to }   7渡し
//   { type: 'ten', cards }         10捨て（cards は空でもよい）
import {
  JOKER, JOKER_RANK, SUITS, analyze, cardText, cardsOfRank, foulOf, hasEight, isReversed, isSpade3Return,
  legalPlay, rankOf, sortHand, stepOf, suitKey
} from './cards.js';

export const TITLES = { daifugo: '大富豪', fugo: '富豪', heimin: '平民', hinmin: '貧民', daihinmin: '大貧民' };
const LOG_SIZE = 6;

function newDeck() {
  const deck = [JOKER];
  for (const s of SUITS) for (let r = 3; r <= 15; r++) deck.push(s + r);
  return deck;
}
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export const isActive = (G, seat) => !isEmpty(G.hands[seat]) && !G.order.includes(seat);
const isEmpty = hand => (Array.isArray(hand) ? hand.length : hand) === 0;    // 席から見た内容では枚数だけになっている
function nextActive(G, from) {
  for (let k = 1; k <= G.n; k++) {
    const seat = (from + k) % G.n;
    if (isActive(G, seat)) return seat;
  }
  return -1;
}
// cards が、重なりなく、全部その席の手札にあるか
const owns = (G, seat, cards) => Array.isArray(cards) && new Set(cards).size === cards.length &&
  cards.every(c => G.hands[seat].includes(c));

// ---------- 状態を変える関数（G は apply が作った写し） ----------
function addLog(G, text) { G.log.push(text); if (G.log.length > LOG_SIZE) G.log.shift(); }
function removeCards(G, seat, cards) { G.hands[seat] = G.hands[seat].filter(c => !cards.includes(c)); }
function addCards(G, seat, cards) { G.hands[seat].push(...cards); sortHand(G.hands[seat]); }
function clearField(G) {
  G.field = null;
  G.passed = Array(G.n).fill(false);
  G.jback = false;
  G.bind = {};
}

// 手番を次の人へ。最後に出した人まで戻ったら場が流れる
function advance(G, from) {
  const owner = G.field ? G.field.by : -1;
  for (let k = 1; k <= G.n; k++) {
    const seat = (from + k) % G.n;
    if (seat === owner) {
      clearField(G);
      G.turn = isActive(G, owner) ? owner : nextActive(G, owner);
      addLog(G, '場が流れました');
      G.flash = '場が流れました';
      return;
    }
    if (isActive(G, seat) && !G.passed[seat]) { G.turn = seat; return; }
  }
  clearField(G);
  G.turn = nextActive(G, from);
}
// 手を出し終わった後。cut（8切りなど）なら場を流して、同じ人がもう一度
function proceed(G, seat, cut) {
  if (!cut) { advance(G, seat); return; }
  clearField(G);
  G.turn = isActive(G, seat) ? seat : nextActive(G, seat);
}

// 手札がなくなった人の順位を決める。ラウンドが終わったら true
function finishPlayer(G, seat, foul) {
  if (foul) {
    G.fouls.push(seat);
    addLog(G, `${G.names[seat]}は${foul}で反則！最下位になります`);
  } else {
    G.order.push(seat);
    addLog(G, `${G.names[seat]}が${G.order.length}位で上がり！`);
  }
  const left = G.hands.map((_, i) => i).filter(i => isActive(G, i));
  if (left.length > 1) return false;
  G.order.push(...left);
  endRound(G);
  return true;
}
function endRound(G) {
  const n = G.n;
  G.order.push(...G.fouls.slice().reverse());     // 先に反則した人ほど下の順位
  G.fouls = [];
  G.pending = null;
  G.order.forEach((seat, place) => {
    let title = 'heimin';
    if (place === 0) title = 'daifugo';
    else if (place === n - 1) title = 'daihinmin';
    else if (n >= 4 && place === 1) title = 'fugo';
    else if (n >= 4 && place === n - 2) title = 'hinmin';
    G.titles[seat] = title;
    G.points[seat] += n - 1 - place;
  });
  G.phase = 'roundEnd';
  G.field = null;
}

// 前の手と続いていたら縛りをかける（場が流れるまで続く）
function addBinds(G, prev, play, rev, say) {
  const R = G.rules;
  if (!prev || prev.rank === JOKER_RANK || play.rank === JOKER_RANK) return;
  if (R.numLock && !G.bind.num && stepOf(prev, play, rev) === 1) { G.bind.num = true; say('数字縛り！'); }
  if (R.parity && !('parity' in G.bind) && prev.type === 'group' && play.type === 'group' && prev.rank % 2 === play.rank % 2) {
    G.bind.parity = play.rank % 2;
    say(play.rank % 2 ? '奇数縛り！' : '偶数縛り！');
  }
  if (R.suitLock && !G.bind.suit && suitKey(prev) && suitKey(prev) === suitKey(play)) {
    G.bind.suit = suitKey(play);
    say('マーク縛り！');
  }
}
const isRevolution = (play, R) =>
  (play.type === 'group' && play.n >= 4 && play.rank !== JOKER_RANK) ||
  (R.seqRev && play.type === 'seq' && play.n >= 4) ||
  (R.nineRev && play.type === 'group' && play.rank === 9 && play.n === 3);

function doPlay(G, seat, { cards }) {
  if (!owns(G, seat, cards)) return 'そのカードは持っていません';
  const play = analyze(cards);
  if (!play || !legalPlay(play, G)) return 'その組み合わせは出せません';
  const R = G.rules, prev = G.field && G.field.play, rev = isReversed(G);
  const spade3 = isSpade3Return(play, prev, R);
  removeCards(G, seat, cards);
  G.field = { play, by: seat };
  addLog(G, `${G.names[seat]}：${cards.map(cardText).join(' ')}`);

  const effects = [];           // 「革命！」など、大きく知らせること
  const say = text => { effects.push(text); addLog(G, text); };
  addBinds(G, prev, play, rev, say);
  if (isRevolution(play, R)) { G.rev = !G.rev; say(G.rev ? '革命！' : '革命返し！'); }
  if (R.jback && cardsOfRank(play, 11) > 0) { G.jback = !G.jback; say(G.jback ? 'Jバック！' : 'Jバック解除！'); }
  if (spade3) say('スペ3返し！');
  const out = G.hands[seat].length === 0;
  const foul = out ? foulOf(play, G) : null;
  if (hasEight(play)) say('8切り！');
  G.flash = effects.length ? effects.join(' ') : null;
  if (out && finishPlayer(G, seat, foul)) return;

  // 7渡し・10捨て：本人が選ぶまで待つ
  const cut = hasEight(play) || spade3, steps = [];
  if (!out && R.seven && cardsOfRank(play, 7)) steps.push({ type: 'seven', k: cardsOfRank(play, 7) });
  if (!out && R.ten && cardsOfRank(play, 10)) steps.push({ type: 'ten', k: cardsOfRank(play, 10) });
  if (steps.length) G.pending = { p: seat, cut, steps };
  else proceed(G, seat, cut);
}

function doPass(G, seat) {
  G.passed[seat] = true;
  G.flash = null;
  addLog(G, `${G.names[seat]}：パス`);
  advance(G, seat);
}

// 7渡し・10捨ての1段階が終わったら、次の段階か、ふつうの進行へ
function stepDone(G, seat) {
  const { cut, steps } = G.pending;
  steps.shift();
  if (steps.length && G.hands[seat].length) return;
  G.pending = null;
  if (G.hands[seat].length === 0 && finishPlayer(G, seat, null)) return;
  proceed(G, seat, cut);
}
function doSeven(G, seat, { cards, to }) {
  const count = Math.min(G.pending.steps[0].k, G.hands[seat].length);
  if (!owns(G, seat, cards) || cards.length !== count) return `${count}枚選んでください`;
  if (!Number.isInteger(to) || to === seat || !G.hands[to] || !isActive(G, to)) return 'その人には渡せません';
  removeCards(G, seat, cards);
  addCards(G, to, cards);
  addLog(G, `${G.names[seat]}が7渡し：${G.names[to]}に${count}枚`);
  G.flash = '7渡し！';
  stepDone(G, seat);
}
function doTen(G, seat, { cards }) {
  if (!owns(G, seat, cards) || cards.length > G.pending.steps[0].k) return 'そのカードは捨てられません';
  removeCards(G, seat, cards);
  addLog(G, cards.length ? `${G.names[seat]}が10捨て：${cards.map(cardText).join(' ')}` : `${G.names[seat]}は10捨てをしませんでした`);
  if (cards.length) G.flash = '10捨て！';
  stepDone(G, seat);
}

// ---------- ラウンドの初めのカード交換 ----------
function setupExchange(G, cpu) {
  const titles = G.prevTitles, seatOf = title => titles.indexOf(title);
  G.turn = Math.max(0, seatOf('daihinmin'));
  for (const [rich, poor, k] of [[seatOf('daifugo'), seatOf('daihinmin'), 2], [seatOf('fugo'), seatOf('hinmin'), 1]]) {
    if (rich < 0 || poor < 0) continue;
    // 下位は最も強いカードを自動で差し出す
    const strong = G.hands[poor].slice().sort((a, b) => rankOf(b) - rankOf(a)).slice(0, k);
    removeCards(G, poor, strong);
    addCards(G, rich, strong);
    addLog(G, `${G.names[poor]}（${TITLES[titles[poor]]}）→ ${G.names[rich]}（${TITLES[titles[rich]]}）に${k}枚`);
    G.gives.push({ from: rich, to: poor, k, got: strong });
  }
  G.phase = G.gives.length ? 'exchange' : 'play';
  for (const give of G.gives.slice()) if (cpu[give.from]) giveWeakest(G, give.from);
}
function doGive(G, seat, { cards }) {
  const give = G.gives.find(g => g.from === seat);
  if (!owns(G, seat, cards) || cards.length !== give.k) return `${give.k}枚選んでください`;
  removeCards(G, seat, cards);
  addCards(G, give.to, cards);
  G.gives = G.gives.filter(g => g !== give);
  if (!G.gives.length) {
    G.phase = 'play';
    addLog(G, `カード交換が終わりました。${G.names[G.turn]}から始めます`);
  }
}
// CPU は、手札の弱いほうから渡す
function giveWeakest(G, seat) {
  const give = G.gives.find(g => g.from === seat);
  if (give) doGive(G, seat, { cards: G.hands[seat].slice(0, give.k) });
}

const moves = { play: doPlay, pass: doPass, give: doGive, seven: doSeven, ten: doTen };

export const rules = {
  // names … 席の順の名前。cpu … 席ごとに CPU かどうか。localRules … ローカルルール（local-rules.js の key）
  // previous … 前のラウンドの状態。あれば得点・位・ローカルルールを引き継いで、カード交換から始める
  setup({ names, cpu = [], localRules = {} }, previous = null) {
    const n = names.length;
    const hands = Array.from({ length: n }, () => []);
    shuffle(newDeck()).forEach((card, i) => hands[i % n].push(card));
    hands.forEach(sortHand);
    const G = {
      n, names: [...names],
      round: previous ? previous.round + 1 : 1,
      points: previous ? [...previous.points] : Array(n).fill(0),
      prevTitles: previous ? [...previous.titles] : Array(n).fill(null),
      titles: Array(n).fill(null),
      hands,
      field: null,          // { play, by }
      passed: Array(n).fill(false),
      order: [],            // 上がった順
      turn: 0,
      rev: false,           // 革命中
      phase: 'play',        // 'exchange' | 'play' | 'roundEnd'
      gives: [],            // 交換で上位が渡す: { from, to, k, got }
      log: [],
      flash: null,          // 「革命！」など、今起きた大きなこと
      rules: previous ? previous.rules : { ...localRules },
      jback: false,         // Jバック中
      bind: {},             // 縛り
      pending: null,        // 7渡し・10捨ての途中 { p, cut, steps: [{ type, k }] }
      fouls: []             // 反則上がりした人（最下位から）
    };
    if (previous) setupExchange(G, cpu);
    else {
      G.turn = hands.findIndex(hand => hand.includes('D3'));
      addLog(G, `${G.names[G.turn]}が♦3を持っているので親です`);
    }
    return G;
  },

  // カードの選び方は何千通りにもなるので、ほかのゲームと違って「今できる操作の種類」だけを返す。
  // どのカードが出せるかは、cards.js の analyze と legalPlay で調べる
  legalActions(G, seat) {
    if (G.phase === 'exchange') return G.gives.some(g => g.from === seat) ? [{ type: 'give' }] : [];
    if (G.phase !== 'play' || G.turn !== seat) return [];
    if (G.pending) return G.pending.p === seat ? [{ type: G.pending.steps[0].type }] : [];
    return G.field ? [{ type: 'play' }, { type: 'pass' }] : [{ type: 'play' }];
  },

  apply(state, seat, action) {
    if (!action || !rules.legalActions(state, seat).some(a => a.type === action.type)) return { error: 'その操作はできません' };
    const G = structuredClone(state);
    const error = moves[action.type](G, seat, action);
    if (error) return { error };
    // 出来事は全員に見せてよいことだけ（渡したカードの中身は入れない）
    const events = [{ type: action.type, seat, ...(action.type === 'play' ? { cards: action.cards } : {}) }];
    if (G.flash) events.push({ type: 'flash', text: G.flash });
    if (G.phase === 'roundEnd') events.push({ type: 'end', winner: G.order[0] });
    return { state: G, events };
  },

  result: G => G.phase === 'roundEnd' ? { winner: G.order[0], ranking: G.order } : null,

  // ほかの人の手札は枚数だけ。交換で受け取ったカードは当事者にだけ見せる
  viewFor(G, seat) {
    return {
      ...G,
      hands: G.hands.map((hand, i) => i === seat ? hand : hand.length),
      gives: G.gives.map(g => g.from === seat || g.to === seat ? g : { ...g, got: [] }),
      me: seat
    };
  },

  // 通信が切れた人の代わりを CPU がするとき。交換待ちなら代わりに渡す
  takeOver(state, seat) {
    const G = structuredClone(state);
    giveWeakest(G, seat);
    addLog(G, `${G.names[seat]}：切断したためCPUが代わります`);
    return G;
  }
};
