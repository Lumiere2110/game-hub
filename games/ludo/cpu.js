// ルドーの CPU。盤を見て、次の操作を1つ選ぶ。
import { START, LAST_TRACK, FINISH, TRACK_LENGTH, SAFE, trackCell, isOnTrack, destination, movableTokens, opponentsAt } from './rules.js';

// そのマスを、次の1回で取りに来られる相手のコマの数
function threats(state, seat, cell) {
  let count = 0;
  for (const other of state.active) {
    if (other === seat) continue;
    for (const at of state.tokens[other]) {
      if (!isOnTrack(at)) continue;
      const distance = (cell - trackCell(other, at) + TRACK_LENGTH) % TRACK_LENGTH;
      if (distance >= 1 && distance <= 6 && at + distance <= LAST_TRACK) count++;
    }
  }
  return count;
}
// そのコマを動かす良さ。取る・ゴールする・安全になる手を高く、取られそうな手を低くする
function score(state, seat, token) {
  const from = state.tokens[seat][token], to = destination(from, state.dice);
  let points = 0;
  if (from === START) points += 60;
  if (to === FINISH) points += 90;
  else if (to > LAST_TRACK && from <= LAST_TRACK) points += 55;
  if (isOnTrack(to)) {
    const cell = trackCell(seat, to);
    if (SAFE.has(cell)) points += 25;
    else {
      const victims = opponentsAt(state, seat, cell);
      if (victims.length) points += 100 + victims.reduce((sum, [other, t]) => sum + state.tokens[other][t], 0);
      points -= threats(state, seat, cell) * 45;
    }
  }
  if (isOnTrack(from) && !SAFE.has(trackCell(seat, from))) points += threats(state, seat, trackCell(seat, from)) * 35;
  return points + Math.max(from, 0) * 0.3 + Math.random() * 4;      // 同じくらいなら気まぐれに
}

export function chooseAction(state) {
  if (state.phase === 'roll') return { type: 'roll' };
  let best = null;
  for (const token of movableTokens(state, state.turn, state.dice)) {
    const points = score(state, state.turn, token);
    if (!best || points > best.points) best = { token, points };
  }
  return { type: 'move', token: best.token };
}
