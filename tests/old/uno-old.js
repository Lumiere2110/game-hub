(() => {
  // カード: { id, c: 'R'|'Y'|'G'|'B'|'W', v: '0'〜'9' | 'S'(スキップ) | 'R'(リバース) | 'D2' | 'W' | 'W4' }
  const COLORS = ['R', 'Y', 'G', 'B'];
  const COLOR_NAME = { R: '赤', Y: '黄', G: '緑', B: '青' };
  const SYMBOL = { S: '⊘', R: '⇄', D2: '+2', W: '★', W4: '+4' };
  const POINTS = v => /^\d$/.test(v) ? +v : (v === 'W' || v === 'W4' ? 50 : 20);

  function newDeck() {
    const d = [];
    let id = 0;
    for (const c of COLORS) {
      d.push({ id: id++, c, v: '0' });
      for (let k = 0; k < 2; k++) {
        for (let n = 1; n <= 9; n++) d.push({ id: id++, c, v: String(n) });
        for (const v of ['S', 'R', 'D2']) d.push({ id: id++, c, v });
      }
    }
    for (let k = 0; k < 4; k++) { d.push({ id: id++, c: 'W', v: 'W' }); d.push({ id: id++, c: 'W', v: 'W4' }); }
    return d;
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const label = card => SYMBOL[card.v] || card.v;
  const cardName = card => card.c === 'W' ? (card.v === 'W4' ? 'ワイルドドロー4' : 'ワイルド') : `${COLOR_NAME[card.c]}の${{ S: 'スキップ', R: 'リバース', D2: 'ドロー2（+2）' }[card.v] || card.v}`;

  const $ = id => document.getElementById(id);
  const playersEl = $('players'), handEl = $('hand'), actionsEl = $('actions'), msgEl = $('msg');
  const orderEl = $('order'), turnBannerEl = $('turn-banner'), logEl = $('log'), pendingEl = $('pending');
  const drawPileEl = $('draw-pile'), drawCountEl = $('draw-count'), discardEl = $('discard'), dirEl = $('dir'), colorIndEl = $('color-ind'), tableMsgEl = $('table-msg');
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayText = $('overlay-text');
  const overlayExtra = $('overlay-extra'), overlayButtons = $('overlay-buttons');
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function loadName() { try { return localStorage.getItem('cardgame-name') || ''; } catch (e) { return ''; } }
  function saveName(n) { try { localStorage.setItem('cardgame-name', n); } catch (e) {} }
  function cardEl(card, big) {
    const el = document.createElement('div');
    if (!card) { el.className = 'uc back' + (big ? ' big' : ''); el.innerHTML = '<b>UNO</b>'; return el; }
    el.className = `uc ${card.c}${big ? ' big' : ''}`;
    el.innerHTML = `<span class="corner">${label(card)}</span><b>${label(card)}</b>`;
    return el;
  }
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
  let G = null, V = null;
  let cpuCount = 3;
  let onlineTotal = 4;
  let version = 0;
  let publicSequence = 0;
  let peer = null, conn = null, roomCode = null;
  const guests = new Map();
  const isAuthority = () => mode === 'cpu' || isHost;
  const mySeat = () => seats.findIndex(s => s.id === myId);
  const admission = () => HubParty.info?.admission || null;
  const roomPrefix = () => admission() ? 'uno2-room-' : 'uno-room-';

  // ---------- engine (CPU戦/ホスト) ----------
  function startGame() {
    const n = seats.length;
    const deck = shuffle(newDeck());
    const hands = Array.from({ length: n }, () => deck.splice(0, 7));
    // 最初の場札は数字カードにする
    let i = deck.findIndex(c => /^\d$/.test(c.v));
    const first = deck.splice(i, 1)[0];
    G = {
      n, hands, deck, discard: [first],
      color: first.c,
      dir: 1,
      turn: Math.floor(Math.random() * n),
      phase: 'play',        // 'play' | 'color' | 'over'
      drawn: null,          // この手番で引いたカード（出すかパスするか選べる）
      uno: Array(n).fill(false),
      scores: G && G.n === n ? G.scores : Array(n).fill(0),
      pending: 0,           // ドロー2で重ねられた引く枚数（ドロー2で返せる）
      logs: [],
      winner: null,
      gained: 0
    };
    addLog(`${seats[G.turn].name}から始めます`);
    afterChange();
  }

  const top = () => G.discard[G.discard.length - 1];
  // ドロー2を受けている間は、ドロー2でしか返せない
  const playable = card => G.pending > 0 ? card.v === 'D2' : (card.c === 'W' || card.c === G.color || card.v === top().v);
  function addLog(text) { G.logs.push(text); if (G.logs.length > 6) G.logs.shift(); }
  const who = p => seats[p].cpu ? seats[p].name : (mode === 'online' ? seats[p].name : 'あなた');
  const nextOf = (p, k = 1) => ((p + G.dir * k) % G.n + G.n) % G.n;

  function drawCards(p, k) {
    const got = [];
    for (let i = 0; i < k; i++) {
      if (!G.deck.length) {
        const t = G.discard.pop();
        G.deck = shuffle(G.discard);
        G.discard = [t];
        if (!G.deck.length) break;
      }
      const c = G.deck.pop();
      G.hands[p].push(c);
      got.push(c);
    }
    if (G.hands[p].length > 1) G.uno[p] = false;
    return got;
  }

  function endTurn(p, skip) {
    G.drawn = null;
    G.turn = nextOf(p, skip ? 2 : 1);
  }

  function doPlay(p, cardId, color) {
    if (G.phase !== 'play' || G.turn !== p) return false;
    const hand = G.hands[p];
    const card = hand.find(c => c.id === cardId);
    if (!card || !playable(card)) return false;
    if (G.drawn && G.drawn.id !== cardId) return false; // 引いた後は引いたカードだけ出せる
    hand.splice(hand.indexOf(card), 1);
    G.discard.push(card);
    let line = `${who(p)}が「${cardName(card)}」を出した`;
    // UNOを言わずに残り1枚にしたら2枚ペナルティ
    if (hand.length === 1 && !G.uno[p]) {
      drawCards(p, 2);
      line += `（UNOを言い忘れて2枚引いた！）`;
    }
    G.lastLine = line;
    if (hand.length === 0) { addLog(line); finish(p); return true; }
    if (card.c === 'W') {
      if (COLORS.includes(color)) { G.color = color; applyEffect(p, card); }
      else { G.phase = 'color'; G.drawn = null; addLog(line + '…色を選んでいます'); }
      return true;
    }
    G.color = card.c;
    applyEffect(p, card);
    return true;
  }

  function applyEffect(p, card) {
    let line = G.lastLine || '';
    if (card.c === 'W') line += `　→ 色は${COLOR_NAME[G.color]}に`;
    if (card.v === 'S') { addLog(line + `　→ ${who(nextOf(p))}はおやすみ`); endTurn(p, true); return; }
    if (card.v === 'R') {
      G.dir *= -1;
      if (G.n === 2) { addLog(line + `　→ 2人なので${who(nextOf(p))}はおやすみ`); endTurn(p, true); return; } // 2人ならスキップと同じ
      addLog(line + `　→ 順番が${G.dir === 1 ? '時計回り' : '反時計回り'}に`); endTurn(p, false); return;
    }
    if (card.v === 'D2') {
      // 引く枚数をためて次の人へ。次の人はドロー2で返すか、ためた枚数を引いて休み
      G.pending += 2;
      const t = nextOf(p);
      addLog(line + `　→ ${who(t)}は+2で返すか、${G.pending}枚引く`);
      endTurn(p, false); return;
    }
    if (card.v === 'W4') {
      const t = nextOf(p);
      drawCards(t, 4);
      addLog(line + `　→ ${who(t)}は4枚引いておやすみ`);
      endTurn(p, true); return;
    }
    addLog(line);
    endTurn(p, false);
  }

  function doChooseColor(p, color) {
    if (G.phase !== 'color' || G.turn !== p || !COLORS.includes(color)) return false;
    G.color = color;
    G.phase = 'play';
    applyEffect(p, top());
    return true;
  }

  function doDraw(p) {
    if (G.phase !== 'play' || G.turn !== p || G.drawn) return false;
    if (G.pending > 0) {
      // ドロー2を返せなかった：ためた枚数を引いて休み
      const k = G.pending;
      drawCards(p, k);
      G.pending = 0;
      addLog(`${who(p)}は${k}枚引いておやすみ`);
      endTurn(p, false);
      return true;
    }
    const [c] = drawCards(p, 1);
    if (c && playable(c)) { G.drawn = c; addLog(`${who(p)}が山札から1枚引いた（出せるカード）`); } // 出せるなら出すかパスを選べる
    else { addLog(`${who(p)}が山札から1枚引いた → 出せないので次の人へ`); endTurn(p, false); }
    return true;
  }
  function doPass(p) {
    if (G.phase !== 'play' || G.turn !== p || !G.drawn) return false;
    addLog(`${who(p)}はパス`);
    endTurn(p, false);
    return true;
  }
  function doUno(p) {
    if (G.phase !== 'play' || G.turn !== p || G.hands[p].length !== 2) return false;
    G.uno[p] = true;
    addLog(`${who(p)}「UNO！」`);
    return true;
  }

  function finish(p) {
    G.phase = 'over';
    G.winner = p;
    G.gained = G.hands.reduce((s, h, i) => i === p ? s : s + h.reduce((a, c) => a + POINTS(c.v), 0), 0);
    G.scores[p] += G.gained;
    addLog(`${who(p)}が上がり！`);
  }

  // ---------- CPU ----------
  function bestColor(hand) {
    const cnt = { R: 0, Y: 0, G: 0, B: 0 };
    hand.forEach(c => { if (c.c !== 'W') cnt[c.c]++; });
    return COLORS.slice().sort((a, b) => cnt[b] - cnt[a])[0];
  }
  function cpuStep(v) {
    if (v !== version || !G) return;
    const p = G.turn;
    if (!seats[p] || !seats[p].cpu) return;
    if (G.phase === 'color') { doChooseColor(p, bestColor(G.hands[p])); afterChange(); return; }
    if (G.phase !== 'play') return;
    const hand = G.hands[p];
    let opts = (G.drawn ? [G.drawn] : hand).filter(playable);
    if (!opts.length) { if (G.drawn) doPass(p); else doDraw(p); afterChange(); return; }
    if (G.pending > 0 && Math.random() < 0.15 && hand.length > 3) { doDraw(p); afterChange(); return; } // たまに返さずに受ける
    if (hand.length === 2 && !G.uno[p]) { doUno(p); }
    const nextCount = G.hands[nextOf(p)].length;
    const score = c => {
      let s = 0;
      if (c.c === 'W') s -= c.v === 'W4' ? 30 : 20;        // ワイルドは温存
      if (c.c === G.color) s += 5;
      if (['S', 'R', 'D2'].includes(c.v)) s += nextCount <= 2 ? 12 : 2;
      if (c.v === 'W4' && nextCount <= 2) s += 40;
      s += /^\d$/.test(c.v) ? +c.v * 0.3 : 0;
      return s + Math.random();
    };
    opts.sort((a, b) => score(b) - score(a));
    const card = opts[0];
    const rest = hand.filter(c => c !== card);
    doPlay(p, card.id, card.c === 'W' ? bestColor(rest.length ? rest : hand) : undefined);
    afterChange();
  }

  // ---------- sync ----------
  function viewFor(seat) {
    if (!G) return null;
    return {
      ...G,
      deck: G.deck.length,
      discard: G.discard.slice(-1),
      hands: G.hands.map((h, i) => i === seat || G.phase === 'over' ? h : h.length),
      drawn: G.turn === seat ? G.drawn : (G.drawn ? true : null),
      me: seat
    };
  }
  function afterChange() {
    version++;
    if (isHost) for (const [id, c] of guests) { try { c.send({ type: 'sync', seats, view: viewFor(seats.findIndex(s => s.id === id)) }); } catch (e) {} }
    if (isHost && G && HubParty.info?.gameHost) {
      const publicView = UnoPublic.project(G, seats);
      if (publicView) HubParty.publishPublic(publicView, ++publicSequence);
    }
    V = viewFor(mySeat());
    render();
    if (!isAuthority() || !G || G.phase === 'over') return;
    if (seats[G.turn] && seats[G.turn].cpu) { const v = version; setTimeout(() => cpuStep(v), 1900); }
  }
  function act(a) {
    if (mode === 'spectate') return;
    if (mode === 'online' && !isHost) { if (conn) conn.send({ type: 'act', action: a }); return; }
    if (applyAction(mySeat(), a)) afterChange();
  }
  // 一手戻る（common.js）：手を進める前後の状態を記録する
  function applyAction(x, y) { HubUndo.before((seats[x] && seats[x].id)); const r = applyAction__raw(x, y); HubUndo.after(r); return r; }
  function applyAction__raw(p, a) {
    if (!G || p < 0) return false;
    switch (a.type) {
      case 'play': return doPlay(p, a.id, a.color);
      case 'draw': return doDraw(p);
      case 'pass': return doPass(p);
      case 'uno': return doUno(p);
      case 'color': return doChooseColor(p, a.color);
    }
    return false;
  }

  // ---------- render ----------
  function render() {
    if (!V) return;
    const me = V.me;
    const nameOf = i => i === me ? 'あなた' : seats[i].name;
    const nxt = ((V.turn + V.dir) % V.n + V.n) % V.n;
    // 手番の流れ（今の人から進む向きに並べる）
    const seq = [];
    for (let k = 0; k < V.n; k++) seq.push(((V.turn + V.dir * k) % V.n + V.n) % V.n);
    orderEl.innerHTML = V.phase === 'over' ? '' : '順番：' + seq.map((i, k) => `<span class="o${k === 0 ? ' cur' : ''}${i === me ? ' me' : ''}">${k === 0 ? '▶ ' : ''}${esc(nameOf(i))}</span>`).join('<span class="arrow">→</span>');
    playersEl.innerHTML = '';
    V.hands.forEach((h, i) => {
      const cnt = Array.isArray(h) ? h.length : h;
      const d = document.createElement('div');
      d.className = 'pchip' + (i === me ? ' me' : '') + (V.phase !== 'over' && V.turn === i ? ' active' : '');
      d.innerHTML = `<div class="nm">${V.phase !== 'over' && V.turn === i ? '▶ ' : ''}${esc(seats[i].name)}${i === me && mode === 'online' ? '（あなた）' : ''}${V.phase !== 'over' && i === nxt && V.n > 2 ? '<span class="next-badge">次</span>' : ''}</div>
        <div class="sub"><span>${V.scores[i]}点</span>${cnt === 1 ? '<span class="uno-badge">UNO</span>' : ''}<span class="cnt">${cnt}枚</span></div>`;
      playersEl.appendChild(d);
    });
    logEl.innerHTML = V.logs.map(l => `<div>${esc(l)}</div>`).join('');
    // ドロー2がたまっている枚数は場札の下に表示
    pendingEl.textContent = '';
    const topCard = V.discard[V.discard.length - 1];
    discardEl.innerHTML = '';
    discardEl.appendChild(cardEl(topCard, true));
    drawPileEl.innerHTML = '';
    const pile = cardEl(null, true);
    pile.classList.add('pile');
    const myTurn = V.phase === 'play' && V.turn === me;
    const hand = Array.isArray(V.hands[me]) ? V.hands[me] : [];
    const canPlay = c => V.pending > 0 ? c.v === 'D2' : (c.c === 'W' || c.c === V.color || c.v === topCard.v);
    const playableIds = myTurn ? (V.drawn && V.drawn !== true ? [V.drawn] : (V.drawn ? [] : hand)).filter(canPlay).map(c => c.id) : [];
    if (myTurn && !V.drawn) { pile.classList.add('glow'); pile.addEventListener('click', () => act({ type: 'draw' })); }
    drawPileEl.appendChild(pile);
    drawCountEl.textContent = `山札 ${V.deck}枚`;
    discardEl.nextElementSibling.textContent = V.pending > 0 && V.phase !== 'over' ? `+${V.pending} たまっています` : '場';
    discardEl.nextElementSibling.style.color = V.pending > 0 && V.phase !== 'over' ? '#ffb0b0' : '';
    dirEl.textContent = V.dir === 1 ? '↻ 時計回り' : '↺ 反時計回り';
    colorIndEl.innerHTML = `${COLOR_NAME[V.color]} <span style="background:${{ R: '#e5484d', Y: '#f2c200', G: '#2fb36d', B: '#3e7bfa' }[V.color]}"></span>`;
    tableMsgEl.textContent = ''; // 最新の出来事は下の履歴の一番上に表示
    const myTurnAny = V.phase !== 'over' && V.turn === me;
    turnBannerEl.className = myTurnAny ? (V.pending > 0 ? 'danger' : 'mine') : '';
    turnBannerEl.textContent = V.phase === 'over' ? '' : myTurnAny
      ? (V.pending > 0 ? `あなたの番！ +${V.pending} が来ています` : 'あなたの番です！')
      : `${seats[V.turn].name}の番${nxt === me ? '（次はあなた）' : ''}`;

    handEl.innerHTML = '';
    handEl.classList.toggle('mine-turn', myTurn);
    for (const c of hand) {
      const el = cardEl(c);
      if (playableIds.includes(c.id)) {
        el.classList.add('playable');
        el.addEventListener('click', () => act({ type: 'play', id: c.id }));
      }
      handEl.appendChild(el);
    }

    actionsEl.innerHTML = '';
    const button = (text, onClick, cls) => {
      const b = document.createElement('button');
      b.className = 'choice ' + (cls || '');
      b.textContent = text;
      b.addEventListener('click', onClick);
      actionsEl.appendChild(b);
      return b;
    };
    if (V.phase === 'color' && V.turn === me) {
      msgEl.textContent = '次の色を選んでください';
      for (const c of COLORS) {
        const b = document.createElement('button');
        b.className = 'color-btn ' + c;
        b.title = COLOR_NAME[c];
        b.addEventListener('click', () => act({ type: 'color', color: c }));
        actionsEl.appendChild(b);
      }
    } else if (myTurn && V.pending > 0) {
      msgEl.textContent = playableIds.length
        ? `ドロー2（+2）を出せば次の人に返せます（合計+${V.pending + 2}）。返さないなら${V.pending}枚引いておやすみ`
        : `返せるドロー2がありません。${V.pending}枚引いておやすみです`;
      button(`${V.pending}枚引く`, () => act({ type: 'draw' }), 'secondary');
    } else if (myTurn) {
      if (V.drawn) {
        msgEl.textContent = '引いたカードが出せます。出すかパスを選んでください';
        button('パス', () => act({ type: 'pass' }), 'secondary');
      } else {
        msgEl.textContent = playableIds.length ? '光っているカードを出すか、山札から1枚引いてください' : '出せるカードがありません。山札から1枚引いてください';
        button('山札から引く', () => act({ type: 'draw' }), 'secondary');
      }
      if (hand.length === 2 && !V.uno[me]) button('UNO!', () => act({ type: 'uno' }), 'uno');
      if (hand.length === 2 && V.uno[me]) msgEl.textContent = 'UNO宣言済み！最後の1枚を残してカードを出しましょう';
    } else if (V.phase === 'over') {
      msgEl.textContent = '';
      showResult();
      return;
    } else {
      msgEl.textContent = V.phase === 'color' ? `${seats[V.turn].name}が色を選んでいます…` : (hand.length === 2 ? '手札が2枚です。自分の番になったら、出す前に「UNO!」を押しましょう' : '');
    }
    if (overlay.dataset.kind === 'result') { overlay.dataset.kind = ''; hideOverlay(); }
  }

  function showResult() {
    const w = V.winner;
    const rows = V.hands.map((h, i) => `<tr><td>${esc(seats[i].name)}</td><td>残り${Array.isArray(h) ? h.length : h}枚</td><td>合計 ${V.scores[i]}点</td></tr>`).join('');
    const spectating = mode === 'spectate';
    const canAgain = mode === 'cpu' || isHost;
    overlay.dataset.kind = 'result';
    showOverlay(w === V.me ? 'あなたの勝ち！' : `${seats[w].name}の勝ち`, `ほかの人の残りカードから ${V.gained}点 を獲得` + (canAgain || spectating ? '' : '。ホストが次のゲームを始めるのを待っています'),
      spectating ? [] : canAgain ? [
        { label: '次のゲーム', primary: true, onClick: () => { overlay.dataset.kind = ''; hideOverlay(); startGame(); } },
        { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
      ] : [{ label: 'モード選択に戻る', primary: false, onClick: showModeSelect }],
      `<table class="result-table">${rows}</table>`);
  }

  // ---------- menus ----------
  function resetAll() {
    cleanupPeer();
    mode = null; isHost = false; myId = 'me'; seats = []; G = null; V = null; version++;
    overlay.dataset.kind = '';
    playersEl.innerHTML = ''; handEl.innerHTML = ''; actionsEl.innerHTML = ''; msgEl.textContent = '';
    discardEl.innerHTML = ''; drawPileEl.innerHTML = ''; drawCountEl.textContent = ''; dirEl.textContent = ''; colorIndEl.innerHTML = ''; tableMsgEl.textContent = '';
    orderEl.innerHTML = ''; turnBannerEl.textContent = ''; turnBannerEl.className = ''; logEl.innerHTML = ''; pendingEl.textContent = '';
    discardEl.appendChild(cardEl({ c: 'W', v: 'W' }, true));
    drawPileEl.appendChild(cardEl(null, true));
  }
  function showModeSelect() {
    resetAll();
    showOverlay('UNO', '色か数字を合わせてカードを出し、手札を一番に出し切ろう', [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ]);
  }
  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>手札は7枚。場のカードと<b>同じ色</b>か<b>同じ数字・記号</b>のカードを1枚出します。</li>
        <li>出せないときは山札から1枚引きます。引いたカードが出せればそのまま出してもOK。</li>
        <li><b>⊘ スキップ</b>：次の人を飛ばす／<b>⇄ リバース</b>：順番が逆回り（2人のときはスキップと同じ）。</li>
        <li><b>+2 ドロー2</b>：次の人は2枚引いて休み。ただし<b>ドロー2を持っていれば重ねて次の人に返せます</b>（+4、+6…と増えていき、返せなかった人がまとめて引いて休み）。</li>
        <li><b>★ ワイルド</b>：いつでも出せて、次の色を決められる／<b>+4 ワイルドドロー4</b>：色を決め、次の人は4枚引いて休み。</li>
        <li>手札が残り1枚になるカードを出す前に「UNO!」ボタンを押すこと。忘れると2枚引くペナルティ！</li>
        <li>一番に手札をなくした人の勝ち。ほかの人の残りカードが得点になります（数字はその数、記号は20点、ワイルドは50点）。</li>
      </ul>`);
  }
  function showCpuSetup() {
    const seg = [1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n === cpuCount ? 'on' : ''}">${n}人</button>`).join('');
    showOverlay('CPU戦', 'CPUの人数を選んでください', [
      { label: 'ゲーム開始', primary: true, onClick: () => {
        mode = 'cpu'; myId = 'me';
        seats = [{ id: 'me', name: 'あなた', cpu: false }];
        for (let i = 1; i <= cpuCount; i++) seats.push({ id: 'cpu' + i, name: 'CPU' + i, cpu: true });
        hideOverlay(); startGame();
      } },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<div class="seg">${seg}</div>`);
    overlayExtra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { cpuCount = +b.dataset.n; showCpuSetup(); }));
  }

  // ---------- online (PeerJS, ホストが進行) ----------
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
  const lobbyPlayers = () => seats.filter(s => !s.cpu);
  function renderLobby() {
    if (G) return;
    const humans = lobbyPlayers();
    if (onlineTotal < humans.length) onlineTotal = humans.length;
    for (const c of guests.values()) { try { c.send({ type: 'lobby', names: humans.map(s => s.name), total: onlineTotal }); } catch (e) {} }
    const seg = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === onlineTotal ? 'on' : ''}" ${n < Math.max(2, humans.length) ? 'disabled' : ''}>${n}人</button>`).join('');
    showOverlay('部屋を作りました', 'コードを伝えて参加してもらいましょう。人数が足りない分はCPUが入ります', [
      { label: 'ゲーム開始', primary: true, onClick: () => {
        let k = 1;
        seats = lobbyPlayers();
        while (seats.length < onlineTotal) seats.push({ id: 'cpu' + k, name: 'CPU' + k++, cpu: true });
        hideOverlay(); startGame();
      } },
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div>
        <div class="member-list">${humans.map(s => esc(s.name)).join('<br>')}</div>
        <div class="row" style="font-size:13px;color:#9aa3d6">合計人数 <div class="seg">${seg}</div></div>`);
    overlayExtra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { onlineTotal = +b.dataset.n; renderLobby(); }));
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
      if (seat >= 0 && !seats[seat].cpu && applyAction(seat, data.action || {})) afterChange();
    }
  }
  function onGuestLeft(id) {
    if (!guests.has(id)) return;
    guests.delete(id);
    const i = seats.findIndex(s => s.id === id);
    if (i < 0) return;
    if (!G) { seats.splice(i, 1); renderLobby(); return; }
    seats[i] = { id: 'cpu-' + id, name: seats[i].name + '(CPU)', cpu: true };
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
      if (!V) hideOverlay();
      V = data.view;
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
    const view = mode === 'spectate' && UnoPublic.validate(data);
    if (!view) return;
    seats = view.names.map(name => ({ name }));
    // 観戦では操作席がなく、既存の描画へは公開データから組み立てた表示値だけを渡す。
    V = {
      me: -1, n: seats.length, hands: view.handCounts, scores: view.scores,
      deck: view.deckCount, discard: [view.discard], turn: view.turn, dir: view.direction,
      phase: view.phase, color: view.color, pending: view.pending, winner: view.winner,
      gained: view.gained, logs: [], drawn: null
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
