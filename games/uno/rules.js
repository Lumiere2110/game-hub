// UNO のルール。画面のことは何も知らない。
//
// カード … { id, c: 'R'|'Y'|'G'|'B'|'W', v: '0'〜'9' | 'S'(スキップ) | 'R'(リバース) | 'D2' | 'W' | 'W4' }
// 操作（action）
//   { type: 'play', id, color }  カードを出す。color はワイルドの色（省くと、出した後で選ぶ）
//   { type: 'color', color }     ワイルドの色を選ぶ
//   { type: 'draw' } / { type: 'pass' } / { type: 'uno' }
export const COLORS = ['R', 'Y', 'G', 'B'];
export const COLOR_NAME = { R: '赤', Y: '黄', G: '緑', B: '青' };
const LOG_SIZE = 6;
const isNumber = value => /^\d$/.test(value);
const pointsOf = card => isNumber(card.v) ? +card.v : (card.c === 'W' ? 50 : 20);
const cardName = card => card.c === 'W'
  ? (card.v === 'W4' ? 'ワイルドドロー4' : 'ワイルド')
  : `${COLOR_NAME[card.c]}の${{ S: 'スキップ', R: 'リバース', D2: 'ドロー2（+2）' }[card.v] || card.v}`;

function newDeck() {
  const deck = [];
  let id = 0;
  for (const c of COLORS) {
    deck.push({ id: id++, c, v: '0' });
    for (let k = 0; k < 2; k++) {
      for (let n = 1; n <= 9; n++) deck.push({ id: id++, c, v: String(n) });
      for (const v of ['S', 'R', 'D2']) deck.push({ id: id++, c, v });
    }
  }
  for (let k = 0; k < 4; k++) deck.push({ id: id++, c: 'W', v: 'W' }, { id: id++, c: 'W', v: 'W4' });
  return deck;
}
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ---------- 調べる関数（G は全体の状態でも、席から見た内容でもよい） ----------
export const topCard = G => G.discard[G.discard.length - 1];
// k 人先の席
export const nextSeat = (G, seat, k = 1) => ((seat + G.dir * k) % G.n + G.n) % G.n;
// 場に出せるカードか。ドロー2を受けている間は、ドロー2でしか返せない
export const playable = (G, card) => G.pending > 0
  ? card.v === 'D2'
  : card.c === 'W' || card.c === G.color || card.v === topCard(G).v;

// ---------- 状態を変える関数（G は apply が作った写し） ----------
function addLog(G, text) { G.logs.push(text); if (G.logs.length > LOG_SIZE) G.logs.shift(); }

function drawCards(G, seat, count) {
  const got = [];
  for (let i = 0; i < count; i++) {
    if (!G.deck.length) {                 // 山札がなくなったら、場の一番上以外を切り直す
      const top = G.discard.pop();
      G.deck = shuffle(G.discard);
      G.discard = [top];
      if (!G.deck.length) break;
    }
    const card = G.deck.pop();
    G.hands[seat].push(card);
    got.push(card);
  }
  if (G.hands[seat].length > 1) G.uno[seat] = false;
  return got;
}
function endTurn(G, seat, skip) {
  G.drawn = null;
  G.turn = nextSeat(G, seat, skip ? 2 : 1);
}

function play(G, seat, { id, color }, events) {
  if (G.phase !== 'play') return 'いまは出せません';
  const hand = G.hands[seat];
  const card = hand.find(c => c.id === id);
  if (!card || !playable(G, card)) return 'そのカードは出せません';
  if (G.drawn && G.drawn.id !== id) return '引いた後は、引いたカードだけ出せます';
  hand.splice(hand.indexOf(card), 1);
  G.discard.push(card);
  events.push({ type: 'play', seat, card });
  G.lastLine = `${G.names[seat]}が「${cardName(card)}」を出した`;
  if (hand.length === 1 && !G.uno[seat]) {
    const got = drawCards(G, seat, 2);
    events.push({ type: 'draw', seat, count: got.length });
    G.lastLine += '（UNOを言い忘れて2枚引いた！）';
  }
  if (hand.length === 0) { addLog(G, G.lastLine); finish(G, seat, events); return; }
  if (card.c !== 'W') G.color = card.c;
  else if (COLORS.includes(color)) G.color = color;
  else {
    G.phase = 'color';
    G.drawn = null;
    addLog(G, G.lastLine + '…色を選んでいます');
    return;
  }
  applyEffect(G, seat, card, events);
}

// 出したカードの効き目
function applyEffect(G, seat, card, events) {
  const next = nextSeat(G, seat), name = G.names[next];
  let line = G.lastLine || '';
  if (card.c === 'W') line += `　→ 色は${COLOR_NAME[G.color]}に`;
  let skip = false;
  if (card.v === 'S') {
    line += `　→ ${name}はおやすみ`;
    skip = true;
  } else if (card.v === 'R') {
    G.dir *= -1;
    if (G.n === 2) { line += `　→ 2人なので${name}はおやすみ`; skip = true; }   // 2人ならスキップと同じ
    else line += `　→ 順番が${G.dir === 1 ? '時計回り' : '反時計回り'}に`;
  } else if (card.v === 'D2') {
    // 引く枚数をためて次の人へ。次の人はドロー2で返すか、ためた枚数を引いて休み
    G.pending += 2;
    line += `　→ ${name}は+2で返すか、${G.pending}枚引く`;
  } else if (card.v === 'W4') {
    const got = drawCards(G, next, 4);
    events.push({ type: 'draw', seat: next, count: got.length });
    line += `　→ ${name}は4枚引いておやすみ`;
    skip = true;
  }
  addLog(G, line);
  endTurn(G, seat, skip);
}

function chooseColor(G, seat, { color }, events) {
  if (G.phase !== 'color' || !COLORS.includes(color)) return '色を選べません';
  G.color = color;
  G.phase = 'play';
  events.push({ type: 'color', seat, color });
  applyEffect(G, seat, topCard(G), events);
}

function draw(G, seat, action, events) {
  if (G.phase !== 'play' || G.drawn) return 'いまは引けません';
  const count = G.pending || 1;
  const got = drawCards(G, seat, count);
  events.push({ type: 'draw', seat, count: got.length });
  if (G.pending > 0) {                    // ドロー2を返さなかった：ためた枚数を引いて休み
    G.pending = 0;
    addLog(G, `${G.names[seat]}は${count}枚引いておやすみ`);
    endTurn(G, seat, false);
  } else if (got[0] && playable(G, got[0])) {
    G.drawn = got[0];                     // 出せるなら、出すかパスを選べる
    addLog(G, `${G.names[seat]}が山札から1枚引いた（出せるカード）`);
  } else {
    addLog(G, `${G.names[seat]}が山札から1枚引いた → 出せないので次の人へ`);
    endTurn(G, seat, false);
  }
}

function pass(G, seat, action, events) {
  if (G.phase !== 'play' || !G.drawn) return 'いまはパスできません';
  events.push({ type: 'pass', seat });
  addLog(G, `${G.names[seat]}はパス`);
  endTurn(G, seat, false);
}

function sayUno(G, seat, action, events) {
  if (G.phase !== 'play' || G.hands[seat].length !== 2 || G.uno[seat]) return 'いまは言えません';
  G.uno[seat] = true;
  events.push({ type: 'uno', seat });
  addLog(G, `${G.names[seat]}「UNO！」`);
}

function finish(G, seat, events) {
  G.phase = 'over';
  G.winner = seat;
  G.gained = G.hands.flat().reduce((sum, card) => sum + pointsOf(card), 0);
  G.scores[seat] += G.gained;
  events.push({ type: 'end', winner: seat });
  addLog(G, `${G.names[seat]}が上がり！`);
}

const moves = { play, color: chooseColor, draw, pass, uno: sayUno };

export const rules = {
  // names … 席の順の名前。previous … 前のゲームの状態（人数が同じなら得点を引き継ぐ）
  setup({ names }, previous = null) {
    const n = names.length;
    const deck = shuffle(newDeck());
    const hands = Array.from({ length: n }, () => deck.splice(0, 7));
    const first = deck.splice(deck.findIndex(card => isNumber(card.v)), 1)[0];   // 最初の場札は数字カード
    const G = {
      n, names: [...names], hands, deck, discard: [first],
      color: first.c,
      dir: 1,
      turn: Math.floor(Math.random() * n),
      phase: 'play',        // 'play' | 'color'（ワイルドの色を選んでいる） | 'over'
      drawn: null,          // この手番で引いたカード（出すかパスするか選べる）
      uno: Array(n).fill(false),
      scores: previous && previous.n === n ? [...previous.scores] : Array(n).fill(0),
      pending: 0,           // ドロー2で重ねられた引く枚数
      logs: [],
      winner: null,
      gained: 0
    };
    addLog(G, `${G.names[G.turn]}から始めます`);
    return G;
  },

  // ワイルドは色を付けずに並べる（色は、出すときに付けても、出した後で選んでもよい）
  legalActions(G, seat) {
    if (G.turn !== seat || G.phase === 'over') return [];
    if (G.phase === 'color') return COLORS.map(color => ({ type: 'color', color }));
    const hand = G.hands[seat];
    const actions = (G.drawn ? [G.drawn] : hand).filter(card => playable(G, card)).map(card => ({ type: 'play', id: card.id }));
    actions.push({ type: G.drawn ? 'pass' : 'draw' });
    if (hand.length === 2 && !G.uno[seat]) actions.push({ type: 'uno' });
    return actions;
  },

  apply(state, seat, action) {
    if (state.turn !== seat) return { error: 'あなたの番ではありません' };
    if (!action || !Object.hasOwn(moves, action.type)) return { error: 'その操作はできません' };
    const G = structuredClone(state), events = [];
    const error = moves[action.type](G, seat, action, events);
    return error ? { error } : { state: G, events };
  },

  result: G => G.phase === 'over' ? { winner: G.winner, gained: G.gained } : null,

  // ほかの人の手札は枚数だけ、山札も枚数だけにする。終わったら手札を公開する
  viewFor(G, seat) {
    return {
      ...G,
      deck: G.deck.length,
      discard: G.discard.slice(-1),
      hands: G.hands.map((hand, i) => i === seat || G.phase === 'over' ? hand : hand.length),
      drawn: G.turn === seat ? G.drawn : (G.drawn ? true : null),
      me: seat
    };
  }
};
