// ルドーの盤の形。縦横15マスの盤で、どこに何があるかを [行, 列] で表す。
// 画面の描き方には関係しないので、2D でも 3D でも同じものを使える。
import { START, LAST_TRACK, FINISH, trackCell } from './rules.js';

export const SIZE = 15;
// 席の順の色
export const COLORS = [
  { name: '赤', hex: '#e5484d', light: '#f7b3b5' },
  { name: '緑', hex: '#2fb36d', light: '#a6e3c2' },
  { name: '黄', hex: '#eab300', light: '#f7e08a' },
  { name: '青', hex: '#3e7bfa', light: '#b0c8fd' }
];
// さいころの目（3×3のどこに点を打つか）
export const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
// 外側の道。赤のスタート (6,1) から時計回りに52マス。[始めの行, 始めの列, 行の向き, 列の向き, マスの数]
export const TRACK = [
  [6, 1, 0, 1, 5], [5, 6, -1, 0, 6], [0, 7, 0, 1, 2], [1, 8, 1, 0, 5],
  [6, 9, 0, 1, 6], [7, 14, 1, 0, 2], [8, 13, 0, -1, 5], [9, 8, 1, 0, 6],
  [14, 7, 0, -1, 2], [13, 6, -1, 0, 5], [8, 5, 0, -1, 6], [7, 0, -1, 0, 2]
].flatMap(([r, c, dr, dc, n]) => Array.from({ length: n }, (_, i) => [r + dr * i, c + dc * i]));
// 色ごとの、中央へ向かう通路
export const HOME_COLUMN = [
  [[7,1],[7,2],[7,3],[7,4],[7,5]],
  [[1,7],[2,7],[3,7],[4,7],[5,7]],
  [[7,13],[7,12],[7,11],[7,10],[7,9]],
  [[13,7],[12,7],[11,7],[10,7],[9,7]]
];
export const BASE_ORIGIN = [[0,0],[0,9],[9,9],[9,0]];                       // 陣地の左上
const FINISH_SPOT = [[7.5,6.5],[6.5,7.5],[7.5,8.5],[8.5,7.5]];

// 陣地の中の、コマの置き場所（中心）
export function baseSpot(seat, token) {
  const [r, c] = BASE_ORIGIN[seat];
  return [r + 2 + (token >> 1) * 2, c + 2 + (token & 1) * 2];
}
// コマの中心の位置
export function tokenSpot(seat, token, at) {
  if (at === START) return baseSpot(seat, token);
  if (at === FINISH) return FINISH_SPOT[seat];
  const [r, c] = at <= LAST_TRACK ? TRACK[trackCell(seat, at)] : HOME_COLUMN[seat][at - LAST_TRACK - 1];
  return [r + 0.5, c + 0.5];
}
// 遊んでいる色の、コマ全部の置き方。同じ場所に重なったコマは、小さくして少しずらす
// [{ seat, token, spot: [行, 列], shift: [行のずれ, 列のずれ], scale }]
export function layoutTokens(state) {
  const places = new Map();
  for (const seat of state.active) state.tokens[seat].forEach((at, token) => {
    const spot = tokenSpot(seat, token, at), key = String(spot);
    if (!places.has(key)) places.set(key, []);
    places.get(key).push({ seat, token, spot });
  });
  return [...places.values()].flatMap(list => list.map((item, i) => {
    const n = list.length;
    if (n === 1) return { ...item, shift: [0, 0], scale: 1 };
    if (n === 2) return { ...item, shift: [0, i ? 0.2 : -0.2], scale: 0.78 };
    const angle = -Math.PI / 2 + i * 2 * Math.PI / n;
    return { ...item, shift: [Math.sin(angle) * 0.24, Math.cos(angle) * 0.24], scale: 0.62 };
  }));
}
