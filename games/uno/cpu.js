// UNO の CPU。自分の席から見える内容（rules.viewFor の結果）だけで決める。
import { COLORS, nextSeat, playable } from './rules.js';

// 手札に一番多い色
function bestColor(hand) {
  const count = { R: 0, Y: 0, G: 0, B: 0 };
  for (const card of hand) if (card.c !== 'W') count[card.c]++;
  return COLORS.slice().sort((a, b) => count[b] - count[a])[0];
}

// 操作を1つ返す。「UNO！」と言ってから出すときは、2つを配列で返す
export function chooseAction(view) {
  const me = view.me, hand = view.hands[me];
  if (view.turn !== me || view.phase === 'over') return null;
  if (view.phase === 'color') return { type: 'color', color: bestColor(hand) };

  const options = (view.drawn ? [view.drawn] : hand).filter(card => playable(view, card));
  if (!options.length) return { type: view.drawn ? 'pass' : 'draw' };
  // たまに、ドロー2を返さずに受ける
  if (view.pending > 0 && Math.random() < 0.15 && hand.length > 3) return { type: 'draw' };

  const nextCount = view.hands[nextSeat(view, me)];
  const score = card => {
    let s = 0;
    if (card.c === 'W') s -= card.v === 'W4' ? 30 : 20;                       // ワイルドは温存
    if (card.c === view.color) s += 5;
    if (['S', 'R', 'D2'].includes(card.v)) s += nextCount <= 2 ? 12 : 2;      // 次の人が上がりそうなら止める
    if (card.v === 'W4' && nextCount <= 2) s += 40;
    if (/^\d$/.test(card.v)) s += +card.v * 0.3;
    return s + Math.random();
  };
  options.sort((a, b) => score(b) - score(a));
  const card = options[0];
  const play = { type: 'play', id: card.id };
  if (card.c === 'W') {
    const rest = hand.filter(c => c.id !== card.id);
    play.color = bestColor(rest.length ? rest : hand);
  }
  return hand.length === 2 && !view.uno[me] ? [{ type: 'uno' }, play] : play;
}
