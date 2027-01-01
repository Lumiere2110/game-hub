// スピードの CPU。自分の場札と台札だけを見て、出せるカードから1つを選ぶ。なければ null
import { playablePiles } from './rules.js';

// 強さは考える速さの違い（1枚出すまでの目安、ミリ秒）
export const LEVELS = {
  easy: { label: 'やさしい', ms: 2600 },
  normal: { label: 'ふつう', ms: 1700 },
  hard: { label: 'つよい', ms: 1100 }
};
// 毎回同じ間隔にならないよう、目安の 0.7〜1.3 倍にする
export const thinkTime = level => LEVELS[level].ms * (0.7 + Math.random() * 0.6);

export function chooseAction(view) {
  const moves = view.field.flatMap((_, slot) => playablePiles(view, slot).map(pile => ({ type: 'play', slot, pile })));
  return moves.length ? moves[Math.floor(Math.random() * moves.length)] : null;
}
