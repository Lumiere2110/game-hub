// チェスのテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from '../games/chess/rules.js';
import { chooseAction } from '../games/chess/cpu.js';
import { openOld, compareGames, checkPromises, makeRandom, pick } from './compare-old.js';

const old = openOld('chess');
const oldMoves = "genLegalMoves(state).map(m => ({ type: 'move', from: m.from, to: m.to, promotion: m.promotion || null }))";
const title = r => r.winner ? (r.winner === 'w' ? '白' : '黒') + 'の勝ち！'
  : r.reason === 'stalemate' ? '引き分け（ステイルメイト）' : '引き分け';

// 「rnbq…」の書き方（FEN）から状態を作る
function fromFen(fen) {
  const [rows, turn, castling, ep, halfmove] = fen.split(' ');
  const board = [];
  for (const ch of rows.replaceAll('/', '')) {
    if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) board.push(null);
    else board.push({ type: ch.toLowerCase(), color: ch === ch.toLowerCase() ? 'b' : 'w' });
  }
  return { board, turn, last: null, halfmove: +halfmove,
    castling: { wk: castling.includes('K'), wq: castling.includes('Q'), bk: castling.includes('k'), bq: castling.includes('q') },
    ep: ep === '-' ? null : { r: 8 - +ep[1], c: ep.charCodeAt(0) - 97 } };
}
// depth 手先までの手順の数。広く知られた正解の数と比べる
function perft(state, depth) {
  if (depth === 0) return 1;
  let total = 0;
  for (const a of rules.legalActions(state, state.turn)) total += perft(rules.apply(state, state.turn, a).state, depth - 1);
  return total;
}

test('ランダムな60対局で、合法手・状態・終わり方が旧版と一致する', () => {
  const ends = compareGames({
    old, rules, title, games: 60, maxTurns: 400, start: "startGame('pvp', 'w')", oldState: 'state', oldMoves,
    play: (o, i) => o.run(`commitMove(genLegalMoves(state)[${i}])`)
  });
  assert.ok(ends.checkmate > 0 && Object.keys(ends).length >= 2, JSON.stringify(ends));
});

test('手順の数が、知られている正解と一致する', () => {
  assert.equal(perft(rules.setup(), 3), 8902);
  // キャスリング・アンパッサン・昇格・ピンが多い、確認用の有名な局面
  assert.equal(perft(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0'), 2), 2039);
  assert.equal(perft(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0'), 3), 2812);
  assert.equal(perft(fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0'), 2), 264);
});

test('CPU が旧版と同じ手を選ぶ', () => {
  const random = makeRandom(7);
  let state = rules.setup(), checked = 0;
  while (checked < 14) {
    if (rules.result(state)) state = rules.setup();
    const { last, ...rest } = state;
    const action = chooseAction(rules.viewFor(state, state.turn));
    const was = old.json(`[findBestMove(${JSON.stringify(rest)}, AI_DEPTH)].map(m => ({ type: 'move', from: m.from, to: m.to, promotion: m.promotion || null }))[0]`);
    assert.deepEqual(action, was);
    checked++;
    state = rules.apply(state, state.turn, action).state;
    if (!rules.result(state)) state = rules.apply(state, state.turn, pick(rules.legalActions(state, state.turn), random)).state;
  }
});

test('終わり方と、特別な手の出来事', () => {
  const ending = fen => rules.result(fromFen(fen));
  assert.deepEqual(ending('7k/6Q1/6K1/8/8/8/8/8 b - - 0'), { winner: 'w', reason: 'checkmate' });
  assert.deepEqual(ending('7k/5Q2/6K1/8/8/8/8/8 b - - 0'), { winner: null, reason: 'stalemate' });
  assert.deepEqual(ending('7k/8/6K1/8/8/8/8/R7 b - - 100'), { winner: null, reason: 'fifty' });
  assert.deepEqual(ending('7k/8/6K1/8/8/8/8/B7 b - - 0'), { winner: null, reason: 'material' });
  assert.equal(chooseAction(rules.viewFor(fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0'), 'b')), null);

  const first = (fen, from, to, promotion = null) => {
    const s = fromFen(fen);
    return rules.apply(s, s.turn, { type: 'move', from: { r: from[0], c: from[1] }, to: { r: to[0], c: to[1] }, promotion });
  };
  assert.equal(first('4k3/8/8/8/8/8/8/4K2R w K - 0', [7, 4], [7, 6]).events[0].castle, 'K');
  const ep = first('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0', [3, 4], [2, 3]);
  assert.ok(ep.events[0].enPassant && ep.events[0].captured && ep.state.board[3 * 8 + 3] === null);
  assert.equal(first('4k3/P7/8/8/8/8/8/4K3 w - - 0', [1, 0], [0, 0], 'n').state.board[0].type, 'n');
  assert.ok(first('4k3/P7/8/8/8/8/8/4K3 w - - 0', [1, 0], [0, 0]).error, '昇格する駒を選ばずに進めた');
});

test('手番と操作の確認', () => checkPromises({ rules, chooseAction, seats: ['w', 'b'] }));
