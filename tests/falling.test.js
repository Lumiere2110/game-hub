// テトリス・ぷよぷよのルールと CPU のテスト。分離する前のコードと、50ミリ秒ごとに同じ盤になるかを比べる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOld } from './old/load-old.js';
import { createClock, withClock } from './fake-clock.js';
import { makeRandom, pick } from './compare-old.js';
import { createFallingSession } from '../games/core/falling-session.js';

const load = async name => ({ ...(await import(`../games/${name}/rules.js`)), ...(await import(`../games/${name}/cpu.js`)) });
const GAMES = {
  tetris: { ...(await load('tetris')), cpuStepMs: 180, hold: 'holdBS',
    fields: ['board', 'current', 'next', 'hold', 'canHold', 'bag', 'score', 'lines', 'level', 'gameOver', 'pendingGarbage'] },
  puyo: { ...(await load('puyo')), cpuStepMs: 220,
    fields: ['board', 'pair', 'next', 'score', 'gameOver', 'pendingGarbage', 'chain', 'popping'] }
};
const OLD_ACTION = { left: 'moveBS(bs,-1)', right: 'moveBS(bs,1)', rotate: 'rotateBS(bs,1)', soft: 'softDropBS(bs)', hard: 'hardDropBS(bs)', hold: 'holdBS(bs)' };

// 旧版と新版を、それぞれの時計と同じ種の乱数で並べて動かす
function openPair(name, seed) {
  const game = GAMES[name], oldClock = createClock(), newClock = createClock();
  const oldRandom = makeRandom(seed), newRandom = makeRandom(seed), log = { garbage: [], end: null };
  const fx = { shake() {}, damage() {} };
  const old = loadOld(name, { ...oldClock.timers, HubKit: { onRules() {}, fx } });
  const asNew = fn => withClock(newClock, newRandom, fn);
  old.run('f => { Math.random = f; }')(oldRandom);
  old.run(`startGame('solo')`);
  const session = createFallingSession({ ...game, players: ['me'], onBoard() {},
    onGarbage: seat => log.garbage.push(seat), onEnd: loser => { log.end = loser; } });
  asNew(() => session.start());

  return {
    game, old, session, log,
    advance(ms) { oldClock.advance(ms); asNew(() => newClock.advance(ms)); },
    act(seat, action) {
      old.run(`{ const bs = ${seat ? 'bsB' : 'bsA'}; ${OLD_ACTION[action]}; }`);
      asNew(() => session.act(seat, action));
    },
    garbage(amount) {
      old.run(`bsA.pendingGarbage += ${amount}`);
      session.getBoards()[0] = game.rules.addGarbage(session.getBoards()[0], amount);
    },
    compare(where, seats) {
      for (const seat of seats) {
        const mine = session.getBoards()[seat], theirs = JSON.parse(old.run(`JSON.stringify(${seat ? 'bsB' : 'bsA'})`));
        for (const key of game.fields) {
          const a = mine[key] ?? null, b = theirs[key] ?? (key === 'chain' ? 0 : null);
          if (key === 'popping' && a && b) { a.sort((x, y) => x - y); b.sort((x, y) => x - y); }
          assert.deepEqual(a, b, `${where} 席${seat} の ${key} が違う`);
        }
      }
    },
    oldActive: () => old.run('gameActive')
  };
}

for (const name of ['tetris', 'puyo']) {
  const actions = Object.keys(OLD_ACTION).filter(a => a !== 'hold' || name === 'tetris');

  test(`${name}：1人で操作したときの盤が、旧版と50ミリ秒ごとに同じになる（おじゃまも）`, () => {
    let overs = 0, chains = 0, scored = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const pair = openPair(name, seed), random = makeRandom(seed + 500);
      for (let n = 0; n < 2500 && pair.oldActive(); n++) {
        pair.advance(50);
        if (pair.oldActive() && random() < 0.6) {
          // でたらめな操作だけだとすぐ終わるので、半分は CPU の考えた手を使う
          const view = pair.game.rules.viewFor(pair.session.getBoards()[0]);
          const smart = seed % 2 && pair.game.rules.canAct(pair.session.getBoards()[0]);
          pair.act(0, smart ? pair.game.chooseAction(view) : pick(actions, random));
          if (random() < 0.004) pair.garbage(1 + Math.floor(random() * 9));
        }
        pair.compare(`${name} 種${seed} の${n}`, [0]);
        chains = Math.max(chains, pair.session.getBoards()[0].chain || 0);
      }
      if (!pair.oldActive()) { overs++; assert.equal(pair.log.end, 0); }
      if (pair.session.getBoards()[0].score > 0) scored++;
    }
    assert.ok(overs > 5 && scored > 5, `終わり${overs} 得点${scored}`);
    if (name === 'puyo') assert.ok(chains >= 2, '連鎖が起きていない');
  });

  test(`${name}：CPU の盤が、旧版と50ミリ秒ごとに同じになる。旧版が止まる場面では止まらない`, () => {
    let frozen = 0, pieces = 0, longest = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const fresh = openCpuOnly(name, seed);
      let same = 0, before = '';
      for (let n = 0; n < 3000 && fresh.active(); n++) {
        fresh.advance(50);
        try { fresh.compare(`${name} CPU 種${seed} の${n}`); } catch (error) {
          // 違ってよいのは、旧版の CPU が道をふさがれて動けなくなったときだけ
          if (!fresh.oldIsFrozen()) throw error;
          frozen++;
          break;
        }
        const now = fresh.key();
        same = now === before ? same + 1 : 0;
        longest = Math.max(longest, same);
        if (now !== before) pieces++;
        before = now;
      }
    }
    assert.ok(pieces > 1000);
    assert.ok(longest < 40, `CPU が ${longest * 50} ミリ秒動かなかった`);
    assert.equal(frozen > 0, name === 'puyo', `旧版が止まった対局 ${frozen}`);
  });
}

// CPU の盤だけを、旧版と新版で並べて動かす
function openCpuOnly(name, seed) {
  const game = GAMES[name], oldClock = createClock(), newClock = createClock();
  const oldRandom = makeRandom(seed), newRandom = makeRandom(seed);
  const old = loadOld(name, { ...oldClock.timers, HubKit: { onRules() {}, fx: { shake() {}, damage() {} } } });
  old.run('f => { Math.random = f; }')(() => 0.5);
  old.run(`startGame('cpu')`);
  old.run('f => { Math.random = f; }')(oldRandom);
  // 人の盤は止めておき、CPU の盤を同じ乱数で作り直す
  old.run(`bsA.isMirror = true; bsB = createBoardState(false); bsB.isAI = true; ${name === 'tetris' ? 'spawnPiece' : 'spawnPair'}(bsB); setupBattleCallbacks()`);
  const session = createFallingSession({ ...game, players: ['remote', 'cpu'], onBoard() {}, onGarbage() {}, onEnd() {} });
  const asNew = fn => withClock(newClock, newRandom, fn);
  asNew(() => session.start());
  return {
    advance(ms) { oldClock.advance(ms); asNew(() => newClock.advance(ms)); },
    active: () => old.run('gameActive'),
    oldIsFrozen() {
      const look = () => old.run('JSON.stringify([bsB.board, bsB.pair])'), before = look();
      oldClock.advance(10000);
      return look() === before && old.run('gameActive');
    },
    key: () => JSON.stringify(game.rules.viewFor(session.getBoards()[1])),
    compare(where) {
      const mine = session.getBoards()[1], theirs = JSON.parse(old.run('JSON.stringify(bsB)'));
      for (const key of game.fields) {
        const a = mine[key] ?? null, b = theirs[key] ?? (key === 'chain' ? 0 : null);
        if (key === 'popping' && a && b) { a.sort((x, y) => x - y); b.sort((x, y) => x - y); }
        assert.deepEqual(a, b, `${where} の ${key} が違う`);
      }
    }
  };
}
