// スピードのルール。画面・時計・通信のことは知らない。
//
// カード … 'H1'〜'H13'（♥）、D（♦）、S（♠）、C（♣）。席 0 が赤、席 1 が黒
// 状態 … players[席] = { deck:[山札], field:[場札4枚。なくなった場所は null] }
//        piles … 台札2つ（最後のカードが一番上）
//        phase … 'ready'（合図の前） | 'play' | 'over'
//        winner … 0 | 1 | -1（引き分け） | null
// 番はなく、2人とも好きなときに { type: 'play', slot, pile } で出せる。
// 台札を新しくする { type: 'flip' } は、時計を持つ進行役（session.js）だけが使う。
export const rankOf = card => Number(card.slice(1));
export const suitOf = card => card[0];

// 数字が1つ違えば出せる（KとAもつながる）
export function fits(card, top) {
  const gap = Math.abs(rankOf(card) - rankOf(top));
  return gap === 1 || gap === 12;
}
// 見えている内容だけで、その場札を出せる台札を調べる
export function playablePiles(view, slot) {
  const card = view.field[slot];
  if (view.phase !== 'play' || !card) return [];
  return [0, 1].filter(pile => view.piles[pile].top && fits(card, view.piles[pile].top));
}

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
const isEmpty = player => !player.deck.length && player.field.every(card => !card);
// 出し切った人がいれば終わり。台札を出し合って同時に出し切ったら引き分け
function checkWin(state) {
  const empty = state.players.map(isEmpty);
  if (!empty[0] && !empty[1]) return state;
  return { ...state, phase: 'over', winner: empty[0] && empty[1] ? -1 : empty[0] ? 0 : 1 };
}
const copy = state => ({
  ...state,
  players: state.players.map(p => ({ deck: [...p.deck], field: [...p.field] })),
  piles: state.piles.map(pile => [...pile])
});

export const rules = {
  setup() {
    const ranks = Array.from({ length: 13 }, (_, i) => i + 1);
    const deal = suits => shuffle(ranks.flatMap(r => suits.map(s => s + r)));
    const decks = [deal(['H', 'D']), deal(['S', 'C'])];
    return {
      players: decks.map(deck => ({ field: deck.slice(0, 4), deck: deck.slice(4) })),
      piles: [[], []], phase: 'ready', winner: null
    };
  },

  legalActions(state, seat) {
    const view = rules.viewFor(state, seat);
    return view.field.flatMap((_, slot) => playablePiles(view, slot).map(pile => ({ type: 'play', slot, pile })));
  },

  apply(state, seat, action) {
    if (action?.type === 'flip') return flip(state);
    const legal = action?.type === 'play' &&
      rules.legalActions(state, seat).some(a => a.slot === action.slot && a.pile === action.pile);
    if (!legal) return { error: 'illegal' };
    const next = copy(state), player = next.players[seat];
    next.piles[action.pile].push(player.field[action.slot]);
    player.field[action.slot] = player.deck.pop() || null;       // 山札から補充
    return { state: checkWin(next), events: [{ type: 'play', seat, slot: action.slot, pile: action.pile }] };
  },

  // 2人とも出せるカードがない
  isStuck: state => state.phase === 'play' && ![0, 1].some(seat => rules.legalActions(state, seat).length),

  result: state => state.phase === 'over' ? { winner: state.winner } : null,

  // その席から見える内容。山札の中身と順番は入れず、枚数だけにする
  viewFor(state, seat) {
    const other = state.players[1 - seat], mine = state.players[seat];
    return {
      field: [...mine.field], deck: mine.deck.length,
      otherField: [...other.field], otherDeck: other.deck.length,
      piles: state.piles.map(pile => ({ top: pile[pile.length - 1] || null, count: pile.length })),
      phase: state.phase,
      result: state.phase !== 'over' ? null : state.winner === -1 ? 'draw' : state.winner === seat ? 'win' : 'lose'
    };
  }
};

// 2人が1枚ずつ台札に出す。山札がなければ場札から出す
function flip(state) {
  if (state.phase === 'over') return { error: 'illegal' };
  const next = copy(state);
  next.players.forEach((player, seat) => {
    let card = player.deck.pop();
    if (!card) {
      const slot = player.field.findIndex(c => c);
      if (slot >= 0) { card = player.field[slot]; player.field[slot] = null; }
    }
    if (card) next.piles[seat].push(card);
  });
  next.phase = 'play';
  return { state: checkWin(next), events: [{ type: 'flip' }] };
}
