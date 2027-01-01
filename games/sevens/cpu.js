// 七並べの CPU。自分の席から見える内容（rules.viewFor の結果）だけで決める。
import { PASS_LIMIT, rankOf, suitOf, playableCards } from './rules.js';

export function chooseAction(view) {
  const me = view.me, hand = view.hands[me];
  if (view.turn !== me || view.phase !== 'play') return null;
  const options = playableCards(view.board, hand);
  if (!options.length) return { type: 'pass' };

  // そのカードの先に、自分のカードが多いほど得。ほかの人のカードが多いほど損
  const score = card => {
    const suit = suitOf(card), rank = rankOf(card), step = rank < 7 ? -1 : 1;
    let mine = 0, others = 0;
    for (let r = rank + step; r >= 1 && r <= 13; r += step) {
      if (hand.includes(suit + r)) mine++;
      else if (!view.placed.includes(suit + r)) others++;
    }
    return mine * 2 - others * 0.4 + Math.random() * 0.6;
  };
  options.sort((a, b) => score(b) - score(a));
  // 自分に得がないカードしかなければ、パスが残っているうちは出し渋ることがある
  if (view.passes[me] >= PASS_LIMIT && score(options[0]) < -1.5 && Math.random() < 0.3) return { type: 'pass' };
  return { type: 'play', card: options[0] };
}
