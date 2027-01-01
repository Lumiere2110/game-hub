(() => {
  // ---------- cards ----------
  // カードIDは「スート+ランク」（例: S3, H12）。ランク 11=J 12=Q 13=K 14=A 15=2、ジョーカーは JK（16）
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' };
  const JOKER = 'JK';
  const rankOf = id => id === JOKER ? 16 : +id.slice(1);
  const suitOf = id => id[0];
  const label = r => RANK_LABEL[r] || String(r);
  const TITLES = { daifugo: '大富豪', fugo: '富豪', heimin: '平民', hinmin: '貧民', daihinmin: '大貧民' };

  function newDeck() {
    const d = [JOKER];
    for (const s of SUITS) for (let r = 3; r <= 15; r++) d.push(s + r);
    return d;
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const sortHand = h => h.sort((a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

  // 出したカードの組を解析: 同じ数字の組（ジョーカーは代用可）か、同じスート3枚以上の階段
  function analyze(cards) {
    if (!cards || !cards.length) return null;
    const normal = cards.filter(c => c !== JOKER);
    const n = cards.length;
    if (normal.length === 0) return n === 1 ? { type: 'group', n: 1, rank: 16, cards } : null;
    const ranks = normal.map(rankOf);
    if (ranks.every(r => r === ranks[0])) return { type: 'group', n, rank: ranks[0], cards };
    if (n >= 3 && normal.every(c => suitOf(c) === suitOf(normal[0]))) {
      const sorted = ranks.slice().sort((a, b) => a - b);
      if (new Set(sorted).size !== sorted.length) return null;
      const min = sorted[0], max = sorted[sorted.length - 1];
      if (max - min + 1 > n) return null;
      let lo = min;
      if (lo + n - 1 > 15) lo = 15 - n + 1;
      if (lo < 3) return null;
      return { type: 'seq', n, lo, hi: lo + n - 1, cards };
    }
    return null;
  }
  const hasEight = p => p.type === 'group' ? p.rank === 8 : (p.lo <= 8 && 8 <= p.hi);

  function canBeat(p, f, rev) {
    if (!f) return true;
    if (p.type !== f.type || p.n !== f.n) return false;
    if (p.type === 'group') {
      if (f.rank === 16) return false;
      if (p.rank === 16) return true;
      return rev ? p.rank < f.rank : p.rank > f.rank;
    }
    return rev ? p.lo < f.lo : p.lo > f.lo;
  }

  // ---------- ローカルルール ----------
  const RULE_DEFS = [
    { key: 'kaidan',      name: '階段',             desc: '場に出ているカードの「次の数字（＋1）」しか出せません（革命中・Jバック中は−1）' },
    { key: 'seqRev',      name: '階段革命',         desc: '同じマークの連番（階段）を4枚以上で出すと革命になります' },
    { key: 'numLock',     name: '数字縛り',         desc: '数字が＋1ずつ続けて出されると、場が流れるまで＋1の数字しか出せなくなります' },
    { key: 'parity',      name: '奇数・偶数縛り',   desc: '奇数（偶数）が続けて出されると、場が流れるまで奇数（偶数）しか出せなくなります（例：3→5→7→9）' },
    { key: 'suitLock',    name: 'マーク縛り',       desc: '同じマークが続けて出されると、場が流れるまで同じマークしか出せなくなります' },
    { key: 'jokerFinish', name: 'ジョーカー上がり禁止', desc: '最後の1枚（上がりの手）にジョーカーを使うと反則上がりで最下位になります' },
    { key: 'threeFinish', name: '3上がり禁止',       desc: '革命中に3で上がると反則上がりで最下位になります' },
    { key: 'seven',       name: '7渡し',            desc: '7を出したら、出した7の枚数だけ好きな人に要らないカードを渡せます' },
    { key: 'nineRev',     name: '9革命',            desc: '9を3枚出すと革命になります' },
    { key: 'ten',         name: '10捨て',           desc: '10を出したら、出した10の枚数まで要らないカードを捨てられます' },
    { key: 'jback',       name: 'ジャックリ（Jバック）', desc: 'Jを出すと、場が流れるまで強さの順が逆になります（3→4→5→6 が 6→5→4→3 に）' },
    { key: 'spade3',      name: 'スペ3',            desc: 'ジョーカー1枚出しに対してだけ、♠3を1枚出して勝てます（場が流れます）' }
  ];
  const RULES_KEY = 'daifugo-local-rules';
  function loadRules() { try { return JSON.parse(localStorage.getItem(RULES_KEY)) || {}; } catch (e) { return {}; } }
  function saveRules(r) { try { localStorage.setItem(RULES_KEY, JSON.stringify(r)); } catch (e) {} }
  let rules = loadRules();

  // 革命とJバックを合わせた「今の強さの向き」
  const effRev = S => !!S.rev !== !!S.jback;
  const rankKey = p => p.type === 'group' ? p.rank : p.lo;
  const normalsOf = p => p.cards.filter(c => c !== JOKER);
  const suitKey = p => { const ns = normalsOf(p); return ns.length === p.n ? ns.map(suitOf).sort().join('') : ''; };
  const cardsOfRank = (p, r) => p.cards.filter(c => c !== JOKER && rankOf(c) === r).length;
  // 前の手から見て、強い方向へいくつ進んだか（＋1なら1）
  const stepOf = (prev, play, rev) => rev ? rankKey(prev) - rankKey(play) : rankKey(play) - rankKey(prev);
  function suitsFit(play, key) {
    const pool = key.split('');
    for (const c of normalsOf(play)) { const i = pool.indexOf(suitOf(c)); if (i < 0) return false; pool.splice(i, 1); }
    return true;
  }
  // ローカルルールと縛りも含めて、この手を出せるか（S は G でも V でもよい）
  function legalPlay(play, S) {
    const f = S.field && S.field.play;
    if (!f) return true;
    const R = S.rules || {}, b = S.bind || {};
    if (R.spade3 && f.type === 'group' && f.rank === 16 && f.n === 1 && play.n === 1 && play.cards[0] === 'S3') return true;
    const rev = effRev(S);
    if (!canBeat(play, f, rev)) return false;
    if (play.type === 'group' && play.rank === 16) return true; // ジョーカー1枚出しは縛りに関係なく出せる
    if ((R.kaidan || b.num) && f.rank !== 16 && stepOf(f, play, rev) !== 1) return false;
    if ('parity' in b && (play.type !== 'group' || play.rank % 2 !== b.parity)) return false;
    if (b.suit && !suitsFit(play, b.suit)) return false;
    return true;
  }
  // 上がりの手が反則かどうか（反則の理由、なければ null）
  function foulOf(play, S) {
    const R = S.rules || {};
    if (R.jokerFinish && play.cards.includes(JOKER)) return 'ジョーカー上がり';
    if (R.threeFinish && S.rev && cardsOfRank(play, 3) > 0) return '3上がり';
    return null;
  }
  function bindText(S) {
    const b = S.bind || {}, out = [];
    if (b.num) out.push('数字縛り');
    if ('parity' in b) out.push(b.parity ? '奇数縛り' : '偶数縛り');
    if (b.suit) out.push('マーク縛り ' + b.suit.split('').map(s => SUIT_MARK[s]).join(''));
    return out;
  }

  // ---------- DOM ----------
  const $ = id => document.getElementById(id);
  const playersEl = $('players'), fieldEl = $('field'), fieldInfo = $('field-info'), badgesEl = $('badges');
  const handEl = $('hand'), actionsEl = $('actions'), msgEl = $('msg');
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayText = $('overlay-text');
  const overlayExtra = $('overlay-extra'), overlayButtons = $('overlay-buttons');

  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function cardEl(id) {
    const el = document.createElement('div');
    if (id === JOKER) {
      el.className = 'pc joker';
      el.innerHTML = '<span class="rk">JOKER</span><span class="big">🃏</span>';
    } else {
      const s = suitOf(id);
      el.className = 'pc' + (s === 'H' || s === 'D' ? ' red' : '');
      el.innerHTML = `<span class="rk">${label(rankOf(id))}</span><span class="st1">${SUIT_MARK[s]}</span><span class="big">${SUIT_MARK[s]}</span>`;
    }
    return el;
  }
  function cardText(id) { return id === JOKER ? 'JOKER' : SUIT_MARK[suitOf(id)] + label(rankOf(id)); }
  function loadName() { try { return localStorage.getItem('cardgame-name') || ''; } catch (e) { return ''; } }
  function saveName(n) { try { localStorage.setItem('cardgame-name', n); } catch (e) {} }

  function showOverlay(title, text, buttons, extraHtml) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayText.style.display = text ? '' : 'none';
    overlayExtra.innerHTML = extraHtml || '';
    overlayButtons.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = 'choice' + (b.primary ? '' : ' secondary');
      btn.textContent = b.label;
      btn.disabled = !!b.disabled;
      btn.addEventListener('click', b.onClick);
      overlayButtons.appendChild(btn);
    }
    overlay.classList.add('show');
  }
  function hideOverlay() { overlay.classList.remove('show'); }

  // ---------- state ----------
  let mode = null;            // 'cpu' | 'online'
  let isHost = false;
  let myId = 'me';
  let seats = [];             // { id, name, cpu }
  let G = null;               // 完全な状態（ローカル/ホスト）
  let V = null;               // 自分視点の状態（描画用）
  let selected = new Set();
  let cpuCount = 3;
  let onlineTotal = 4;
  let version = 0;
  let publicSequence = 0;
  let peer = null, conn = null, roomCode = null;
  const guests = new Map();

  const isAuthority = () => mode === 'cpu' || isHost;
  const mySeat = () => seats.findIndex(s => s.id === myId);
  const admission = () => HubParty.info?.admission || null;
  const roomPrefix = () => admission() ? 'daifugo2-room-' : 'daifugo-room-';

  // ---------- game engine (ローカル/ホストのみ) ----------
  function startRound(first) {
    const n = seats.length;
    const deck = shuffle(newDeck());
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((c, i) => hands[i % n].push(c));
    hands.forEach(sortHand);
    const prevTitles = first ? Array(n).fill(null) : G.titles;
    G = {
      n,
      round: first ? 1 : G.round + 1,
      points: first ? Array(n).fill(0) : G.points,
      prevTitles,
      titles: Array(n).fill(null),
      hands,
      field: null,          // { play, by }
      passed: Array(n).fill(false),
      order: [],            // 上がった順
      turn: 0,
      rev: false,
      phase: 'play',        // 'exchange' | 'play' | 'roundEnd'
      gives: [],            // 交換で上位が渡す: { from, to, k }
      log: [],
      flash: null,
      rules: first ? { ...rules } : G.rules,   // ローカルルール（ホストの設定）
      jback: false,         // Jバック中
      bind: {},             // 縛り
      pending: null,        // 7渡し・10捨ての途中 { p, cut, steps:[{type,k}] }
      fouls: []             // 反則上がりした人（最下位から）
    };
    if (first) {
      G.turn = hands.findIndex(h => h.includes('D3'));
      log(`${seats[G.turn].name}が♦3を持っているので親です`);
    } else {
      setupExchange();
    }
    afterChange();
  }

  function setupExchange() {
    const t = G.prevTitles;
    const find = title => t.indexOf(title);
    const pairs = [[find('daifugo'), find('daihinmin'), 2], [find('fugo'), find('hinmin'), 1]];
    G.turn = find('daihinmin') >= 0 ? find('daihinmin') : 0;
    for (const [rich, poor, k] of pairs) {
      if (rich < 0 || poor < 0) continue;
      // 下位は最も強いカードを自動で差し出す
      const strong = G.hands[poor].slice().sort((a, b) => rankOf(b) - rankOf(a)).slice(0, k);
      G.hands[poor] = G.hands[poor].filter(c => !strong.includes(c));
      G.hands[rich].push(...strong);
      sortHand(G.hands[rich]);
      log(`${seats[poor].name}（${TITLES[t[poor]]}）→ ${seats[rich].name}（${TITLES[t[rich]]}）に${k}枚`);
      G.gives.push({ from: rich, to: poor, k, got: strong });
    }
    G.phase = 'exchange';
    for (const g of G.gives.slice()) if (seats[g.from].cpu) doGive(g.from, G.hands[g.from].slice(0, g.k));
    if (!G.gives.length) G.phase = 'play';
  }

  function doGive(from, cards) {
    const g = G.gives.find(x => x.from === from);
    if (!g || cards.length !== g.k || !cards.every(c => G.hands[from].includes(c))) return false;
    G.hands[from] = G.hands[from].filter(c => !cards.includes(c));
    G.hands[g.to].push(...cards);
    sortHand(G.hands[g.to]);
    G.gives = G.gives.filter(x => x !== g);
    if (!G.gives.length) {
      G.phase = 'play';
      log(`カード交換が終わりました。${seats[G.turn].name}から始めます`);
    }
    return true;
  }

  function log(text) { G.log.push(text); if (G.log.length > 6) G.log.shift(); }
  const isActive = i => G.hands[i].length > 0 && !G.order.includes(i);
  function nextActive(from) {
    for (let k = 1; k <= G.n; k++) { const i = (from + k) % G.n; if (isActive(i)) return i; }
    return -1;
  }
  function clearField() { G.field = null; G.passed = Array(G.n).fill(false); G.jback = false; G.bind = {}; }

  function advance(from) {
    const owner = G.field ? G.field.by : -1;
    for (let k = 1; k <= G.n; k++) {
      const i = (from + k) % G.n;
      if (i === owner) {
        clearField();
        G.turn = isActive(owner) ? owner : nextActive(owner);
        log('場が流れました');
        G.flash = '場が流れました';
        return;
      }
      if (isActive(i) && !G.passed[i]) { G.turn = i; return; }
    }
    clearField();
    G.turn = nextActive(from);
  }

  function finishPlayer(i, foul) {
    if (foul) {
      G.fouls.push(i);
      log(`${seats[i].name}は${foul}で反則！最下位になります`);
    } else {
      G.order.push(i);
      log(`${seats[i].name}が${G.order.length}位で上がり！`);
    }
    const left = [...Array(G.n).keys()].filter(isActive);
    if (left.length <= 1) { G.order.push(...left); endRound(); return true; }
    return false;
  }

  function endRound() {
    const n = G.n;
    // 反則上がりの人は、先に反則した人ほど下の順位
    G.order.push(...G.fouls.slice().reverse());
    G.fouls = [];
    G.pending = null;
    G.order.forEach((seat, place) => {
      let t = 'heimin';
      if (place === 0) t = 'daifugo';
      else if (place === n - 1) t = 'daihinmin';
      else if (n >= 4 && place === 1) t = 'fugo';
      else if (n >= 4 && place === n - 2) t = 'hinmin';
      G.titles[seat] = t;
      G.points[seat] += n - 1 - place;
    });
    G.phase = 'roundEnd';
    G.field = null;
  }

  function doPlay(p, cards) {
    if (G.phase !== 'play' || G.turn !== p || G.pending) return false;
    if (!cards.length || new Set(cards).size !== cards.length || !cards.every(c => G.hands[p].includes(c))) return false;
    const play = analyze(cards);
    if (!play || !legalPlay(play, G)) return false;
    const R = G.rules || {};
    const prev = G.field && G.field.play;
    const rev0 = effRev(G);
    G.hands[p] = G.hands[p].filter(c => !cards.includes(c));
    G.field = { play, by: p };
    log(`${seats[p].name}：${cards.map(cardText).join(' ')}`);
    const fl = [];
    const say = t => { fl.push(t); log(t); };
    // 縛り（前の手と続いたら、場が流れるまでかかる）
    if (prev && prev.rank !== 16 && !(play.type === 'group' && play.rank === 16)) {
      if (R.numLock && !G.bind.num && stepOf(prev, play, rev0) === 1) { G.bind.num = true; say('数字縛り！'); }
      if (R.parity && !('parity' in G.bind) && prev.type === 'group' && play.type === 'group' && prev.rank % 2 === play.rank % 2) {
        G.bind.parity = play.rank % 2; say(play.rank % 2 ? '奇数縛り！' : '偶数縛り！');
      }
      if (R.suitLock && !G.bind.suit && suitKey(prev) && suitKey(prev) === suitKey(play)) { G.bind.suit = suitKey(play); say('マーク縛り！'); }
    }
    // 革命（4枚組・階段革命・9革命）
    const revo = (play.type === 'group' && play.n >= 4 && play.rank !== 16)
      || (R.seqRev && play.type === 'seq' && play.n >= 4)
      || (R.nineRev && play.type === 'group' && play.rank === 9 && play.n === 3);
    if (revo) { G.rev = !G.rev; say(G.rev ? '革命！' : '革命返し！'); }
    if (R.jback && cardsOfRank(play, 11) > 0) { G.jback = !G.jback; say(G.jback ? 'Jバック！' : 'Jバック解除！'); }
    const spe3 = R.spade3 && prev && prev.type === 'group' && prev.rank === 16 && prev.n === 1 && cards.length === 1 && cards[0] === 'S3';
    if (spe3) say('スペ3返し！');
    const out = G.hands[p].length === 0;
    const foul = out ? foulOf(play, G) : null;
    const cut = hasEight(play) || spe3;
    if (hasEight(play)) say('8切り！');
    G.flash = fl.length ? fl.join(' ') : null;
    if (out && finishPlayer(p, foul)) return true;
    // 7渡し・10捨て：本人が選ぶまで待つ
    const steps = [];
    if (!out && R.seven && cardsOfRank(play, 7)) steps.push({ type: 'seven', k: cardsOfRank(play, 7) });
    if (!out && R.ten && cardsOfRank(play, 10)) steps.push({ type: 'ten', k: cardsOfRank(play, 10) });
    if (steps.length) { G.pending = { p, cut, steps }; return true; }
    proceedAfter(p, cut);
    return true;
  }
  function proceedAfter(p, cut) {
    if (cut) { clearField(); G.turn = isActive(p) ? p : nextActive(p); return; }
    advance(p);
  }
  // 7渡し・10捨ての1段階が終わったら、次の段階か、ふつうの進行へ
  function stepDone(p) {
    G.pending.steps.shift();
    if (G.pending.steps.length && G.hands[p].length) return true;
    const cut = G.pending.cut;
    G.pending = null;
    if (G.hands[p].length === 0 && finishPlayer(p, null)) return true;
    proceedAfter(p, cut);
    return true;
  }
  const pendingStep = p => G.pending && G.pending.p === p ? G.pending.steps[0] : null;
  function doSeven(p, cards, to) {
    const st = pendingStep(p);
    if (!st || st.type !== 'seven') return false;
    const k = Math.min(st.k, G.hands[p].length);
    if (cards.length !== k || new Set(cards).size !== k || !cards.every(c => G.hands[p].includes(c))) return false;
    if (to === p || !G.hands[to] || !isActive(to)) return false;
    G.hands[p] = G.hands[p].filter(c => !cards.includes(c));
    G.hands[to].push(...cards);
    sortHand(G.hands[to]);
    log(`${seats[p].name}が7渡し：${seats[to].name}に${k}枚`);
    G.flash = '7渡し！';
    return stepDone(p);
  }
  function doTen(p, cards) {
    const st = pendingStep(p);
    if (!st || st.type !== 'ten') return false;
    if (cards.length > st.k || new Set(cards).size !== cards.length || !cards.every(c => G.hands[p].includes(c))) return false;
    G.hands[p] = G.hands[p].filter(c => !cards.includes(c));
    log(cards.length ? `${seats[p].name}が10捨て：${cards.map(cardText).join(' ')}` : `${seats[p].name}は10捨てをしませんでした`);
    if (cards.length) G.flash = '10捨て！';
    return stepDone(p);
  }

  function doPass(p) {
    if (G.phase !== 'play' || G.turn !== p || !G.field || G.pending) return false;
    G.passed[p] = true;
    G.flash = null;
    log(`${seats[p].name}：パス`);
    advance(p);
    return true;
  }

  // ---------- CPU ----------
  function allPlays(hand) {
    const res = [];
    const joker = hand.includes(JOKER);
    const byRank = {};
    for (const c of hand) if (c !== JOKER) (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c);
    for (const r in byRank) {
      const cs = byRank[r];
      for (let n = 1; n <= cs.length; n++) {
        res.push(cs.slice(0, n));
        if (joker) res.push(cs.slice(0, n).concat(JOKER));
      }
    }
    if (joker) res.push([JOKER]);
    for (const s of SUITS) {
      for (let lo = 3; lo <= 13; lo++) {
        for (let len = 3; lo + len - 1 <= 15; len++) {
          const cards = []; let missing = 0;
          for (let r = lo; r < lo + len; r++) {
            if (hand.includes(s + r)) cards.push(s + r); else missing++;
          }
          if (missing === 0) res.push(cards);
          else if (missing === 1 && joker && cards.length >= 2) res.push(cards.concat(JOKER));
          if (missing > 1) break;
        }
      }
    }
    return res.map(analyze).filter(Boolean);
  }

  function strength(p, rev) {
    const r = p.type === 'group' ? p.rank : p.lo;
    if (r === 16) return 20;
    return rev ? 18 - r : r;
  }

  function cpuDecide(i) {
    const hand = G.hands[i];
    const field = G.field && G.field.play;
    const rev = effRev(G);
    let plays = allPlays(hand).filter(p => legalPlay(p, G));
    if (!plays.length) return null;
    const finisher = plays.find(p => p.n === hand.length && !foulOf(p, G));
    if (finisher) return finisher.cards;
    // 反則上がりになる手は、ほかに出せる手があれば避ける
    const safe = plays.filter(p => p.n !== hand.length);
    if (safe.length) plays = safe;
    const countOf = {};
    for (const c of hand) countOf[rankOf(c)] = (countOf[rankOf(c)] || 0) + 1;
    // 手札が弱いときは革命を狙う
    const avg = hand.reduce((s, c) => s + rankOf(c), 0) / hand.length;
    if (!field && !G.rev && avg < 8.5) {
      const revo = plays.find(p => p.type === 'group' && p.n >= 4 && !p.cards.includes(JOKER));
      if (revo) return revo.cards;
    }
    const score = p => {
      let s = strength(p, rev);
      if (p.cards.includes(JOKER)) s += 8;
      if (p.type === 'group' && p.rank !== 16 && p.n < countOf[p.rank]) s += 2.5; // 組を崩さない
      if (p.type === 'group' && p.n >= 4) s += 6;                               // 革命は温存
      if (!field) s -= p.n * 0.6;                                              // 親のときは枚数を多く出す
      return s + Math.random() * 0.5;
    };
    plays.sort((a, b) => score(a) - score(b));
    const best = plays[0];
    // 場があり、強いカードしか出せないときは温存してパスすることがある
    if (field && strength(best, rev) >= 14 && hand.length > 4 && Math.random() < 0.6) return null;
    return best.cards;
  }

  // 7渡し・10捨てでCPUが手放すカード（弱い順）
  function cpuWeakest(i, k) {
    const rev = !!G.rev;
    return G.hands[i].slice().sort((a, b) => {
      const sa = a === JOKER ? 99 : (rev ? 18 - rankOf(a) : rankOf(a));
      const sb = b === JOKER ? 99 : (rev ? 18 - rankOf(b) : rankOf(b));
      return sa - sb;
    }).slice(0, k);
  }
  function cpuPending(i) {
    const st = pendingStep(i);
    if (!st) return false;
    if (st.type === 'ten') return doTen(i, cpuWeakest(i, Math.min(st.k, G.hands[i].length)));
    // 7渡しは、手札がいちばん少ない相手（上がりそうな人）に渡す
    const others = [...Array(G.n).keys()].filter(j => j !== i && isActive(j));
    if (!others.length) return doTen(i, []) || false;
    others.sort((a, b) => G.hands[a].length - G.hands[b].length);
    return doSeven(i, cpuWeakest(i, Math.min(st.k, G.hands[i].length)), others[0]);
  }

  function cpuStep(v) {
    if (v !== version || !G || G.phase !== 'play') return;
    const i = G.turn;
    if (!seats[i] || !seats[i].cpu) return;
    if (G.pending) { if (G.pending.p === i && applyAction(i, { type: 'cpuPending' })) afterChange(); return; }
    const cards = cpuDecide(i);
    let ok = cards ? applyAction(i, { type: 'play', cards }) : (G.field ? applyAction(i, { type: 'pass' }) : false);
    if (!ok && !G.field) {
      // 場が空なのに出せる手が見つからないとき（まずない）は、出せるカードを1枚ずつ試す
      for (const c of G.hands[i]) if (applyAction(i, { type: 'play', cards: [c] })) { ok = true; break; }
    }
    if (ok) afterChange();
  }

  // ---------- 状態変化の後処理 ----------
  function viewFor(seatIdx) {
    if (!G) return null;
    return {
      ...G,
      hands: G.hands.map((h, i) => i === seatIdx ? h : h.length),
      // 交換で受け取ったカードは当事者にだけ見せる
      gives: G.gives.map(g => g.from === seatIdx || g.to === seatIdx ? g : { ...g, got: [] }),
      me: seatIdx
    };
  }

  function afterChange() {
    version++;
    if (isHost) {
      for (const [id, c] of guests) {
        try { c.send({ type: 'sync', seats, view: viewFor(seats.findIndex(s => s.id === id)) }); } catch (e) {}
      }
    }
    if (isHost && G && HubParty.info?.gameHost) {
      const publicView = ClassicCardPublic.daifugo.project(G, seats);
      if (publicView) HubParty.publishPublic(publicView, ++publicSequence);
    }
    V = viewFor(mySeat());
    render();
    if (!isAuthority() || !G) return;
    if (G.phase === 'play' && seats[G.turn] && seats[G.turn].cpu) {
      const v = version;
      setTimeout(() => cpuStep(v), G.flash ? 1900 : 1300);
    }
  }

  function act(action) {
    if (mode === 'spectate') return;
    if (mode === 'online' && !isHost) { if (conn) conn.send({ type: 'act', action }); return; }
    if (applyAction(mySeat(), action)) afterChange();
  }
  // 一手戻る（common.js）：手を進める前後の状態を記録する
  function applyAction(x, y) { HubUndo.before((seats[x] && seats[x].id)); const r = applyAction__raw(x, y); HubUndo.after(r); return r; }
  function applyAction__raw(seat, a) {
    if (!G || seat < 0) return false;
    if (a.type === 'play') return doPlay(seat, a.cards || []);
    if (a.type === 'pass') return doPass(seat);
    if (a.type === 'give') return G.phase === 'exchange' && doGive(seat, a.cards || []);
    if (a.type === 'seven') return doSeven(seat, a.cards || [], +a.to);
    if (a.type === 'ten') return doTen(seat, a.cards || []);
    if (a.type === 'cpuPending') return !!(seats[seat] && seats[seat].cpu) && cpuPending(seat);
    if (a.type === 'next' && (mode === 'cpu' || isHost) && G.phase === 'roundEnd') { startRound(false); return false; }
    return false;
  }

  // ---------- rendering ----------
  function render() {
    if (!V) return;
    const me = V.me;
    // players
    playersEl.innerHTML = '';
    for (let i = 0; i < V.n; i++) {
      const cnt = Array.isArray(V.hands[i]) ? V.hands[i].length : V.hands[i];
      const place = V.order.indexOf(i);
      const chip = document.createElement('div');
      chip.className = 'pchip' + (i === me ? ' me' : '') + (V.phase === 'play' && V.turn === i ? ' active' : '') + (place >= 0 ? ' done' : '');
      const title = V.phase === 'roundEnd' ? V.titles[i] : V.prevTitles[i];
      let st = '';
      if (place >= 0) st = `${place + 1}位`;
      else if ((V.fouls || []).includes(i)) st = '反則';
      else if (V.passed[i]) st = 'パス';
      chip.innerHTML = `<div class="nm">${esc(seats[i].name)}${i === me && mode === 'online' ? '（あなた）' : ''}</div>
        <div class="sub"><span class="title">${title ? TITLES[title] : ''}</span><span class="st">${st}</span><span class="cnt">${cnt}枚</span></div>`;
      playersEl.appendChild(chip);
    }
    // field
    badgesEl.innerHTML = (V.rev ? '<span class="badge">革命中</span>' : '')
      + (V.jback ? '<span class="badge">Jバック中</span>' : '')
      + bindText(V).map(t => `<span class="badge">${esc(t)}</span>`).join('');
    fieldEl.innerHTML = '';
    if (V.field) {
      for (const c of V.field.play.cards) fieldEl.appendChild(cardEl(c));
      fieldInfo.textContent = `${seats[V.field.by].name}が出しました` + (V.flash ? `　${V.flash}` : '');
    } else {
      fieldEl.innerHTML = '<span id="field-empty">場にカードはありません</span>';
      fieldInfo.textContent = V.flash || '';
    }
    // hand
    const hand = Array.isArray(V.hands[me]) ? V.hands[me] : [];
    for (const c of [...selected]) if (!hand.includes(c)) selected.delete(c);
    handEl.innerHTML = '';
    const myPending = V.phase === 'play' && V.pending && V.pending.p === me ? V.pending.steps[0] : null;
    const myTurn = V.phase === 'play' && V.turn === me && !V.pending;
    const giving = V.phase === 'exchange' && V.gives.find(g => g.from === me);
    handEl.classList.toggle('locked', !(myTurn || giving || myPending));
    for (const c of hand) {
      const el = cardEl(c);
      if (selected.has(c)) el.classList.add('sel');
      el.addEventListener('click', () => {
        if (!(myTurn || giving || myPending)) return;
        if (selected.has(c)) selected.delete(c); else selected.add(c);
        render();
      });
      handEl.appendChild(el);
    }
    // actions & message
    actionsEl.innerHTML = '';
    const button = (text, onClick, opts = {}) => {
      const b = document.createElement('button');
      b.className = 'choice' + (opts.secondary ? ' secondary' : '');
      b.textContent = text;
      b.disabled = !!opts.disabled;
      b.addEventListener('click', onClick);
      actionsEl.appendChild(b);
    };
    const sel = [...selected];
    if (V.phase === 'exchange') {
      if (giving) {
        const toName = seats[giving.to].name;
        msgEl.textContent = `${toName}から${giving.got.map(cardText).join(' ')}を受け取りました。お返しに${giving.k}枚選んで渡してください`;
        button(`${giving.k}枚渡す`, () => { act({ type: 'give', cards: sel }); selected.clear(); }, { disabled: sel.length !== giving.k });
      } else {
        msgEl.textContent = 'カード交換中…';
      }
    } else if (V.phase === 'play') {
      if (myPending && myPending.type === 'seven') {
        const k = Math.min(myPending.k, hand.length);
        msgEl.textContent = `7渡し：渡すカードを${k}枚選んで、渡す相手を押してください`;
        for (let j = 0; j < V.n; j++) {
          const cnt = Array.isArray(V.hands[j]) ? V.hands[j].length : V.hands[j];
          if (j === me || !cnt || V.order.includes(j) || (V.fouls || []).includes(j)) continue;
          button(`${seats[j].name}に渡す`, () => { act({ type: 'seven', cards: sel, to: j }); selected.clear(); }, { disabled: sel.length !== k });
        }
      } else if (myPending && myPending.type === 'ten') {
        msgEl.textContent = `10捨て：捨てるカードを${myPending.k}枚まで選んでください（捨てなくてもOK）`;
        button(sel.length ? `${sel.length}枚捨てる` : '捨てない', () => { act({ type: 'ten', cards: sel }); selected.clear(); }, { disabled: sel.length > myPending.k, secondary: !sel.length });
      } else if (V.pending) {
        msgEl.textContent = `${seats[V.pending.p].name}が${V.pending.steps[0].type === 'seven' ? '7渡し' : '10捨て'}のカードを選んでいます…`;
      } else if (myTurn) {
        const p = analyze(sel);
        const ok = p && legalPlay(p, V);
        const binds = bindText(V).concat(V.rules && V.rules.kaidan && V.field ? ['階段（＋1）'] : []);
        msgEl.textContent = V.field ? '場より強いカードを、同じ枚数・同じ形で出してください' + (binds.length ? `（${binds.join('・')}）` : '') : 'あなたが親です。好きなカードを出してください';
        if (sel.length && !ok) msgEl.textContent = !p ? 'その組み合わせは出せません' : canBeat(p, V.field && V.field.play, effRev(V)) ? `縛りのため出せません（${binds.join('・')}）` : '場のカードより強くありません';
        if (ok && p.n === hand.length && foulOf(p, V)) msgEl.textContent = `注意：${foulOf(p, V)}は反則上がり（最下位）になります`;
        button('出す', () => { act({ type: 'play', cards: sel }); selected.clear(); }, { disabled: !ok });
        button('パス', () => { selected.clear(); act({ type: 'pass' }); }, { secondary: true, disabled: !V.field });
      } else if ((V.fouls || []).includes(me)) {
        msgEl.textContent = '反則上がりのため最下位です。ほかの人の勝負を見守りましょう';
      } else if (V.order.includes(me)) {
        msgEl.textContent = `あなたは${V.order.indexOf(me) + 1}位で上がりました。ほかの人の勝負を見守りましょう`;
      } else {
        msgEl.textContent = `${seats[V.turn].name}の番です`;
      }
    } else {
      msgEl.textContent = '';
    }
    if (V.phase === 'roundEnd') showRoundEnd(); else if (overlay.dataset.kind === 'round') { overlay.dataset.kind = ''; hideOverlay(); }
  }

  function showRoundEnd() {
    const rows = V.order.map((seat, place) =>
      `<tr><td>${place + 1}位</td><td class="t">${TITLES[V.titles[seat]]}</td><td>${esc(seats[seat].name)}</td><td>計 ${V.points[seat]}点</td></tr>`).join('');
    const spectating = mode === 'spectate';
    const canNext = mode === 'cpu' || isHost;
    overlay.dataset.kind = 'round';
    showOverlay(`第${V.round}ラウンド終了`, canNext ? '次のラウンドでは大貧民⇔大富豪で2枚、貧民⇔富豪で1枚カードを交換します' : 'ホストが次のラウンドを始めるのを待っています',
      spectating ? [] : canNext ? [
        { label: '次のラウンドへ', primary: true, onClick: () => { overlay.dataset.kind = ''; hideOverlay(); act({ type: 'next' }); } },
        { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
      ] : [{ label: 'モード選択に戻る', primary: false, onClick: showModeSelect }],
      `<table class="result-table">${rows}</table>`);
  }

  // ---------- menus ----------
  function resetAll() {
    cleanupPeer();
    mode = null; isHost = false; myId = 'me'; seats = []; G = null; V = null; selected.clear(); version++;
    overlay.dataset.kind = '';
    playersEl.innerHTML = ''; fieldEl.innerHTML = ''; fieldInfo.textContent = ''; handEl.innerHTML = '';
    actionsEl.innerHTML = ''; msgEl.textContent = ''; badgesEl.innerHTML = '';
  }

  function showModeSelect() {
    resetAll();
    showOverlay('大富豪', '手札を早くなくした人が勝ち。革命・8切り・階段ありのトランプゲーム', [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      { label: 'ローカルルール' + (activeRuleNames().length ? `（${activeRuleNames().length}）` : ''), primary: false, onClick: showLocalRules },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ], activeRuleNames().length ? `<div class="lr-on">ローカルルール：${activeRuleNames().map(esc).join('・')}</div>` : '');
  }

  const activeRuleNames = (R = rules) => RULE_DEFS.filter(d => R[d.key]).map(d => d.name);
  // ローカルルールを選ぶ画面（オンラインではホストの設定が使われる）
  function showLocalRules() {
    const list = RULE_DEFS.map(d => `
      <label class="lr-item${rules[d.key] ? ' on' : ''}">
        <input type="checkbox" data-key="${d.key}"${rules[d.key] ? ' checked' : ''}>
        <span class="lr-text"><b>${esc(d.name)}</b><small>${esc(d.desc)}</small></span>
      </label>`).join('');
    showOverlay('ローカルルール', '遊びたいルールにチェックを入れてください。オンライン対戦ではホストの設定が使われます', [
      { label: '決定', primary: true, onClick: () => { saveRules(rules); showModeSelect(); } },
      { label: 'すべて外す', primary: false, onClick: () => { rules = {}; showLocalRules(); } }
    ], `<div class="lr-list">${list}</div>`);
    overlayExtra.querySelectorAll('input[data-key]').forEach(cb => cb.addEventListener('change', () => {
      rules[cb.dataset.key] = cb.checked;
      cb.closest('.lr-item').classList.toggle('on', cb.checked);
    }));
  }

  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>強さは 3 &lt; 4 &lt; … &lt; K &lt; A &lt; 2 &lt; ジョーカー。最初は♦3を持っている人が親です。</li>
        <li>場と同じ枚数・同じ形で、より強いカードを出します。出せない・出したくないときはパス。パスするとその場が流れるまで出せません。</li>
        <li>全員がパスすると場が流れ、最後に出した人が次の親になります。</li>
        <li>同じ数字の2〜4枚組や、同じスート3枚以上の連番（階段）も出せます。ジョーカーは好きなカードの代わりにできます。</li>
        <li><b>8切り</b>：8を含むカードを出すと場が流れ、出した人がもう一度親になります。</li>
        <li><b>革命</b>：同じ数字を4枚以上出すと強さが逆転します（ジョーカー1枚出しは常に最強）。</li>
        <li>上がった順に大富豪・富豪・平民・貧民・大貧民。次のラウンドの初めに、大貧民は大富豪に、貧民は富豪に一番強いカードを渡し、相手は好きなカードを同じ枚数返します。</li>
      </ul>
      <h3>ローカルルール</h3>
      <p>タイトル画面の「ローカルルール」で追加できます。${(G || V) && (G || V).rules ? '今のゲーム' : '今の設定'}で有効なものに ✔ が付いています。</p>
      <ul class="rules">${RULE_DEFS.map(d => `<li>${((G || V) && (G || V).rules || rules)[d.key] ? '✔ ' : ''}<b>${esc(d.name)}</b>：${esc(d.desc)}</li>`).join('')}</ul>`);
  }

  function showCpuSetup() {
    const seg = [2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n === cpuCount ? 'on' : ''}">${n}人</button>`).join('');
    showOverlay('CPU戦', 'CPUの人数を選んでください', [
      { label: 'ゲーム開始', primary: true, onClick: startCpuGame },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<div class="seg">${seg}</div>`);
    overlayExtra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { cpuCount = +b.dataset.n; showCpuSetup(); }));
  }

  function startCpuGame() {
    mode = 'cpu'; isHost = false; myId = 'me';
    seats = [{ id: 'me', name: 'あなた', cpu: false }];
    for (let i = 1; i <= cpuCount; i++) seats.push({ id: 'cpu' + i, name: 'CPU' + i, cpu: true });
    hideOverlay();
    startRound(true);
  }

  // ---------- online (PeerJS, ホストがゲームを進行) ----------
  function cleanupPeer() {
    for (const c of guests.values()) { try { c.close(); } catch (e) {} }
    guests.clear();
    if (conn) { try { conn.close(); } catch (e) {} conn = null; }
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
  }
  function randomCode(len = 1) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function errorOverlay(text) {
    showOverlay('接続エラー', text, [
      { label: 'もう一度', primary: true, onClick: showOnlineMenu },
      { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
    ]);
  }

  function showOnlineMenu() {
    cleanupPeer();
    showOverlay('オンライン対戦', '各自の端末で参加します（2〜6人、足りない分はCPU）。まず名前を入力してください', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: () => withName(hostRoom) },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<input id="name-input" maxlength="8" placeholder="なまえ" autocomplete="off" value="${esc(loadName())}" />
        <div class="row"><input id="code-input" maxlength="1" placeholder="コード" autocomplete="off" />
        <button id="join-btn" class="choice">部屋に入る</button></div>`);
    $('join-btn').addEventListener('click', () => withName(joinRoom));
    $('code-input').addEventListener('keydown', e => { if (e.key === 'Enter') withName(joinRoom); });
  }
  function withName(fn) {
    const name = ($('name-input').value || '').trim();
    if (!name) { $('name-input').focus(); $('name-input').placeholder = '名前を入力してください'; return; }
    saveName(name);
    fn(name, ($('code-input').value || '').trim().toUpperCase());
  }

  function hostRoom(name) {
    cleanupPeer();
    mode = 'online'; isHost = true; myId = 'host';
    seats = [{ id: 'host', name, cpu: false }];
    roomCode = randomCode(admission() ? 6 : 1);
    showOverlay('オンライン対戦', '部屋を準備しています…', [{ label: 'キャンセル', primary: false, onClick: showModeSelect }]);
    peer = new Peer(roomPrefix() + roomCode);
    // 1文字コードは他の部屋と重なることがあるので、使用中なら別の文字で作り直す
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && (window.__roomRetry = (window.__roomRetry || 0) + 1) <= 20) setTimeout(() => hostRoom(name), 0); });
    peer.on('open', () => { window.__roomRetry = 0; });
    peer.on('open', renderLobby);
    peer.on('connection', c => {
      c.on('data', d => onHostData(c, d));
      c.on('close', () => onGuestLeft(c.peer));
      c.on('error', () => onGuestLeft(c.peer));
    });
    peer.on('error', () => { if (!G) errorOverlay('部屋を作成できませんでした。もう一度お試しください。'); });
  }

  function lobbyPlayers() { return seats.filter(s => !s.cpu); }
  function renderLobby() {
    if (G) return;
    const humans = lobbyPlayers();
    for (const c of guests.values()) { try { c.send({ type: 'lobby', names: humans.map(s => s.name), total: onlineTotal }); } catch (e) {} }
    if (onlineTotal < humans.length) onlineTotal = humans.length;
    const seg = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === onlineTotal ? 'on' : ''}" ${n < Math.max(2, humans.length) ? 'disabled' : ''}>${n}人</button>`).join('');
    showOverlay('部屋を作りました', 'コードを伝えて参加してもらいましょう。人数が足りない分はCPUが入ります', [
      { label: 'ゲーム開始', primary: true, onClick: hostStart },
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div>
        <div class="member-list">${humans.map(s => esc(s.name)).join('<br>')}</div>
        <div class="row" style="font-size:13px;color:#9aa3d6">合計人数 <div class="seg">${seg}</div></div>`);
    overlayExtra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { onlineTotal = +b.dataset.n; renderLobby(); }));
  }

  function hostStart() {
    let k = 1;
    seats = lobbyPlayers();
    while (seats.length < onlineTotal) seats.push({ id: 'cpu' + k, name: 'CPU' + k++, cpu: true });
    hideOverlay();
    startRound(true);
  }

  function onHostData(c, data) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'hello') {
      if (guests.has(c.peer)) return;
      if ((data.admission || null) !== admission() || G || lobbyPlayers().length >= 6) {
        c.send({ type: 'full' });
        return;
      }
      guests.set(c.peer, c);
      seats.push({ id: c.peer, name: String(data.name || '').trim().slice(0, 8) || 'ゲスト', cpu: false });
      renderLobby();
      return;
    }
    if (guests.get(c.peer) !== c || HubUndo.handle(data, c.peer)) return;
    if (data.type === 'act' && G) {
      const seat = seats.findIndex(s => s.id === c.peer);
      const a = data.action || {};
      if (seat >= 0 && !seats[seat].cpu && a.type !== 'next' && applyAction(seat, a)) afterChange();
    }
  }

  function onGuestLeft(id) {
    if (!guests.has(id)) return;
    guests.delete(id);
    const i = seats.findIndex(s => s.id === id);
    if (i < 0) return;
    if (!G) { seats.splice(i, 1); renderLobby(); return; }
    seats[i] = { id: 'cpu-' + id, name: seats[i].name + '(CPU)', cpu: true };
    // 交換待ちなら代わりに渡す
    const g = G.gives.find(x => x.from === i);
    if (g) doGive(i, G.hands[i].slice(0, g.k));
    log(`${seats[i].name}：切断したためCPUが代わります`);
    afterChange();
  }

  function joinRoom(name, code) {
    if (!code) { $('code-input').focus(); return; }
    cleanupPeer();
    mode = 'online'; isHost = false;
    showOverlay('接続中…', 'ホストの部屋に接続しています', [{ label: 'キャンセル', primary: false, onClick: showModeSelect }]);
    peer = new Peer();
    peer.on('open', id => {
      myId = id;
      conn = peer.connect(roomPrefix() + code, { reliable: true });
      conn.on('open', () => conn.send({ type: 'hello', name, admission: admission() }));
      conn.on('data', onGuestData);
      conn.on('close', onHostLost);
      conn.on('error', () => errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'));
    });
    peer.on('error', () => { if (!V) errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'); });
  }

  function onGuestData(data) { if (HubUndo.handle(data, null)) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'lobby') {
      showOverlay('参加しました', `ホストの開始を待っています（合計${data.total}人で遊びます）`, [
        { label: '退出する', primary: false, onClick: showModeSelect }
      ], `<div class="member-list">${data.names.map(esc).join('<br>')}</div>`);
    } else if (data.type === 'sync') {
      seats = data.seats;
      const first = !V;
      V = data.view;
      if (first) hideOverlay();
      render();
    } else if (data.type === 'full') {
      errorOverlay('この部屋は満員か、すでにゲームが始まっています。');
      cleanupPeer();
    }
  }

  function onHostLost() {
    if (mode !== 'online' || isHost) return;
    showOverlay('ホストとの接続が切れました', '通信が切れてしまいました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }

  function spectate() {
    resetAll();
    mode = 'spectate';
    $('back-btn').hidden = true;
    showOverlay('観戦', '対戦の開始を待っています。', []);
  }

  function publicView(data) {
    const view = mode === 'spectate' && ClassicCardPublic.daifugo.validate(data);
    if (!view) return;
    seats = view.names.map(name => ({ name }));
    V = {
      me: -1, n: seats.length, hands: view.handCounts, turn: view.turn, phase: view.phase,
      round: view.round, points: view.points, prevTitles: view.prevTitles, titles: view.titles,
      passed: view.passed, order: view.order, fouls: view.fouls, rev: view.rev, jback: view.jback, bind: view.bind,
      field: view.field && { by: view.field.by, play: { cards: view.field.cards } },
      gives: [], pending: null, flash: null
    };
    hideOverlay();
    render();
  }

  $('back-btn').addEventListener('click', () => { if (mode !== 'spectate') showModeSelect(); });
  window.addEventListener('beforeunload', cleanupPeer);
  showModeSelect();
  // 一手戻る（common.js）にゲームの状態と通信のしかたを教える
  HubUndo.setup({
    get: () => G, set: s => { G = s; version++; }, refresh: () => afterChange(),
    mode: () => mode, isHost: () => isHost, myId: () => myId,
    people: () => seats.map(p => ({ id: p.id, name: p.name, cpu: !!p.cpu || /^cpu/i.test(String(p.id)) })),
    sendToHost: m => { if (conn) { try { conn.send(m); } catch (e) {} } },
    sendTo: (id, m) => { const c = guests.get(id); if (c) { try { c.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: n => hostRoom(n), join: (n, c) => joinRoom(n, c), spectate, publicView });
})();
