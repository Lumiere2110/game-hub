// 全員一致ゲームのルール。画面のことは何も知らない。
//
// 席 … 0 から。0 はホスト。-1 は「1台で遊ぶ」の端末で、だれの分でも操作できる
// 操作（action） … { type: 'answer', text, seat }（seat は 1台のときだけ使う）
//                  { type: 'force' } 全員一致とみなす / { type: 'next', custom } 次のお題へ（custom は自分で決めたお題）
import { TOPICS } from './topics.js';

export const ANSWER_LENGTH = 20, TOPIC_LENGTH = 40;

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
// ひらがな・カタカナ、全角・半角、空白の違いは同じ答えとみなす
const normalize = text => String(text || '').normalize('NFKC').trim()
  .replace(/[\s・、。！!？?ー〜~]+/g, '')
  .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60)).toLowerCase();

const canLead = seat => seat <= 0;       // 先に進められるのは、ホストか1台の端末
const everyoneAnswered = G => G.answers.every((answer, seat) => answer !== null || G.gone[seat]);

// ---------- 状態を変える関数（G は apply などが作った写し） ----------
function nextRound(G, custom) {
  G.round++;
  if (!G.deck.length) G.deck = shuffle(TOPICS.slice());
  G.topic = custom ? String(custom).slice(0, TOPIC_LENGTH) : G.deck.pop();
  G.answers = G.names.map(() => null);
  G.phase = 'answer';
  G.result = null;
}
function reveal(G) {
  // 同じ答えの人をまとめて、多い順に並べる
  const same = {};
  G.answers.forEach((answer, seat) => { if (answer !== null) (same['_' + normalize(answer)] ||= []).push(seat); });
  const groups = Object.values(same).sort((a, b) => b.length - a.length);
  const answered = G.answers.filter(answer => answer !== null).length;
  G.result = { groups, all: false, gained: G.names.map(() => 0) };
  G.phase = 'reveal';
  G.history.push({ topic: G.topic, all: false, top: G.answers[groups[0][0]], count: groups[0].length });
  if (groups.length === 1 && answered >= 2) markAll(G);
}
// 全員一致にする。ポイントは全員一致したときだけ、回答した全員に1点
function markAll(G) {
  G.result.all = true;
  G.result.gained = G.answers.map(answer => answer !== null ? 1 : 0);
  G.result.gained.forEach((point, seat) => { G.points[seat] += point; });
  G.success++;
  G.history.at(-1).all = true;
}

export const rules = {
  // rounds … お題の数
  setup({ names, rounds = 5 }) {
    const G = {
      names, gone: names.map(() => false), round: 0, total: rounds, deck: shuffle(TOPICS.slice()),
      success: 0, points: names.map(() => 0), history: []
    };
    nextRound(G);
    return G;
  },

  legalActions(G, seat) {
    if (G.phase === 'answer') {
      if (seat >= 0) return G.answers[seat] === null ? [{ type: 'answer' }] : [];
      return G.answers.flatMap((answer, i) => answer === null ? [{ type: 'answer', seat: i }] : []);
    }
    if (G.phase !== 'reveal' || !canLead(seat)) return [];
    return [...(G.result.all ? [] : [{ type: 'force' }]), { type: 'next' }];
  },

  apply(state, seat, action) {
    const G = structuredClone(state), type = action?.type;
    if (type === 'answer') {
      const who = seat < 0 ? action.seat : seat;
      const text = String(action.text || '').trim().slice(0, ANSWER_LENGTH);
      if (G.phase !== 'answer' || G.answers[who] !== null || !text) return { error: '答えられない' };
      G.answers[who] = text;
      if (everyoneAnswered(G)) reveal(G);
    } else if (type === 'force') {
      if (!canLead(seat) || G.phase !== 'reveal' || G.result.all) return { error: '全員一致にできない' };
      markAll(G);
    } else if (type === 'next') {
      if (!canLead(seat) || G.phase !== 'reveal') return { error: '先に進めない' };
      if (G.round >= G.total) G.phase = 'over';
      else nextRound(G, action.custom);
    } else return { error: '知らない操作' };
    return { state: G, events: [{ type }] };
  },

  // 途中で抜けた席：その人の答えは待たない
  leave(state, seat) {
    const G = structuredClone(state);
    G.gone[seat] = true;
    if (G.phase === 'answer' && everyoneAnswered(G)) reveal(G);
    return G;
  },

  result: G => G.phase === 'over' ? { success: G.success, total: G.total } : null,

  // 山のお題と、公開前の他人の答え（書いたかどうかだけ伝える）は見せない
  viewFor({ deck, names, gone, ...G }, seat) {
    const answers = G.phase === 'answer' ? G.answers.map((answer, i) => i === seat || answer === null ? answer : '✓') : G.answers;
    return { ...G, answers, me: seat };
  }
};
