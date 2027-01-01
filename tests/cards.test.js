// UNO・七並べ・大富豪のルールと CPU のテスト。分離する前のコードと同じ動きかを比べる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRandom, openOld, pick } from './compare-old.js';
import { playCpuGame, plain, withRandom } from './compare-old-cards.js';

const load = async name => ({ ...(await import(`../games/${name}/rules.js`)), ...(await import(`../games/${name}/cpu.js`)) });
const uno = await load('uno'), sevens = await load('sevens'), daifugo = await load('daifugo');
const cards = await import('../games/daifugo/cards.js');

const seatList = n => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: 'cpu' + i, name: 'CPU' + i, cpu: true })));
const people = n => ({ names: Array.from({ length: n }, (_, i) => 'CPU' + i), cpu: Array(n).fill(true) });
// 名前は新版だけが状態に持つ。cut は旧版では null のこともある（意味は false と同じ）
const strip = ({ names, ...state }) => state.pending && state.pending.steps
  ? { ...state, pending: { ...state.pending, cut: !!state.pending.cut } } : state;
const RULE_KEYS = ['kaidan', 'seqRev', 'numLock', 'parity', 'suitLock', 'jokerFinish', 'threeFinish', 'seven', 'nineRev', 'ten', 'jback', 'spade3'];

test('UNO：全員CPUのゲームが、旧版と毎手同じになる（得点の引き継ぎも）', () => {
  const old = openOld('uno'), seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const n = 2 + seed % 5;
    let previous = null;
    old.run(`G = null; seats = ${seatList(n)}; mode = 'cpu'`);
    for (let game = 0; game < 2; game++) {
      const before = previous;
      previous = playCpuGame({ old, oldStart: 'startGame()', ...uno, seed: seed * 10 + game, strip,
        setup: () => uno.rules.setup(people(n), before), onStep: (a, s, done) => done.events.forEach(e => seen.add(e.type + (e.card ? e.card.v : ''))) });
    }
    assert.ok(Math.max(...previous.scores) > 0);
  }
  for (const key of ['playS', 'playR', 'playD2', 'playW', 'playW4', 'play5', 'draw', 'uno', 'end']) assert.ok(seen.has(key), key + ' が一度も起きていない');
});

test('七並べ：全員CPUのゲームが、旧版と毎手同じになる', () => {
  const old = openOld('sevens'), seen = new Set();
  for (let seed = 1; seed <= 150; seed++) {
    const n = 2 + seed % 5;
    old.run(`seats = ${seatList(n)}; mode = 'cpu'`);
    const end = playCpuGame({ old, oldStart: 'startGame()', ...sevens, seed, strip,
      setup: () => sevens.rules.setup(people(n)), onStep: (a, s, done) => done.events.forEach(e => seen.add(e.type)) });
    assert.deepEqual(sevens.rules.result(end).ranking, old.json('ranking()'));
  }
  assert.deepEqual([...seen].sort(), ['end', 'out', 'pass', 'play']);
});

test('大富豪：全員CPUの3ラウンドが、旧版と毎手同じになる（ローカルルールの組み合わせも）', () => {
  const old = openOld('daifugo'), seen = new Set();
  for (let seed = 1; seed <= 90; seed++) {
    const n = 2 + seed % 5, random = makeRandom(seed);
    const localRules = Object.fromEntries(RULE_KEYS.filter(() => seed % 3 && random() < (seed % 3 === 1 ? 0.9 : 0.4)).map(key => [key, true]));
    old.run(`rules = ${JSON.stringify(localRules)}; seats = ${seatList(n)}; mode = 'cpu'`);
    let previous = null;
    for (let round = 0; round < 3; round++) {
      const before = previous;
      previous = playCpuGame({ old, oldStart: `startRound(${!round})`, ...daifugo, seed: seed * 10 + round, strip,
        setup: () => daifugo.rules.setup({ ...people(n), localRules }, before),
        onStep: (a, s, done) => { seen.add(a.type); done.state.log.forEach(line => RULE_WORDS.forEach(word => line.includes(word) && seen.add(word))); } });
    }
  }
  for (const key of ['play', 'pass', 'seven', 'ten', ...RULE_WORDS]) assert.ok(seen.has(key), key + ' が一度も起きていない');
});
const RULE_WORDS = ['革命！', '革命返し！', 'Jバック！', '8切り！', 'スペ3返し！', '数字縛り', '奇数縛り', '偶数縛り', 'マーク縛り', '場が流れました', '反則', '7渡し', '10捨て'];

// 人が選ぶような手（CPU が選ばない手も含む）を、旧版と新版の両方で試す
function compareRandomHumans({ old, game, name, start, setup, candidates, seeds, maxTurns }) {
  let accepted = 0, rejected = 0, ended = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const a = makeRandom(seed), b = makeRandom(seed), choice = makeRandom(seed + 5000);
    old.run('(f => { Math.random = f; })')(a);
    old.run(start(seed));
    let state = withRandom(b, () => setup(seed));
    for (let k = 0; k < maxTurns; k++) {
      const seat = choice() < 0.9 ? state.turn : Math.floor(choice() * state.n);
      const action = candidates(state, seat, choice);
      const done = withRandom(b, () => game.rules.apply(state, seat, action));
      const ok = old.run(`!!applyAction(${seat}, ${JSON.stringify(action)})`);
      assert.equal(!done.error, ok, `${name} seed ${seed} ${k}回目 席${seat} ${JSON.stringify(action)}：${done.error}`);
      if (ok) { accepted++; state = done.state; } else rejected++;
      assert.deepEqual(strip(plain(state)), strip(old.json('G')), `${name} seed ${seed} ${k}回目 ${JSON.stringify(action)}`);
      if (game.rules.result(state)) { ended++; break; }
    }
  }
  assert.ok(accepted > 500 && rejected > 100 && ended > 5, JSON.stringify({ accepted, rejected, ended }));
}
const sample = (list, count, random) => { const rest = [...list]; return Array.from({ length: Math.min(count, rest.length) }, () => rest.splice(Math.floor(random() * rest.length), 1)[0]); };

test('UNO：人が選ぶ手も、出せる・出せないと結果が旧版と同じ', () => {
  compareRandomHumans({
    old: openOld('uno'), game: uno, name: 'UNO', seeds: 40, maxTurns: 1000,
    start: seed => `G = null; seats = ${seatList(2 + seed % 5)}; mode = 'cpu'; startGame()`,
    setup: seed => uno.rules.setup(people(2 + seed % 5)),
    candidates(state, seat, random) {
      const legal = uno.rules.legalActions(state, seat);
      // UNO と2回言うのだけは、旧版は受け付けるが意味がないので試さない
      if (legal.length && random() < 0.8) return pick(legal, random);
      const card = pick(state.hands[seat], random);
      return pick([{ type: 'play', id: card && card.id, color: pick(uno.COLORS, random) }, { type: 'pass' }, { type: 'draw' }, { type: 'color', color: 'X' }, { type: 'color', color: 'R' }, { type: 'zzz' }], random);
    }
  });
});
test('七並べ：人が選ぶ手も、出せる・出せないと結果が旧版と同じ', () => {
  compareRandomHumans({
    old: openOld('sevens'), game: sevens, name: '七並べ', seeds: 60, maxTurns: 400,
    start: seed => `seats = ${seatList(2 + seed % 5)}; mode = 'cpu'; startGame()`,
    setup: seed => sevens.rules.setup(people(2 + seed % 5)),
    candidates: (state, seat, random) => random() < 0.25 ? { type: 'pass' } : { type: 'play', card: pick(state.hands[random() < 0.9 ? seat : 0], random) || 'S1' }
  });
});
test('大富豪：人が選ぶ手も、出せる・出せないと結果が旧版と同じ', () => {
  compareRandomHumans({
    old: openOld('daifugo'), game: daifugo, name: '大富豪', seeds: 60, maxTurns: 1500,
    start: seed => `rules = ${JSON.stringify(Object.fromEntries(RULE_KEYS.map((key, i) => [key, !!(seed >> (i % 6) & 1)])))}; seats = ${seatList(2 + seed % 5)}; mode = 'cpu'; startRound(true)`,
    setup: seed => daifugo.rules.setup({ ...people(2 + seed % 5), localRules: Object.fromEntries(RULE_KEYS.map((key, i) => [key, !!(seed >> (i % 6) & 1)])) }),
    candidates(state, seat, random) {
      const hand = state.hands[seat], step = state.pending && state.pending.steps[0];
      if (step && random() < 0.8) return { type: step.type, cards: sample(hand, Math.floor(random() * (step.k + 2)), random), to: Math.floor(random() * (state.n + 1)) };
      const size = state.field && random() < 0.9 ? state.field.play.n : 1 + Math.floor(random() * 4);
      const first = pick(hand, random);
      const same = first ? hand.filter(c => cards.rankOf(c) === cards.rankOf(first) || c === 'JK') : [];
      if (random() < 0.25) return { type: 'pass' };
      return { type: 'play', cards: same.length >= size ? same.slice(0, size) : sample(hand, size, random) };
    }
  });
});

test('大富豪：カード交換は、渡す人だけが決まった枚数を渡せる。切断したら代わりに渡す', () => {
  const { rules } = daifugo;
  for (let seed = 1; seed <= 20; seed++) withRandom(makeRandom(seed), () => {
    const names = ['A', 'B', 'C', 'D'];
    const first = { ...rules.setup({ names }), titles: ['hinmin', 'daifugo', 'daihinmin', 'fugo'], phase: 'roundEnd' };
    const state = rules.setup({ names, cpu: [true, false, true, false] }, first);
    assert.equal(state.phase, 'exchange');
    assert.deepEqual(state.gives.map(g => [g.from, g.to, g.k]), [[1, 2, 2], [3, 0, 1]]);
    assert.deepEqual(rules.legalActions(state, 0), []);
    assert.deepEqual(rules.legalActions(state, 1), [{ type: 'give' }]);
    // 受け取ったカードは当事者にしか見えない
    assert.deepEqual(rules.viewFor(state, 0).gives[0].got, []);
    assert.equal(rules.viewFor(state, 2).gives[0].got.length, 2);
    assert.ok(rules.apply(state, 1, { type: 'give', cards: state.hands[1].slice(0, 1) }).error);
    assert.ok(rules.apply(state, 1, { type: 'give', cards: [state.hands[1][0], state.hands[1][0]] }).error);
    assert.ok(rules.apply(state, 0, { type: 'give', cards: state.hands[0].slice(0, 2) }).error);
    const done = rules.apply(state, 1, { type: 'give', cards: state.hands[1].slice(-2) });
    assert.ok(!JSON.stringify(done.events).includes(state.hands[1].at(-1)), '渡したカードが出来事に入っている');
    assert.equal(done.state.phase, 'exchange');
    const end = rules.takeOver(done.state, 3);
    assert.equal(end.phase, 'play');
    assert.equal(end.hands.flat().length, 53);
  });
});

test('相手の手札や山札は、席から見た内容にも出来事にも入っていない。CPU はその内容だけで決める', () => {
  for (const [name, { rules, chooseAction }] of Object.entries({ uno, sevens, daifugo })) {
    withRandom(makeRandom(9), () => {
      let state = rules.setup({ ...people(4), localRules: { seven: true, ten: true } });
      for (let k = 0; k < 60 && !rules.result(state); k++) {
        for (let seat = 0; seat < 4; seat++) {
          const view = JSON.parse(JSON.stringify(rules.viewFor(state, seat)));
          view.hands.forEach((hand, i) => assert.equal(Array.isArray(hand), i === seat, name));
          assert.ok(!Array.isArray(view.deck), name);
          if (name === 'uno') {
            assert.equal(view.discard.length, 1);
            if (state.drawn && seat !== state.turn) assert.equal(view.drawn, true);
          }
        }
        const view = JSON.parse(JSON.stringify(rules.viewFor(state, state.turn)));     // 通信で届くのと同じ形
        for (const action of [].concat(chooseAction(view))) {
          const done = rules.apply(state, state.turn, action);
          assert.ok(!done.error, `${name} ${done.error}`);
          const secrets = name === 'uno' ? [] : done.state.hands.flat();
          for (const event of done.events) for (const card of event.cards || []) assert.ok(!secrets.includes(card), name);
          if (name === 'uno') for (const event of done.events) if (event.type === 'draw') assert.deepEqual(Object.keys(event).sort(), ['count', 'seat', 'type']);
          state = done.state;
        }
      }
    });
  }
});

test('おかしな操作は、何も変えずに断る', () => {
  const bad = [null, undefined, 'x', {}, { type: 'play' }, { type: 'play', cards: 'S3' }, { type: 'play', cards: [null] }, { type: 'play', cards: [] },
    { type: 'play', id: -1 }, { type: 'constructor' }, { type: '__proto__' }, { type: 'give', cards: [] }, { type: 'seven' }, { type: 'ten' }, { type: 'color' }];
  for (const [name, { rules }] of Object.entries({ uno, sevens, daifugo })) withRandom(makeRandom(3), () => {
    const state = rules.setup(people(3)), before = structuredClone(state);
    for (const action of bad) for (let seat = 0; seat < 3; seat++) assert.ok(rules.apply(state, seat, action).error, `${name} ${JSON.stringify(action)}`);
    assert.deepEqual(state, before);
  });
});
