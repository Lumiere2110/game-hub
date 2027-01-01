// 全員一致ゲーム・ito・あいうえバトルのルールのテスト。分離する前のコードと同じ動きかを比べる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRandom, openOld, pick } from './compare-old.js';
import { plain, withRandom } from './compare-old-cards.js';

const names = ['zeninicchi', 'ito', 'aiue'];
const games = Object.fromEntries(await Promise.all(names.map(async name => [name, (await import(`../games/${name}/rules.js`)).rules])));
const { normalizeWord } = await import('../games/aiue/kana.js');

const people = n => Array.from({ length: n }, (_, i) => '人' + i);
const WORDS = ['けしごむ', 'えんぴつ', 'らーめん', 'きっぷ', 'ぶどう', 'ああ', 'カタカナ', 'んん', 'いぬ', 'あ', 'abc', 'ーあ', 'ながすぎることば'];
// 旧版の状態には名前と抜けた人がない（どちらも席の一覧が持っていた）
const strip = ({ names: _, gone, ...state }) => state;

// ゲームごとの違い：始め方・でたらめな操作・旧版でだけ違う形
const CASES = {
  zeninicchi: {
    start: 'totalRounds = 5; newMatch()', options: { rounds: 5 },
    action: (G, r) => r() < .75
      ? { type: 'answer', seat: Math.floor(r() * (G.names.length + 1)), text: pick(['りんご', 'リンゴ', ' りんご！', 'いちご', '', 'トマト', 'ｲﾁｺﾞ'], r) }
      : pick([{ type: 'next' }, { type: 'next' }, { type: 'next', custom: '自分のお題' }, { type: 'force' }, { type: 'zzz' }], r)
  },
  ito: {
    start: 'goalLevel = 3; newMatch()', options: { goal: 3 },
    // ときどき、正しい順（一番小さい人）で出す
    action(G, r) {
      if (G.phase === 'clear') return { type: 'next' };
      const smallest = G.hands.map((h, i) => [h[0] ?? 999, i]).sort((a, b) => a[0] - b[0])[0][1];
      return pick([{ type: 'play', seat: smallest }, { type: 'play', seat: smallest }, { type: 'play', seat: smallest }, { type: 'play', seat: smallest },
        { type: 'play', seat: Math.floor(r() * (G.names.length + 1)) }, { type: 'reroll' }, { type: 'next' },
        { type: 'expr', seat: Math.floor(r() * G.names.length), idx: Math.floor(r() * 4) - 1, text: ' ことば ' }], r);
    }
  },
  aiue: {
    start: "themeChoice = ''; newGame()", options: { theme: '' },
    action: (G, r) => G.phase === 'write' || r() < .03
      ? { type: 'word', seat: Math.floor(r() * (G.n + 1)), text: pick(WORDS, r) }
      : { type: 'attack', ch: pick([...'あいうえおかきけこしたつてとなぬひふむめらん', 'ア', 'x'], r) }
  }
};

for (const name of names) {
  const rules = games[name], { start, options, action } = CASES[name];
  test(`${name}：でたらめに操作しても、旧版と毎手同じ状態・同じ見え方になる（途中の退出も）`, () => {
    const old = openOld(name), seen = new Set();
    for (let seed = 1; seed <= 240; seed++) {
      const local = seed % 2 === 0, n = 2 + seed % (name === 'aiue' ? 4 : 6), r = makeRandom(seed * 7), oldRandom = makeRandom(seed), newRandom = makeRandom(seed);
      const where = k => `seed ${seed} の${k}手目`;
      old.run('(f => { Math.random = f; })')(oldRandom);
      old.run(`mode = '${local ? 'local' : 'online'}'; isHost = ${!local}; myId = '${local ? 'local' : 'p0'}'; players = ${JSON.stringify(people(n).map((p, i) => ({ id: 'p' + i, name: p })))}; guests.clear(); G = null; V = null; ${start}`);
      let state = withRandom(newRandom, () => rules.setup({ names: people(n), ...options })), left = null;
      for (let k = 0; k < 260; k++) {
        assert.deepEqual(strip(plain(state)), plain(old.json('G')), `${where(k)}：状態が違う`);
        for (let seat = -1; seat < n; seat++) {
          const { deck, themes, ...view } = old.json(`viewFor(${seat})`);
          assert.deepEqual(plain(rules.viewFor(state, seat)), view, `${where(k)}：席${seat}の見え方が違う`);
        }
        seen.add(state.phase);
        if (rules.result(state)) break;
        if (!local && left === null && k > 3 && r() < .03 && state.phase !== 'write') {      // だれかが抜ける
          left = 1 + Math.floor(r() * (n - 1));
          seen.add('leave');
          old.run(`guests.set('p${left}', { send() {} }); onGuestLeft('p${left}')`);
          const before = structuredClone(state), renamed = { ...state, names: state.names.map((p, i) => i === left ? p + '(退出)' : p) };
          const next = rules.leave(renamed, left);
          assert.deepEqual(state, before, '渡した状態が変わった');
          assert.deepEqual(rules.leave(next, left), next, `${where(k)}：2回抜けると変わる`);
          state = next;
          continue;
        }
        const a = action(state, r), seat = local ? -1 : Math.floor(r() * n);
        if (seat === left) continue;
        const before = structuredClone(state);
        const done = withRandom(newRandom, () => rules.apply(state, seat, a));
        assert.equal(!done.error, old.run(`applyAction__raw(${seat}, ${JSON.stringify(a)})`), `${where(k)}：${seat} ${JSON.stringify(a)} ${done.error}`);
        assert.deepEqual(state, before, '渡した状態が変わった');
        // 操作できると伝えた種類と、実際にできる操作が合っている
        const kinds = rules.legalActions(state, seat).filter(x => x.type === a.type && (x.seat === undefined || x.seat === a.seat));
        if (!done.error) { assert.ok(kinds.length, `${where(k)}：できないはずの ${a.type} ができた`); seen.add(a.type); state = done.state; }
      }
    }
    const expected = { zeninicchi: ['over', 'force', 'next', 'leave'], ito: ['win', 'fail', 'clear', 'reroll', 'expr', 'leave'], aiue: ['write', 'over', 'attack', 'leave'] }[name];
    for (const key of expected) assert.ok(seen.has(key), key + ' が一度も起きていない');
  });

  test(`${name}：おかしな操作は断り、始まったばかりでは終わっていない`, () => {
    const state = rules.setup({ names: people(3) }), before = structuredClone(state);
    for (const seat of [-1, 0, 2]) for (const bad of [null, undefined, 'x', {}, { type: 'zzz' }, { type: 'answer' }, { type: 'answer', seat: 'length', text: 'a' },
      { type: 'word', seat: 99, text: 'いぬ' }, { type: 'word', text: 'x', seat: 0 }, { type: 'attack', ch: '' }, { type: 'attack', ch: 'あ' }, { type: 'attack', ch: 'あい' },
      { type: 'play', seat: -5 }, { type: 'expr', seat: 0, idx: 0.5, text: 'a' }, { type: 'expr', idx: 'length', text: 'a' }, { type: 'next' }, { type: 'force' }]) {
      if (bad?.seat !== undefined && seat >= 0) continue;            // 席が決まっている端末では、操作の中の seat は使わない
      assert.ok(rules.apply(state, seat, bad).error, `${seat} ${JSON.stringify(bad)}`);
    }
    assert.deepEqual(state, before);
    assert.equal(rules.result(state), null);
  });
}

test('先に進めるのはホストだけ', () => {
  let zen = games.zeninicchi.setup({ names: people(2) });
  for (const seat of [0, 1]) zen = games.zeninicchi.apply(zen, seat, { type: 'answer', text: 'あ' }).state;
  assert.ok(games.zeninicchi.apply(zen, 1, { type: 'next' }).error);
  assert.ok(games.zeninicchi.apply(zen, 0, { type: 'next' }).state);
  const ito = games.ito.setup({ names: people(2) });
  assert.ok(games.ito.apply(ito, 1, { type: 'reroll' }).error);
  assert.ok(games.ito.apply(ito, 0, { type: 'reroll' }).state);
});

test('見せてはいけないものが、届く内容に入っていない', () => {
  const secret = '[["ひみつ"]]';
  const ito = games.ito.setup({ names: people(3) });
  const view = games.ito.viewFor(ito, 1);
  assert.deepEqual(view.hands.map(h => typeof h), ['number', 'object', 'number']);
  assert.ok(!('themes' in view));
  let zen = games.zeninicchi.setup({ names: people(3) });
  zen = games.zeninicchi.apply(zen, 0, { type: 'answer', text: secret }).state;
  assert.ok(!JSON.stringify(games.zeninicchi.viewFor(zen, 1)).includes('ひみつ'));
  assert.ok(!('deck' in games.zeninicchi.viewFor(zen, 1)));
  let aiue = games.aiue.setup({ names: people(3) });
  aiue = games.aiue.apply(aiue, 0, { type: 'word', text: 'けしごむ' }).state;
  for (const seat of [-1, 1]) assert.ok(games.aiue.viewFor(aiue, seat).boards[0].every(slot => slot.c === null && slot.mine === null));
});

test('あいうえバトル：言葉のそろえ方が旧版と同じ', () => {
  const old = openOld('aiue');
  for (const word of [...WORDS, 'ヴァイオリン', 'ぱーてぃー', 'ｶﾅ', 'コーヒー～', 'んー', ' い ぬ ', null, 'ゐゑ', '漢字'])
    assert.deepEqual(normalizeWord(word), old.json(`normalizeWord(${JSON.stringify(word)})`), String(word));
});

test('あいうえバトル：書いている間に抜けても、残った人で始まる（旧版は止まることがあった）', () => {
  for (let seed = 1; seed <= 40; seed++) withRandom(makeRandom(seed), () => {
    const { apply, leave, setup } = games.aiue;
    let state = leave(setup({ names: people(3) }), 1);
    for (const seat of [0, 2]) state = apply(state, seat, { type: 'word', text: 'いぬ' }).state;
    assert.equal(state.phase, 'play');
    assert.ok(state.alive[state.turn], '抜けた人の番で止まった');
    let two = leave(setup({ names: people(2) }), 1);
    two = apply(two, 0, { type: 'word', text: 'いぬ' }).state;
    assert.deepEqual([two.phase, two.winners], ['over', [0]]);
  });
});
