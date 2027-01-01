(() => {
  // ---------- board geometry (15x15 grid, (row, col)) ----------
  const COLORS = [
    { name: '赤', hex: '#e5484d', light: '#f7b3b5' },
    { name: '緑', hex: '#2fb36d', light: '#a6e3c2' },
    { name: '黄', hex: '#eab300', light: '#f7e08a' },
    { name: '青', hex: '#3e7bfa', light: '#b0c8fd' }
  ];
  const N = 15;
  const OFFSETS = [0, 13, 26, 39];
  const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
  const LAST_TRACK = 50, FINISH = 56;

  // 赤のスタート(6,1)から時計回りに52マス
  const TRACK = [];
  const seg = (r0, c0, dr, dc, n) => { for (let i = 0; i < n; i++) TRACK.push([r0 + dr * i, c0 + dc * i]); };
  seg(6, 1, 0, 1, 5); seg(5, 6, -1, 0, 6); seg(0, 7, 0, 1, 2); seg(1, 8, 1, 0, 5);
  seg(6, 9, 0, 1, 6); seg(7, 14, 1, 0, 2); seg(8, 13, 0, -1, 5); seg(9, 8, 1, 0, 6);
  seg(14, 7, 0, -1, 2); seg(13, 6, -1, 0, 5); seg(8, 5, 0, -1, 6); seg(7, 0, -1, 0, 2);

  const HOME_COL = [
    [[7,1],[7,2],[7,3],[7,4],[7,5]],
    [[1,7],[2,7],[3,7],[4,7],[5,7]],
    [[7,13],[7,12],[7,11],[7,10],[7,9]],
    [[13,7],[12,7],[11,7],[10,7],[9,7]]
  ];
  const BASE_ORIGIN = [[0,0],[0,9],[9,9],[9,0]];
  const FINISH_SPOT = [[7.5,6.5],[6.5,7.5],[7.5,8.5],[8.5,7.5]];
  const PIPS = { 1:[4], 2:[0,8], 3:[0,4,8], 4:[0,2,6,8], 5:[0,2,4,6,8], 6:[0,2,3,5,6,8] };

  const boardEl = document.getElementById('board');
  const hudEl = document.getElementById('hud');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const banner = document.getElementById('banner');
  const backBtn = document.getElementById('back-btn');
  const diceEl = document.getElementById('dice');
  const rollBtn = document.getElementById('roll-btn');
  const turnSwatch = document.getElementById('turn-swatch');
  const turnText = document.getElementById('turn-text');
  const logEl = document.getElementById('log');

  // seats[i] = { kind: 'human' | 'cpu' | 'none', owner: 'local' | 'host' | peerId }
  let seats = [];
  let localKinds = ['human', 'cpu', 'cpu', 'cpu'];
  let mode = null;          // 'local' | 'online'
  let isHost = false;
  let myId = 'local';
  let G = null;             // ゲーム状態
  let inGame = false;
  let queue = [], busy = false;
  let gameToken = 0, stateVersion = 0, autoVersion = -1;
  let tokenEls = [], baseEls = [], pipEls = [], cardEls = [];
  let bannerTimer = null;

  // online
  let peer = null, conn = null, roomCode = null;
  const guests = new Map(); // peerId -> conn (host only)

  // ---------- helpers ----------
  const pct = v => (v / N * 100) + '%';
  function place(el, r, c, h, w) {
    el.style.top = pct(r); el.style.left = pct(c);
    el.style.height = pct(h); el.style.width = pct(w);
  }
  function later(fn, ms) {
    const tok = gameToken;
    setTimeout(() => { if (tok === gameToken) fn(); }, ms);
  }
  const absPos = (t, p) => (p + OFFSETS[t]) % 52;
  const activeSeats = () => seats.map((s, i) => i).filter(i => seats[i] && seats[i].kind !== 'none');
  const canControl = i => !!seats[i] && seats[i].kind === 'human' && seats[i].owner === myId;
  const isAuthority = () => mode === 'local' || isHost;

  function seatLabel(i) {
    const s = seats[i];
    if (!s || s.kind === 'none') return COLORS[i].name;
    if (s.kind === 'cpu') return COLORS[i].name + '（CPU）';
    if (mode === 'online') return COLORS[i].name + (s.owner === myId ? '（あなた）' : '（相手）');
    return COLORS[i].name;
  }

  // ---------- board DOM ----------
  function buildBoard() {
    boardEl.innerHTML = '';
    const startCells = OFFSETS.map(o => TRACK[o].join(','));
    const starCells = OFFSETS.map(o => TRACK[o + 8].join(','));
    TRACK.forEach(([r, c]) => {
      const sq = document.createElement('div');
      sq.className = 'sq';
      place(sq, r, c, 1, 1);
      const key = r + ',' + c;
      const si = startCells.indexOf(key);
      if (si >= 0) {
        // スタートマスには進行方向の矢印
        sq.style.background = COLORS[si].hex;
        sq.style.color = 'rgba(255,255,255,0.9)';
        sq.innerHTML = `<span style="display:inline-block;transform:rotate(${si * 90}deg)">➜</span>`;
      } else if (starCells.includes(key)) sq.textContent = '★';
      boardEl.appendChild(sq);
    });
    HOME_COL.forEach((cells, t) => cells.forEach(([r, c]) => {
      const sq = document.createElement('div');
      sq.className = 'sq';
      sq.style.background = COLORS[t].hex;
      place(sq, r, c, 1, 1);
      boardEl.appendChild(sq);
    }));
    baseEls = BASE_ORIGIN.map(([r0, c0], t) => {
      const base = document.createElement('div');
      base.className = 'base';
      base.style.background = COLORS[t].hex;
      place(base, r0, c0, 6, 6);
      boardEl.appendChild(base);
      const inner = document.createElement('div');
      inner.className = 'base-inner';
      place(inner, r0 + 1, c0 + 1, 4, 4);
      boardEl.appendChild(inner);
      for (let k = 0; k < 4; k++) {
        const spot = document.createElement('div');
        spot.className = 'spot';
        spot.style.background = COLORS[t].hex;
        spot.style.top = pct(r0 + 2 + (k >> 1) * 2);
        spot.style.left = pct(c0 + 2 + (k & 1) * 2);
        spot.style.width = pct(1.3); spot.style.height = pct(1.3);
        boardEl.appendChild(spot);
      }
      return base;
    });
    const center = document.createElement('div');
    center.id = 'center';
    place(center, 6, 6, 3, 3);
    center.style.background = `conic-gradient(from -45deg, ${COLORS[1].hex} 0 90deg, ${COLORS[2].hex} 90deg 180deg, ${COLORS[3].hex} 180deg 270deg, ${COLORS[0].hex} 270deg 360deg)`;
    boardEl.appendChild(center);

    tokenEls = [0, 1, 2, 3].map(t => [0, 1, 2, 3].map(idx => {
      const el = document.createElement('div');
      el.className = 'token';
      el.style.background = `radial-gradient(circle at 35% 30%, ${COLORS[t].light}, ${COLORS[t].hex} 60%)`;
      el.addEventListener('click', () => onTokenClick(t, idx));
      boardEl.appendChild(el);
      return el;
    }));

    diceEl.innerHTML = '';
    pipEls = [];
    for (let i = 0; i < 9; i++) {
      const p = document.createElement('div');
      p.className = 'pip';
      diceEl.appendChild(p);
      pipEls.push(p);
    }
    showDiceFace(6);
  }

  function tokenCell(t, idx, p) {
    if (p === -1) { const [r0, c0] = BASE_ORIGIN[t]; return [r0 + 2 + (idx >> 1) * 2, c0 + 2 + (idx & 1) * 2]; }
    if (p <= LAST_TRACK) { const [r, c] = TRACK[absPos(t, p)]; return [r + 0.5, c + 0.5]; }
    if (p < FINISH) { const [r, c] = HOME_COL[t][p - 51]; return [r + 0.5, c + 0.5]; }
    return FINISH_SPOT[t];
  }

  function layoutTokens() {
    const groups = new Map();
    for (let t = 0; t < 4; t++) {
      const on = G && seats[t] && seats[t].kind !== 'none';
      for (let idx = 0; idx < 4; idx++) {
        const el = tokenEls[t][idx];
        el.style.display = on ? '' : 'none';
        if (!on) continue;
        const pos = tokenCell(t, idx, G.tokens[t][idx]);
        const key = pos.join(',');
        if (!groups.has(key)) groups.set(key, { pos, list: [] });
        groups.get(key).list.push(el);
      }
    }
    for (const { pos: [r, c], list } of groups.values()) {
      const n = list.length;
      list.forEach((el, i) => {
        let dx = 0, dy = 0, sc = 1;
        if (n === 2) { dx = i ? 0.2 : -0.2; sc = 0.78; }
        else if (n > 2) {
          const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
          dx = Math.cos(ang) * 0.24; dy = Math.sin(ang) * 0.24; sc = 0.62;
        }
        el.style.top = pct(r + dy);
        el.style.left = pct(c + dx);
        el.style.setProperty('--s', sc);
      });
    }
  }

  function showDiceFace(v) {
    const on = PIPS[v] || [];
    pipEls.forEach((p, i) => p.classList.toggle('on', on.includes(i)));
  }

  function showBanner(text, ms = 1200) {
    banner.textContent = text;
    banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => banner.classList.remove('show'), ms);
  }
  const log = text => { logEl.textContent = text; };

  function buildHUD() {
    hudEl.innerHTML = '';
    cardEls = COLORS.map((col, i) => {
      const card = document.createElement('div');
      card.className = 'player-card';
      card.style.setProperty('--pc', col.hex);
      card.innerHTML = `<div class="swatch" style="background:${col.hex}"></div>
        <div class="player-info"><span class="player-name"></span><span class="player-score"></span></div>`;
      hudEl.appendChild(card);
      return card;
    });
  }

  function updateUI() {
    for (let i = 0; i < 4; i++) {
      const card = cardEls[i];
      const on = seats[i] && seats[i].kind !== 'none';
      card.classList.toggle('off', !on);
      card.classList.toggle('active', !!G && inGame && on && G.turn === i && G.phase !== 'over');
      card.querySelector('.player-name').textContent = on ? seatLabel(i) : COLORS[i].name + '（なし）';
      card.querySelector('.player-score').textContent = on && G ? `ゴール ${G.tokens[i].filter(p => p === FINISH).length}/4` : '-';
      baseEls[i].classList.toggle('active', !!G && inGame && G.turn === i && G.phase !== 'over');
    }
    const idle = !busy && queue.length === 0;
    const myRoll = !!G && inGame && idle && G.phase === 'roll' && canControl(G.turn);
    rollBtn.disabled = !myRoll;
    diceEl.classList.toggle('clickable', myRoll);
    diceEl.classList.toggle('idle', !!G && G.phase === 'roll' && !diceEl.classList.contains('rolling'));
    if (G && inGame) {
      turnSwatch.style.background = COLORS[G.turn].hex;
      diceEl.style.borderColor = COLORS[G.turn].hex;
      turnText.textContent = seatLabel(G.turn) + 'の番';
    } else {
      turnSwatch.style.background = 'transparent';
      turnText.textContent = '-';
    }
    const movable = (G && inGame && idle && G.phase === 'move' && canControl(G.turn)) ? movableTokens(G.turn, G.dice) : [];
    for (let t = 0; t < 4; t++) for (let idx = 0; idx < 4; idx++) {
      tokenEls[t][idx].classList.toggle('movable', t === G?.turn && movable.includes(idx));
    }
  }

  // ---------- rules ----------
  function movableTokens(t, d) {
    const res = [];
    G.tokens[t].forEach((p, idx) => {
      if (p === -1) { if (d === 6) res.push(idx); }
      else if (p < FINISH && p + d <= FINISH) res.push(idx);
    });
    return res;
  }

  function opponentsAt(t, a) {
    const res = [];
    for (const o of activeSeats()) {
      if (o === t) continue;
      G.tokens[o].forEach((q, idx) => { if (q >= 0 && q <= LAST_TRACK && absPos(o, q) === a) res.push([o, idx]); });
    }
    return res;
  }

  function nextTurn() {
    const act = activeSeats();
    const pos = act.indexOf(G.turn);
    G.turn = act[(pos + 1) % act.length];
    G.phase = 'roll';
    G.sixCount = 0;
  }

  // ---------- event engine ----------
  // 全端末で同じイベント列を同じ順に適用するため、結果は決定的になる
  function applyEvent(ev, done) {
    stateVersion++;
    const t = G.turn;
    const name = seatLabel(t);
    if (ev.type === 'roll') {
      G.phase = 'rolling';
      updateUI();
      diceEl.classList.add('rolling');
      diceEl.classList.remove('idle');
      const spin = setInterval(() => showDiceFace(1 + Math.floor(Math.random() * 6)), 70);
      later(() => {
        clearInterval(spin);
        diceEl.classList.remove('rolling');
        const v = ev.value;
        G.dice = v;
        showDiceFace(v);
        if (v === 6) G.sixCount++;
        if (G.sixCount >= 3) {
          log(`${name}：6が3回続いたので手番終了`);
          showBanner('6が3回連続！手番終了');
          later(() => { nextTurn(); done(); }, 1600);
          return;
        }
        const moves = movableTokens(t, v);
        if (moves.length === 0) {
          log(`${name}：${v}　動かせるコマがありません`);
          later(() => {
            if (v === 6) G.phase = 'roll'; else nextTurn();
            done();
          }, 1500);
          return;
        }
        G.phase = 'move';
        log(`${name}：${v}　動かすコマを選んでください`);
        done();
      }, 550);
      setTimeout(() => clearInterval(spin), 700);
      return;
    }

    if (ev.type === 'move') {
      G.phase = 'moving';
      updateUI();
      const d = G.dice;
      const from = G.tokens[t][ev.idx];
      const to = from === -1 ? 0 : from + d;
      const steps = [];
      if (from === -1) steps.push(0);
      else for (let p = from + 1; p <= to; p++) steps.push(p);
      const el = tokenEls[t][ev.idx];
      el.classList.add('moving');
      let i = 0;
      const step = () => {
        G.tokens[t][ev.idx] = steps[i++];
        layoutTokens();
        if (i < steps.length) { later(step, 230); return; }
        later(() => finishMove(t, ev.idx, from, to, d, el, done), 170);
      };
      step();
    }
  }

  function finishMove(t, idx, from, to, d, el, done) {
    el.classList.remove('moving');
    const name = seatLabel(t);
    let captured = false;
    if (to <= LAST_TRACK && !SAFE.has(absPos(t, to))) {
      const victims = opponentsAt(t, absPos(t, to));
      if (victims.length) {
        captured = true;
        for (const [o, vi] of victims) G.tokens[o][vi] = -1;
        const vName = COLORS[victims[0][0]].name;
        showBanner(`${COLORS[t].name}が${vName}のコマを取った！`);
        log(`${name}が${vName}のコマを振り出しに戻しました`);
      }
    }
    const goal = to === FINISH;
    if (goal) { showBanner(`${COLORS[t].name}のコマがゴール！`); log(`${name}のコマがゴールしました`); }
    layoutTokens();
    if (G.tokens[t].every(p => p === FINISH)) {
      G.phase = 'over';
      G.winner = t;
      later(() => { done(); endGame(); }, 1100);
      return;
    }
    if (d === 6 || captured || goal) {
      if (d !== 6) G.sixCount = 0;
      G.phase = 'roll';
      if (!captured && !goal) log(`${name}：6が出たのでもう一度振れます`);
      else log(logEl.textContent + '　もう一度振れます');
    } else {
      nextTurn();
    }
    later(done, 250);
  }

  function processQueue() {
    while (!busy && queue.length) {
      const item = queue.shift();
      let ev = item.ev;
      if (item.action) ev = validate(item.action, item.from);
      if (!ev) continue;
      if (isAuthority()) HubUndo.push(undoId(G.turn), item.from === 'sys'); // 一手戻る用に、この手の前の状態を記録
      if (mode === 'online' && isHost) broadcast({ type: 'ev', ev });
      busy = true;
      const tok = gameToken;
      applyEvent(ev, () => {
        if (tok !== gameToken) return;
        busy = false;
        afterChange();
        processQueue();
      });
    }
    updateUI();
  }

  function validate(action, from) {
    if (!G || G.phase === 'over') return null;
    const s = seats[G.turn];
    if (from !== 'sys' && !(s.kind === 'human' && s.owner === from)) return null;
    if (action.type === 'roll' && G.phase === 'roll') return { type: 'roll', value: 1 + Math.floor(Math.random() * 6) };
    if (action.type === 'move' && G.phase === 'move' && movableTokens(G.turn, G.dice).includes(action.idx)) return { type: 'move', idx: action.idx };
    return null;
  }

  function dispatch(action, from = myId) {
    if (mode === 'online' && !isHost) {
      if (conn) conn.send({ type: 'act', action });
      return;
    }
    queue.push({ action, from });
    processQueue();
  }

  // CPUの手番・選択肢が1つしかない場合の自動操作は権限を持つ端末（ローカル/ホスト）だけが行う
  function afterChange() {
    updateUI();
    if (!isAuthority() || !G || G.phase === 'over' || busy) return;
    if (autoVersion === stateVersion) return;
    const t = G.turn, s = seats[t], v = stateVersion;
    if (G.phase === 'roll' && s.kind === 'cpu') {
      autoVersion = v;
      later(() => { if (stateVersion === v) dispatch({ type: 'roll' }, 'sys'); }, 1100);
    } else if (G.phase === 'move') {
      const moves = movableTokens(t, G.dice);
      const positions = new Set(moves.map(i => G.tokens[t][i]));
      if (s.kind === 'cpu') {
        autoVersion = v;
        later(() => { if (stateVersion === v) dispatch({ type: 'move', idx: cpuChoose(t, G.dice, moves) }, 'sys'); }, 1000);
      } else if (positions.size === 1) {
        autoVersion = v;
        later(() => { if (stateVersion === v) dispatch({ type: 'move', idx: moves[0] }, 'sys'); }, 900);
      }
    }
  }

  // ---------- CPU ----------
  function threat(t, a) {
    let n = 0;
    for (const o of activeSeats()) {
      if (o === t) continue;
      for (const q of G.tokens[o]) {
        if (q < 0 || q > LAST_TRACK) continue;
        const dist = (a - absPos(o, q) + 52) % 52;
        if (dist >= 1 && dist <= 6 && q + dist <= LAST_TRACK) n++;
      }
    }
    return n;
  }

  function cpuChoose(t, d, moves) {
    let best = moves[0], bestScore = -Infinity;
    for (const idx of moves) {
      const p = G.tokens[t][idx];
      const to = p === -1 ? 0 : p + d;
      let s = 0;
      if (p === -1) s += 60;
      if (to === FINISH) s += 90;
      else if (to > LAST_TRACK && p <= LAST_TRACK) s += 55;
      if (to <= LAST_TRACK) {
        const a = absPos(t, to);
        if (SAFE.has(a)) s += 25;
        else {
          const victims = opponentsAt(t, a);
          if (victims.length) s += 100 + victims.reduce((sum, [o, vi]) => sum + G.tokens[o][vi], 0);
          s -= threat(t, a) * 45;
        }
      }
      if (p >= 0 && p <= LAST_TRACK && !SAFE.has(absPos(t, p))) s += threat(t, absPos(t, p)) * 35;
      s += Math.max(p, 0) * 0.3 + Math.random() * 4;
      if (s > bestScore) { bestScore = s; best = idx; }
    }
    return best;
  }

  // ---------- input ----------
  function onTokenClick(t, idx) {
    if (!G || !inGame || busy || G.phase !== 'move' || t !== G.turn || !canControl(t)) return;
    if (!movableTokens(t, G.dice).includes(idx)) return;
    dispatch({ type: 'move', idx });
  }
  function onRoll() {
    if (!G || !inGame || G.phase !== 'roll' || !canControl(G.turn) || busy) return;
    dispatch({ type: 'roll' });
  }
  rollBtn.addEventListener('click', onRoll);
  diceEl.addEventListener('click', onRoll);
  window.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && inGame && !overlay.classList.contains('show')) {
      e.preventDefault();
      onRoll();
    }
  });

  // ---------- game lifecycle ----------
  function resetRuntime() {
    gameToken++;
    queue = [];
    busy = false;
    autoVersion = -1;
    diceEl.classList.remove('rolling');
  }

  function startGame(newSeats) {
    resetRuntime(); HubUndo.reset();
    seats = newSeats.map(s => ({ ...s }));
    const act = activeSeats();
    G = {
      tokens: [0, 1, 2, 3].map(() => [-1, -1, -1, -1]),
      turn: act[0],
      phase: 'roll',
      dice: null,
      sixCount: 0,
      winner: null
    };
    inGame = true;
    hideOverlay();
    layoutTokens();
    showDiceFace(6);
    log('6を出すとコマを出発させられます');
    afterChange();
  }

  function endGame() {
    inGame = false;
    updateUI();
    const w = G.winner;
    let title;
    if (mode === 'online') title = canControl(w) ? 'あなたの勝ち！' : `${COLORS[w].name}の勝ち`;
    else if (seats[w].kind === 'cpu' && activeSeats().some(i => seats[i].kind === 'human')) title = `${COLORS[w].name}（CPU）の勝ち`;
    else title = `${COLORS[w].name}の勝ち！`;
    const score = i => G.tokens[i].filter(p => p === FINISH).length * 100 + G.tokens[i].reduce((s, p) => s + Math.max(p, 0), 0);
    const ranking = activeSeats().sort((a, b) => score(b) - score(a));
    const rankHtml = '<div class="rank">' + ranking.map((i, k) =>
      `${k + 1}位　<span style="color:${COLORS[i].hex};font-weight:700">●</span> ${seatLabel(i)}　ゴール ${G.tokens[i].filter(p => p === FINISH).length}/4`
    ).join('<br>') + '</div>';
    let buttons;
    if (mode === 'online' && isHost) {
      buttons = [
        { label: 'もう一度', primary: true, onClick: hostStartGame },
        { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
      ];
    } else if (mode === 'online') {
      buttons = [{ label: 'モード選択に戻る', primary: false, onClick: showModeSelect }];
    } else {
      buttons = [
        { label: 'もう一度', primary: true, onClick: () => startGame(seats) },
        { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
      ];
    }
    showOverlay(title, mode === 'online' && !isHost ? 'ホストが「もう一度」を押すと再戦が始まります' : '', buttons, rankHtml);
  }

  // ---------- overlay screens ----------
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

  function showModeSelect() {
    cleanupPeer();
    resetRuntime();
    mode = null;
    isHost = false;
    myId = 'local';
    inGame = false;
    G = { tokens: [0, 1, 2, 3].map(() => [-1, -1, -1, -1]), turn: 0, phase: 'roll', dice: null, sixCount: 0 };
    seats = [0, 1, 2, 3].map(() => ({ kind: 'human', owner: 'local' }));
    layoutTokens();
    updateUI();
    log('');
    showOverlay('ルドー', '2〜4人で遊ぶすごろく風ボードゲーム', [
      { label: 'ローカル対戦（人 / CPU）', primary: true, onClick: showLocalSetup },
      { label: 'オンライン対戦（別の端末）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ]);
  }

  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>各プレイヤーは4つのコマを持ち、全部をゴール（中央）に入れたら勝ち。</li>
        <li>6を出すとコマを陣地からスタートマスへ出せます。</li>
        <li>コマは盤を時計回りに1周し、自分の色の通路を通って中央へ向かいます。ゴールにはぴったりの目が必要です。</li>
        <li>6が出たらもう一度振れます。ただし3回連続で6だと手番終了。</li>
        <li>相手のコマと同じマスに止まると、そのコマを陣地に戻せます（★マスと各色のスタートマスは安全地帯）。</li>
        <li>相手のコマを取ったとき・ゴールしたときももう一度振れます。</li>
        <li>サイコロはボタン・サイコロ本体のクリック・スペースキーで振れます。</li>
      </ul>`);
  }

  function seatRowsHtml(renderRight) {
    return COLORS.map((col, i) => `
      <div class="seat-row">
        <span class="seat-name"><span class="swatch" style="background:${col.hex}"></span>${col.name}</span>
        ${renderRight(i)}
      </div>`).join('');
  }
  function segHtml(i, current, options) {
    return `<div class="seg">${options.map(([kind, label]) =>
      `<button data-seat="${i}" data-kind="${kind}" class="${current === kind ? 'on' : ''}">${label}</button>`).join('')}</div>`;
  }

  function showLocalSetup() {
    const count = localKinds.filter(k => k !== 'none').length;
    showOverlay('ローカル対戦', '各色を誰が操作するか選んでください（2色以上）', [
      { label: 'ゲーム開始', primary: true, disabled: count < 2, onClick: () => {
        mode = 'local'; myId = 'local'; isHost = false;
        startGame(localKinds.map(kind => ({ kind, owner: 'local' })));
      } },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], seatRowsHtml(i => segHtml(i, localKinds[i], [['human', '人'], ['cpu', 'CPU'], ['none', 'なし']])));
    overlayExtra.querySelectorAll('[data-seat]').forEach(btn => btn.addEventListener('click', () => {
      localKinds[+btn.dataset.seat] = btn.dataset.kind;
      showLocalSetup();
    }));
  }

  // ---------- online multiplayer (WebRTC via PeerJS, ホストが進行を管理) ----------
  function cleanupPeer() {
    for (const c of guests.values()) { try { c.close(); } catch (e) {} }
    guests.clear();
    if (conn) { try { conn.close(); } catch (e) {} conn = null; }
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
  }

  function broadcast(msg) {
    for (const c of guests.values()) { try { c.send(msg); } catch (e) {} }
  }

  function randomCode(len = 1) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 見分けにくい文字は除外
    let s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function showOnlineMenu() {
    showOverlay('オンライン対戦', 'インターネット経由で最大4人まで対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: showJoinRoom },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ]);
  }

  function errorOverlay(text, retry) {
    const buttons = [];
    if (retry) buttons.push({ label: 'もう一度', primary: true, onClick: retry });
    buttons.push({ label: 'モード選択に戻る', primary: !retry, onClick: showModeSelect });
    showOverlay('接続エラー', text, buttons);
  }

  // --- host ---
  const GUEST_SEAT_ORDER = [2, 1, 3]; // 2人なら向かい合わせになるように

  function hostRoom() {
    cleanupPeer();
    mode = 'online';
    isHost = true;
    myId = 'host';
    inGame = false;
    roomCode = randomCode();
    seats = [{ kind: 'human', owner: 'host' }, { kind: 'none', owner: null }, { kind: 'none', owner: null }, { kind: 'none', owner: null }];
    showOverlay('オンライン対戦', '部屋を準備しています…', [
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ]);
    peer = new Peer('ludo-room-' + roomCode);
    // 1文字コードは他の部屋と重なることがあるので、使用中なら別の文字で作り直す
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && (window.__roomRetry = (window.__roomRetry || 0) + 1) <= 20) setTimeout(() => hostRoom(), 0); });
    peer.on('open', () => { window.__roomRetry = 0; });
    peer.on('open', renderHostLobby);
    peer.on('connection', (c) => {
      c.on('open', () => {
        const seat = GUEST_SEAT_ORDER.find(i => !(seats[i].kind === 'human' && seats[i].owner));
        if (inGame || seat === undefined) {
          c.send({ type: 'full' });
          setTimeout(() => { try { c.close(); } catch (e) {} }, 300);
          return;
        }
        guests.set(c.peer, c);
        seats[seat] = { kind: 'human', owner: c.peer };
        c.on('data', d => onHostData(c, d));
        c.on('close', () => onGuestLeft(c.peer));
        c.on('error', () => onGuestLeft(c.peer));
        renderHostLobby();
      });
    });
    peer.on('error', () => {
      if (!inGame) errorOverlay('部屋を作成できませんでした。もう一度お試しください。', hostRoom);
    });
  }

  function renderHostLobby() {
    if (inGame || !isHost) return;
    broadcast({ type: 'lobby', seats });
    const count = activeSeats().length;
    const right = i => {
      const s = seats[i];
      if (i === 0) return '<span class="seat-label">あなた（ホスト）</span>';
      if (s.kind === 'human' && s.owner) return '<span class="seat-label">参加者（接続済み）</span>';
      return segHtml(i, s.kind, [['cpu', 'CPU'], ['none', 'なし']]);
    };
    showOverlay('部屋を作りました', 'コードを相手に伝えてください。参加者がそろったら開始します', [
      { label: 'ゲーム開始', primary: true, disabled: count < 2, onClick: hostStartGame },
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div>
        <button id="copy-code-btn" class="choice secondary">コードをコピー</button>
        <div id="conn-status">参加者 ${guests.size}/3 人</div>
        ${seatRowsHtml(right)}`);
    const copyBtn = document.getElementById('copy-code-btn');
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(roomCode).then(() => {
        copyBtn.textContent = 'コピーしました！';
        setTimeout(() => { copyBtn.textContent = 'コードをコピー'; }, 1500);
      });
    });
    overlayExtra.querySelectorAll('[data-seat]').forEach(btn => btn.addEventListener('click', () => {
      seats[+btn.dataset.seat] = { kind: btn.dataset.kind, owner: null };
      renderHostLobby();
    }));
  }

  function hostStartGame() {
    if (activeSeats().length < 2) return;
    broadcast({ type: 'start', seats });
    startGame(seats);
  }

  function onHostData(c, data) {
    if (HubUndo.handle(data, c.peer)) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'act' && inGame && data.action) {
      queue.push({ action: data.action, from: c.peer });
      processQueue();
    }
  }

  function onGuestLeft(id) {
    if (!guests.has(id)) return;
    guests.delete(id);
    const i = seats.findIndex(s => s.owner === id);
    if (i < 0) return;
    if (inGame) {
      seats[i] = { kind: 'cpu', owner: null };
      broadcast({ type: 'seats', seats });
      showBanner(`${COLORS[i].name}が切断したためCPUが代わります`, 2000);
      autoVersion = -1;
      afterChange();
    } else if (G && G.phase === 'over') {
      seats[i] = { kind: 'cpu', owner: null };
      broadcast({ type: 'seats', seats });
    } else {
      seats[i] = { kind: 'none', owner: null };
      renderHostLobby();
    }
  }

  // --- guest ---
  function showJoinRoom() {
    cleanupPeer();
    showOverlay('部屋に入る', 'ホストから伝えられた1文字のコードを入力してください', [
      { label: '接続する', primary: true, onClick: joinRoom },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<input id="code-input" maxlength="1" placeholder="例: A" autocomplete="off" />`);
    const input = document.getElementById('code-input');
    input.focus();
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
  }

  function joinRoom() {
    const input = document.getElementById('code-input');
    const code = input ? input.value.trim().toUpperCase() : '';
    if (!code) return;
    cleanupPeer();
    mode = 'online';
    isHost = false;
    inGame = false;
    showOverlay('接続中…', 'ホストの部屋に接続しています', [
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ]);
    peer = new Peer();
    peer.on('open', (id) => {
      myId = id;
      conn = peer.connect('ludo-room-' + code, { reliable: true });
      conn.on('data', onGuestData);
      conn.on('close', onHostLost);
      conn.on('error', () => errorOverlay('コードが正しいか、ホストが待機しているか確認してください。', showJoinRoom));
    });
    peer.on('error', () => {
      if (!inGame) errorOverlay('コードが正しいか、ホストが待機しているか確認してください。', showJoinRoom);
    });
  }

  function onGuestData(data) {
    if (HubUndo.handle(data, null)) return;
    if (data && data.type === 'hk-state') { if (!inGame) return; resetRuntime(); G = data.G; stateVersion++; layoutTokens(); showDiceFace(G.dice || 6); updateUI(); return; }
    if (!data || typeof data !== 'object') return;
    if (data.type === 'lobby') {
      seats = data.seats;
      if (inGame) return;
      updateUI();
      const right = i => {
        const s = seats[i];
        let label = 'なし';
        if (s.kind === 'cpu') label = 'CPU';
        else if (s.kind === 'human') label = s.owner === myId ? 'あなた' : (s.owner === 'host' ? 'ホスト' : '参加者');
        return `<span class="seat-label">${label}</span>`;
      };
      const mine = seats.findIndex(s => s.owner === myId);
      showOverlay('参加しました', `あなたは${mine >= 0 ? COLORS[mine].name : '?'}です。ホストの開始を待っています…`, [
        { label: '退出する', primary: false, onClick: showModeSelect }
      ], seatRowsHtml(right));
    } else if (data.type === 'start') {
      startGame(data.seats);
    } else if (data.type === 'ev') {
      if (!inGame) return;
      queue.push({ ev: data.ev });
      processQueue();
    } else if (data.type === 'seats') {
      seats = data.seats;
      updateUI();
    } else if (data.type === 'full') {
      errorOverlay('この部屋は満員か、すでにゲームが始まっています。', null);
      cleanupPeer();
    }
  }

  function onHostLost() {
    if (mode !== 'online' || isHost) return;
    inGame = false;
    resetRuntime();
    updateUI();
    showOverlay('ホストとの接続が切れました', '通信が切れてしまいました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }

  backBtn.addEventListener('click', showModeSelect);
  window.addEventListener('beforeunload', cleanupPeer);

  buildHUD();
  buildBoard();
  showModeSelect();
  // 一手戻る（common.js）：席ごとのid（同じ画面なら席番号、オンラインなら持ち主）
  function undoId(i) { const s = seats[i]; if (!s || s.kind !== 'human') return 'cpu' + i; return mode === 'online' ? s.owner : 'seat' + i; }
  HubUndo.setup({
    get: () => (inGame ? G : null),
    set: s => { resetRuntime(); G = s; stateVersion++; },
    refresh: () => {
      layoutTokens(); showDiceFace(G.dice || 6); updateUI();
      if (mode === 'online' && isHost) broadcast({ type: 'hk-state', G });
      log(`${seatLabel(G.turn)}の番から再開します`);
      afterChange();
    },
    mode: () => mode, isHost: () => isHost, myId: () => (mode === 'online' ? myId : 'seat0'),
    active: () => inGame && G && G.phase !== 'over',
    people: () => seats.map((s, i) => ({ id: undoId(i), name: seatLabel(i), cpu: s.kind !== 'human' })).filter((p, i) => seats[i].kind !== 'none'),
    sendToHost: m => { if (conn) { try { conn.send(m); } catch (e) {} } },
    sendTo: (id, m) => { const c = guests.get(id); if (c) { try { c.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: () => hostRoom(), join: (n, c) => { showJoinRoom(); const i = document.getElementById('code-input'); if (i) i.value = c; joinRoom(); } });
})();
