(() => {
  // ---------- cards ----------
  // カードIDは「スート+ランク」（例: S7, H13）。A=1, J=11, Q=12, K=13
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const PASS_LIMIT = 3;
  const rankOf = id => +id.slice(1);
  const suitOf = id => id[0];
  const label = r => RANK_LABEL[r] || String(r);
  const isRed = s => s === 'H' || s === 'D';

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const sortHand = h => h.sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

  // ---------- DOM ----------
  const $ = id => document.getElementById(id);
  const playersEl = $('players'), tableEl = $('table'), handEl = $('hand'), actionsEl = $('actions'), msgEl = $('msg');
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayText = $('overlay-text');
  const overlayExtra = $('overlay-extra'), overlayButtons = $('overlay-buttons');
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const cardText = id => SUIT_MARK[suitOf(id)] + label(rankOf(id));
  function cardEl(id) {
    const el = document.createElement('div');
    const s = suitOf(id);
    el.className = 'pc' + (isRed(s) ? ' red' : '');
    el.innerHTML = `<span class="rk">${label(rankOf(id))}</span><span class="st1">${SUIT_MARK[s]}</span><span class="big">${SUIT_MARK[s]}</span>`;
    return el;
  }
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
  let G = null, V = null;
  let cpuCount = 3;
  let onlineTotal = 4;
  let version = 0;
  let publicSequence = 0;
  let lastPlaced = null;
  let peer = null, conn = null, roomCode = null;
  const guests = new Map();

  const isAuthority = () => mode === 'cpu' || isHost;
  const mySeat = () => seats.findIndex(s => s.id === myId);
  const admission = () => HubParty.info?.admission || null;
  const roomPrefix = () => admission() ? 'sevens2-room-' : 'sevens-room-';

  // ---------- engine (ローカル/ホストのみ) ----------
  function startGame() {
    const n = seats.length;
    const deck = [];
    for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push(s + r);
    shuffle(deck);
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((c, i) => hands[i % n].push(c));
    const first = hands.findIndex(h => h.includes('D7'));
    // 7は最初から場に並べる
    const board = {};
    for (const s of SUITS) board[s] = { lo: 7, hi: 7 };
    const placed = SUITS.map(s => s + 7);
    hands.forEach((h, i) => { hands[i] = sortHand(h.filter(c => rankOf(c) !== 7)); });
    G = {
      n, hands, board, placed, burst: [],
      passes: Array(n).fill(PASS_LIMIT),
      finished: [],          // 上がった順
      out: [],               // パス超過で脱落した順
      turn: first,
      phase: 'play',
      last: null,
      log: `${seats[first].name}が♦7を持っていたので最初の番です`
    };
    // 7しか持っていなかった人はその時点で上がり
    for (let i = 0; i < n; i++) if (!G.hands[i].length) G.finished.push(i);
    if (!isActive(G.turn)) G.turn = nextActive(G.turn);
    afterChange();
  }

  const isActive = i => G.hands[i].length > 0 && !G.out.includes(i);
  function nextActive(from) {
    for (let k = 1; k <= G.n; k++) { const i = (from + k) % G.n; if (isActive(i)) return i; }
    return -1;
  }
  function playable(board, hand) {
    return hand.filter(c => { const b = board[suitOf(c)], r = rankOf(c); return r === b.lo - 1 || r === b.hi + 1; });
  }
  function place(c) {
    G.placed.push(c);
    recomputeEnds();
  }

  function checkEnd() {
    const left = [...Array(G.n).keys()].filter(isActive);
    if (left.length <= 1) {
      if (left.length === 1) G.finished.push(left[0]);
      G.phase = 'over';
      return true;
    }
    return false;
  }

  function doPlay(p, c) {
    if (G.phase !== 'play' || G.turn !== p || !G.hands[p].includes(c)) return false;
    if (!playable(G.board, [c]).length) return false;
    G.hands[p] = G.hands[p].filter(x => x !== c);
    place(c);
    G.last = c;
    G.log = `${seats[p].name}：${cardText(c)}`;
    if (!G.hands[p].length) {
      G.finished.push(p);
      G.log += `　${seats[p].name}が上がり！`;
    }
    if (!checkEnd()) G.turn = nextActive(p);
    return true;
  }

  function doPass(p) {
    if (G.phase !== 'play' || G.turn !== p) return false;
    G.last = null;
    if (G.passes[p] <= 0) {
      // パスの回数を使い切っていたら脱落。手札はすべて場に置く
      G.out.push(p);
      G.burst.push(...G.hands[p]);
      for (const c of G.hands[p]) place(c);
      G.hands[p] = [];
      G.log = `${seats[p].name}はパスの上限を超えたので脱落`;
    } else {
      G.passes[p]--;
      G.log = `${seats[p].name}：パス（残り${G.passes[p]}回）`;
    }
    if (!checkEnd()) G.turn = nextActive(p);
    return true;
  }

  // 脱落者のカードは7から離れた位置にも置かれるので、場の端は7から連続して埋まっている範囲で判断する
  function recomputeEnds() {
    for (const s of SUITS) {
      let lo = 7, hi = 7;
      while (lo > 1 && G.placed.includes(s + (lo - 1))) lo--;
      while (hi < 13 && G.placed.includes(s + (hi + 1))) hi++;
      G.board[s] = { lo, hi };
    }
  }

  function ranking() {
    return [...G.finished, ...G.out.slice().reverse()];
  }

  // ---------- CPU ----------
  function cpuDecide(i) {
    const hand = G.hands[i];
    const opts = playable(G.board, hand);
    if (!opts.length) return null;
    const score = c => {
      const s = suitOf(c), r = rankOf(c);
      const dir = r < 7 ? -1 : 1;
      let mine = 0, others = 0;
      for (let x = r + dir; x >= 1 && x <= 13; x += dir) {
        if (hand.includes(s + x)) mine++; else if (!G.placed.includes(s + x)) others++;
      }
      return mine * 2 - others * 0.4 + Math.random() * 0.6;
    };
    opts.sort((a, b) => score(b) - score(a));
    // 自分に得がないカードしかなければ、パスが残っているうちは出し渋ることがある
    if (G.passes[i] >= PASS_LIMIT && score(opts[0]) < -1.5 && Math.random() < 0.3) return null;
    return opts[0];
  }
  function cpuStep(v) {
    if (v !== version || !G || G.phase !== 'play') return;
    const i = G.turn;
    if (!seats[i] || !seats[i].cpu) return;
    const c = cpuDecide(i);
    if (c ? doPlay(i, c) : doPass(i)) afterChange();
  }

  // ---------- sync / actions ----------
  function viewFor(seatIdx) {
    if (!G) return null;
    return { ...G, hands: G.hands.map((h, i) => i === seatIdx ? h : h.length), me: seatIdx };
  }
  function afterChange() {
    version++;
    if (isHost) {
      for (const [id, c] of guests) {
        try { c.send({ type: 'sync', seats, view: viewFor(seats.findIndex(s => s.id === id)) }); } catch (e) {}
      }
    }
    if (isHost && G && HubParty.info?.gameHost) {
      const publicView = ClassicCardPublic.sevens.project(G, seats);
      if (publicView) HubParty.publishPublic(publicView, ++publicSequence);
    }
    V = viewFor(mySeat());
    render();
    if (!isAuthority() || !G || G.phase !== 'play') return;
    if (seats[G.turn] && seats[G.turn].cpu) { const v = version; setTimeout(() => cpuStep(v), 1300); }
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
    if (a.type === 'play') return doPlay(seat, a.card);
    if (a.type === 'pass') return doPass(seat);
    return false;
  }

  // ---------- rendering ----------
  function render() {
    if (!V) return;
    const me = V.me;
    playersEl.innerHTML = '';
    for (let i = 0; i < V.n; i++) {
      const cnt = Array.isArray(V.hands[i]) ? V.hands[i].length : V.hands[i];
      const fin = V.finished.indexOf(i), out = V.out.includes(i);
      const chip = document.createElement('div');
      chip.className = 'pchip' + (i === me ? ' me' : '') + (V.phase === 'play' && V.turn === i ? ' active' : '') + (fin >= 0 || out ? ' done' : '');
      const st = fin >= 0 ? `${fin + 1}位` : out ? '脱落' : '';
      chip.innerHTML = `<div class="nm">${esc(seats[i].name)}${i === me && mode === 'online' ? '（あなた）' : ''}</div>
        <div class="sub"><span class="pass">パス${V.passes[i]}</span><span class="st">${st}</span><span class="cnt">${cnt}枚</span></div>`;
      playersEl.appendChild(chip);
    }

    // board
    const hand = Array.isArray(V.hands[me]) ? V.hands[me] : [];
    const myTurn = V.phase === 'play' && V.turn === me;
    const canPlay = myTurn ? playable(V.board, hand) : [];
    const fresh = V.last && V.last !== lastPlaced ? V.last : null;
    lastPlaced = V.last;
    tableEl.innerHTML = '';
    for (const s of SUITS) {
      for (let r = 1; r <= 13; r++) {
        const id = s + r;
        const d = document.createElement('div');
        const on = V.placed.includes(id);
        d.className = 'slot' + (on ? ' on' + (isRed(s) ? ' red' : '') + (V.burst.includes(id) ? ' burst' : '') + (id === fresh ? ' fresh' : '') : '');
        if (!on && canPlay.includes(id)) d.classList.add('next');
        d.innerHTML = on ? `<span>${label(r)}</span><span>${SUIT_MARK[s]}</span>` : `<span>${label(r)}</span>`;
        tableEl.appendChild(d);
      }
    }

    // hand
    handEl.innerHTML = '';
    handEl.classList.toggle('dim', myTurn);
    for (const c of hand) {
      const el = cardEl(c);
      if (canPlay.includes(c)) {
        el.classList.add('playable');
        el.addEventListener('click', () => act({ type: 'play', card: c }));
      }
      handEl.appendChild(el);
    }

    actionsEl.innerHTML = '';
    if (myTurn) {
      const b = document.createElement('button');
      b.className = 'choice secondary';
      b.textContent = V.passes[me] > 0 ? `パス（残り${V.passes[me]}回）` : 'パス（脱落になります）';
      b.addEventListener('click', () => {
        if (V.passes[me] <= 0 && !confirm('パスの残りがありません。パスすると脱落します。よろしいですか？')) return;
        act({ type: 'pass' });
      });
      actionsEl.appendChild(b);
      msgEl.textContent = canPlay.length ? '光っているカードを出せます。出さずにパスもできます' : '出せるカードがありません。パスしてください';
    } else if (V.phase === 'play') {
      msgEl.textContent = (V.log ? V.log + '　／　' : '') + `${seats[V.turn].name}の番です`;
    } else {
      msgEl.textContent = V.log || '';
    }
    if (V.phase === 'over') showResult(); else if (overlay.dataset.kind === 'result') { overlay.dataset.kind = ''; hideOverlay(); }
  }

  function showResult() {
    const order = [...V.finished, ...V.out.slice().reverse()];
    const rows = order.map((seat, k) =>
      `<tr><td>${k + 1}位</td><td>${esc(seats[seat].name)}</td><td class="t">${V.out.includes(seat) ? '脱落' : ''}</td></tr>`).join('');
    const spectating = mode === 'spectate';
    const canAgain = mode === 'cpu' || isHost;
    const win = order[0] === V.me;
    overlay.dataset.kind = 'result';
    showOverlay(win ? 'あなたの勝ち！' : `${seats[order[0]].name}の勝ち`, canAgain ? '' : 'ホストが再戦を選ぶと始まります',
      spectating ? [] : canAgain ? [
        { label: 'もう一度', primary: true, onClick: () => { overlay.dataset.kind = ''; hideOverlay(); startGame(); } },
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
    tableEl.innerHTML = '';
    for (const s of SUITS) for (let r = 1; r <= 13; r++) {
      const d = document.createElement('div');
      d.className = 'slot' + (r === 7 ? ' on' + (isRed(s) ? ' red' : '') : '');
      d.innerHTML = r === 7 ? `<span>7</span><span>${SUIT_MARK[s]}</span>` : `<span>${label(r)}</span>`;
      tableEl.appendChild(d);
    }
  }

  function showModeSelect() {
    resetAll();
    showOverlay('七並べ', '7から順にカードをつなげて、手札を先になくした人が勝ち', [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ]);
  }
  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>カードを全員に配り、各スートの7を最初に場に並べます。♦7を持っていた人から始めます。</li>
        <li>自分の番では、場に並んだカードの隣（数字が1つ上か下で同じスート）のカードを1枚出します。</li>
        <li>出せないとき・出したくないときはパスできます。パスは1人3回まで。4回目のパスをすると脱落し、手札はすべて場に置かれます。</li>
        <li>手札を最初になくした人が1位。脱落した人は後に脱落した人ほど上の順位になります。</li>
      </ul>`);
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
    startGame();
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
  const lobbyPlayers = () => seats.filter(s => !s.cpu);
  function renderLobby() {
    if (G) return;
    const humans = lobbyPlayers();
    if (onlineTotal < humans.length) onlineTotal = humans.length;
    for (const c of guests.values()) { try { c.send({ type: 'lobby', names: humans.map(s => s.name), total: onlineTotal }); } catch (e) {} }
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
    startGame();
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
    G.log = `${seats[i].name}：切断したためCPUが代わります`;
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
      const first = !V || (V.phase === 'over' && data.view.phase === 'play');
      V = data.view;
      if (first) { overlay.dataset.kind = ''; hideOverlay(); }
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
    const view = mode === 'spectate' && ClassicCardPublic.sevens.validate(data);
    if (!view) return;
    seats = view.names.map(name => ({ name }));
    V = {
      me: -1, n: seats.length, hands: view.handCounts, turn: view.turn, phase: view.phase,
      placed: view.placed, passes: view.passes, finished: view.finished, out: view.out,
      last: view.last, burst: [], log: ''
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
