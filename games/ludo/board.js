// ルドーの盤の形。縦横15マスの盤で、どこに何があるかを [行, 列] で表す。
// 画面の描き方には関係しないので、2D でも 3D でも同じものを使える。
import { START, LAST_TRACK, FINISH, trackCell } from './rules.js';

export const SIZE = 15;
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
