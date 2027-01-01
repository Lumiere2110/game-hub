// あいうえバトルのルール。画面のことは何も知らない。
//
// 席 … 0 から。0 はホスト。-1 は「1台で遊ぶ」の端末で、だれの分でも操作できる
// 操作（action） … { type: 'word', text, seat } 言葉を決める（seat は 1台のときだけ使う） / { type: 'attack', ch } 1文字で攻撃
import { SLOTS, KANA, normalizeWord } from './kana.js';

export const MAX_CHAIN = 3;             // 1ターンに攻撃できるのは最大3回（当たるたびに続けて攻撃）
const LOG_SIZE = 60;
const THEMES = ['文房具', 'コンビニにあるもの', '動物', 'くだもの・やさい', '料理・食べもの', 'お菓子', '乗りもの', 'スポーツ', '家の中にあるもの', '学校にあるもの', '職業', '国・都市', '色・形', '生きもの（海）', '体の部分', '天気・自然', 'おもちゃ・遊び', '楽器', '台所にあるもの', '飲みもの', '虫', '花・植物', 'キャラクター', 'お店', '季節の行事'];
const LEFT_WORD = 'んん';               // 書く前に抜けた人の、仮の言葉

const aliveSeats = G => G.alive.flatMap((alive, seat) => alive ? [seat] : []);
const fullyOpen = (G, seat) => [...G.words[seat]].every((_, k) => G.open[seat][k]);

// ---------- 状態を変える関数（G は apply などが作った写し） ----------
function addLog(G, text, cls = '') {
  G.log.push({ id: ++G.seq, text, cls });
  if (G.log.length > LOG_SIZE) G.log.shift();
}
function nextTurn(G) {
  G.chain = 0;
  for (let k = 1; k <= G.n; k++) {
    const seat = (G.turn + k) % G.n;
    if (G.alive[seat]) { G.turn = seat; return; }
  }
}
function finish(G, winners) { G.phase = 'over'; G.winners = winners; }
// 全員の言葉がそろったら攻撃を始める（書いている間に抜けた人は、もう脱落している）
function startPlay(G) {
  G.phase = 'play';
  if (!G.alive[G.turn]) nextTurn(G);
  addLog(G, `お題は「${G.theme}」。${G.names[G.turn]}さんから攻撃スタート！`);
  if (aliveSeats(G).length <= 1) finish(G, aliveSeats(G));
}
function attack(G, seat, ch) {
  const hitNames = [];
  G.words.forEach((word, i) => {
    const places = [...word].flatMap((c, k) => c === ch ? [k] : []);
    places.forEach(k => { G.open[i][k] = true; });
    if (places.length) hitNames.push(G.names[i] + (places.length > 1 ? `×${places.length}` : ''));
  });
  const hit = hitNames.length > 0;
  G.called[ch] = hit;
  addLog(G, `${G.names[seat]}：「${ch}」→ ${hit ? `命中！（${hitNames.join('、')}）` : 'はずれ'}`, hit ? 'hit' : '');

  const justOut = aliveSeats(G).filter(i => fullyOpen(G, i));
  for (const i of justOut) { G.alive[i] = false; G.outOrder.push(i); }
  for (const i of justOut) addLog(G, `${G.names[i]}さん脱落！ 言葉は「${G.words[i]}」`, 'out');
  const left = aliveSeats(G);
  if (left.length <= 1) { finish(G, left.length ? left : justOut); return; }      // 最後の人たちが同時に倒れたら引き分け
  G.chain++;
  if (!hit || !G.alive[seat] || G.chain >= MAX_CHAIN) nextTurn(G);                // 当たったら続けて攻撃
}

export const rules = {
  // theme … お題。空ならランダム
  setup({ names, theme = '' }) {
    const n = names.length;
    return {
      names, n,
      theme: theme.trim() || THEMES[Math.floor(Math.random() * THEMES.length)],
      phase: 'write',                   // write → play → over
      words: Array(n).fill(null),
      open: Array.from({ length: n }, () => Array(SLOTS).fill(false)),
      alive: Array(n).fill(true),
      outOrder: [],                     // 脱落した順の席
      called: {},                       // 使ったかな → 当たったか
      turn: Math.floor(Math.random() * n),
      chain: 0,                         // このターンに続けて当てた回数
      log: [], seq: 0,
      winners: null
    };
  },

  legalActions(G, seat) {
    if (G.phase === 'write') {
      if (seat >= 0) return G.words[seat] ? [] : [{ type: 'word' }];
      return G.words.flatMap((word, i) => word ? [] : [{ type: 'word', seat: i }]);
    }
    return G.phase === 'play' && (seat < 0 || seat === G.turn) ? [{ type: 'attack' }] : [];
  },

  apply(state, seat, action) {
    const G = structuredClone(state), type = action?.type;
    if (type === 'word') {
      const who = seat < 0 ? action.seat : seat, { word } = normalizeWord(action.text);
      if (G.phase !== 'write' || G.words[who] !== null || !word) return { error: 'その言葉は使えない' };
      G.words[who] = word;
      if (G.words.every(Boolean)) startPlay(G);
    } else if (type === 'attack') {
      const who = seat < 0 ? G.turn : seat;
      if (G.phase !== 'play' || who !== G.turn || !KANA.includes(action.ch) || action.ch in G.called) return { error: '攻撃できない' };
      attack(G, who, action.ch);
    } else return { error: '知らない操作' };
    return { state: G, events: [{ type }] };
  },

  // 途中で抜けた席：脱落あつかいにする
  leave(state, seat) {
    const G = structuredClone(state);
    if (G.phase === 'over' || !G.alive[seat]) return G;
    G.alive[seat] = false;
    G.outOrder.push(seat);
    if (G.phase === 'write') {
      G.words[seat] ||= LEFT_WORD;
      if (G.words.every(Boolean)) startPlay(G);
      return G;
    }
    addLog(G, `${G.names[seat]}さんが退出しました`, 'out');
    if (aliveSeats(G).length <= 1) finish(G, aliveSeats(G));
    else if (G.turn === seat) nextTurn(G);
    return G;
  },

  result: G => G.phase === 'over' ? { winners: G.winners } : null,

  // 言葉は、公開されたマスと自分のマスだけ見せる。長さも分からないように、余ったマスも同じに見せる
  //   マス … { c: 見えている字（余りは ×）, o: 攻撃で開いた, b: 余り } か { c: null, mine: 自分だけに見える字 }
  viewFor(G, seat) {
    const boards = G.words.map((word, i) => word && Array.from({ length: SLOTS }, (_, k) => {
      const ch = word[k] || null;
      if (G.phase === 'over' || !G.alive[i] || G.open[i][k]) return { c: ch || '×', o: !!ch && G.open[i][k], b: !ch };
      return { c: null, mine: seat === i ? ch || '×' : null };
    }));
    const { n, theme, phase, turn, chain, alive, outOrder, called, log, winners } = G;
    return { n, theme, phase, turn, chain, alive, outOrder, called, log, winners, boards, submitted: G.words.map(Boolean), me: seat };
  }
};
