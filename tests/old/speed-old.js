(() => {
  const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const rankOf = id => +id.slice(1);
  const suitOf = id => id[0];
  const label = r => RANK_LABEL[r] || String(r);
  // 数字が1つ違えば出せる（KとAもつながる）
  const fits = (card, top) => { const d = Math.abs(rankOf(card) - rankOf(top)); return d === 1 || d === 12; };
  const CPU_SPEED = { easy: 2600, normal: 1700, hard: 1100 };
  const CPU_LABEL = { easy: 'やさしい', normal: 'ふつう', hard: 'つよい' };

  const $ = id => document.getElementById(id);
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayText = $('overlay-text');
  const overlayExtra = $('overlay-extra'), overlayButtons = $('overlay-buttons');
  const callEl = $('call'), msgEl = $('msg');

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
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
      btn.addEventListener('click', b.onClick);
      overlayButtons.appendChild(btn);
    }
    overlay.classList.add('show');
  }
  function hideOverlay() { overlay.classList.remove('show'); }
  let callTimer = null;
  function call(text, ms = 900) {
    callEl.textContent = text;
    callEl.classList.add('show');
    clearTimeout(callTimer);
    if (ms) callTimer = setTimeout(() => callEl.classList.remove('show'), ms);
  }

  // ---------- state ----------
  let mode = null;          // 'cpu' | 'online'
  let isHost = false;
  let me = 0;               // 自分のプレイヤー番号（ホスト/CPU戦は0、ゲストは1）
  let level = 'normal';
  let G = null;
  let selected = -1;
  let token = 0;            // ゲームごとのタイマー無効化用
  let cpuTimer = null, stuckTimer = null;
  let lastPiles = [null, null];
  let peer = null, conn = null, roomCode = null;

  const isAuthority = () => mode === 'cpu' || isHost;
  function later(fn, ms) { const t = token; return setTimeout(() => { if (t === token) fn(); }, ms); }

  // ---------- engine (CPU戦/ホストのみ) ----------
  function newGame() {
    const decks = [[], []];
    for (let r = 1; r <= 13; r++) { decks[0].push('H' + r, 'D' + r); decks[1].push('S' + r, 'C' + r); }
    decks.forEach(shuffle);
    G = {
      players: decks.map(d => ({ deck: d, field: d.splice(0, 4) })),
      piles: [[], []],
      phase: 'ready',       // 'ready' | 'play' | 'over'
      winner: null,
      flips: 0
    };
  }

  function canMove(p) {
    if (!G.piles[0].length) return false;
    return G.players[p].field.some(c => c && G.piles.some(pile => fits(c, pile[pile.length - 1])));
  }

  function flipCenter() {
    // 両者がそれぞれ自分の山札（なければ場札）から1枚ずつ台札に出す
    G.flips++;
    for (let p = 0; p < 2; p++) {
      const pl = G.players[p];
      let card = pl.deck.pop();
      if (!card) {
        const i = pl.field.findIndex(c => c);
        if (i >= 0) { card = pl.field[i]; pl.field[i] = null; }
      }
      if (card) G.piles[p].push(card);
    }
    checkWin();
  }

  function checkWin() {
    const empty = G.players.map(pl => !pl.deck.length && pl.field.every(c => !c));
    if (!empty[0] && !empty[1]) return false;
    // 台札を出し合ったときに同時に出し切った場合は引き分け
    G.phase = 'over';
    G.winner = empty[0] && empty[1] ? -1 : (empty[0] ? 0 : 1);
    return true;
  }

  function doPlay(p, slot, pile) {
    if (!G || G.phase !== 'play') return false;
    const pl = G.players[p];
    const card = pl.field[slot];
    const pc = G.piles[pile];
    if (!card || !pc || !pc.length || !fits(card, pc[pc.length - 1])) return false;
    pc.push(card);
    pl.field[slot] = pl.deck.pop() || null;
    checkWin();
    return true;
  }

  function startRound() {
    token++;
    clearTimeout(cpuTimer);
    stuckTimer = null;
    newGame();
    selected = -1;
    lastPiles = [null, null];
    sync();
    // 3, 2, 1, スピード！
    let n = 3;
    const tick = () => {
      if (n > 0) { call(String(n), 0); broadcastCall(String(n)); n--; later(tick, 900); return; }
      flipCenter();
      G.phase = 'play';
      call('スピード！'); broadcastCall('スピード！');
      sync();
    };
    tick();
  }

  // 状態が変わるたびに呼ぶ: 同期・描画・CPUと手詰まりの監視
  function sync() {
    if (isHost && conn) { try { conn.send({ type: 'state', G }); } catch (e) {} }
    render();
    if (!isAuthority() || !G) return;
    if (G.phase === 'over') { clearTimeout(cpuTimer); clearTimeout(stuckTimer); stuckTimer = null; return; }
    if (G.phase !== 'play') return;
    if (!canMove(0) && !canMove(1)) {
      if (!stuckTimer) {
        call('出せるカードがありません', 1100);
        broadcastCall('出せるカードがありません');
        stuckTimer = later(() => {
          stuckTimer = null;
          if (!G || G.phase !== 'play' || canMove(0) || canMove(1)) return;
          flipCenter();
          call('スピード！'); broadcastCall('スピード！');
          sync();
        }, 1500);
      }
    }
    if (mode === 'cpu') scheduleCpu();
  }

  function scheduleCpu() {
    clearTimeout(cpuTimer);
    const base = CPU_SPEED[level];
    cpuTimer = later(() => {
      if (!G || G.phase !== 'play') return;
      const pl = G.players[1];
      const moves = [];
      pl.field.forEach((c, slot) => {
        if (!c) return;
        [0, 1].forEach(pile => { if (fits(c, G.piles[pile][G.piles[pile].length - 1])) moves.push([slot, pile]); });
      });
      if (moves.length) {
        const [slot, pile] = moves[Math.floor(Math.random() * moves.length)];
        doPlay(1, slot, pile);
        sync();
      } else {
        scheduleCpu();
      }
    }, base * (0.7 + Math.random() * 0.6));
  }

  // ---------- input ----------
  function act(slot, pile) {
    if (mode === 'online' && !isHost) {
      if (conn) conn.send({ type: 'play', slot, pile });
      return;
    }
    if (doPlay(me, slot, pile)) {
      sync();
    } else {
      shake(slot);
    }
  }
  function shake(slot) {
    const el = $('my-field').children[slot];
    if (!el) return;
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  }
  function validPiles(slot) {
    if (!G || G.phase !== 'play') return [];
    const card = G.players[me].field[slot];
    if (!card) return [];
    return [0, 1].filter(p => G.piles[p].length && fits(card, G.piles[p][G.piles[p].length - 1]));
  }
  function onMyCard(slot) {
    if (!G || G.phase !== 'play' || !G.players[me].field[slot]) return;
    const piles = validPiles(slot);
    if (!piles.length) { selected = -1; shake(slot); render(); return; }
    if (piles.length === 1) { selected = -1; act(slot, piles[0]); return; }
    selected = selected === slot ? -1 : slot;
    render();
  }
  function onPile(pile) {
    if (selected < 0) return;
    const slot = selected;
    selected = -1;
    act(slot, pile);
  }
  // ---------- ドラッグで出す ----------
  // 手札を押したまま動かすとカードがついてきて、台札の上で離すとそこに出す
  let drag = null, dragSlot = -1, suppressClick = false;
  function pileAt(x, y) {
    for (let p = 0; p < 2; p++) {
      const r = $('pile-' + p).getBoundingClientRect();
      const m = 18; // 少し外れていても台札に入ったことにする
      if (x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m) return p;
    }
    return -1;
  }
  function markDropTargets(hover) {
    const ok = dragSlot >= 0 ? validPiles(dragSlot) : [];
    for (let p = 0; p < 2; p++) {
      const el = $('pile-' + p).firstChild;
      if (!el) continue;
      el.classList.toggle('target', ok.includes(p));
      el.classList.toggle('drop-hover', p === hover && ok.includes(p));
    }
  }
  function startDrag(e, slot, el) {
    if (!G || G.phase !== 'play' || !G.players[me].field[slot] || e.button > 0) return;
    drag = { slot, el, x0: e.clientX, y0: e.clientY, ghost: null, id: e.pointerId };
  }
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.ghost) {
      if (Math.hypot(dx, dy) < 8) return;
      const r = drag.el.getBoundingClientRect();
      const g = drag.el.cloneNode(true);
      g.classList.remove('sel', 'shake');
      g.classList.add('drag-ghost');
      g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
      drag.ox = drag.x0 - r.left; drag.oy = drag.y0 - r.top;
      document.body.appendChild(g);
      drag.ghost = g;
      dragSlot = drag.slot; selected = -1;
      drag.el.classList.add('dragging');
      markDropTargets(-1);
    }
    drag.ghost.style.left = (e.clientX - drag.ox) + 'px';
    drag.ghost.style.top = (e.clientY - drag.oy) + 'px';
    markDropTargets(pileAt(e.clientX, e.clientY));
    e.preventDefault();
  }, { passive: false });
  function endDrag(e, cancel) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    if (!d.ghost) return; // 動かしていなければふつうのタップ
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const slot = dragSlot; dragSlot = -1;
    const pile = cancel ? -1 : pileAt(e.clientX, e.clientY);
    const ok = pile >= 0 && G && G.players[me].field[slot] && validPiles(slot).includes(pile);
    if (ok) {
      d.ghost.remove();
      act(slot, pile);
    } else {
      // 元の場所へすっと戻す
      const r = d.el.getBoundingClientRect();
      d.ghost.classList.add('back-home');
      d.ghost.style.left = r.left + 'px'; d.ghost.style.top = r.top + 'px';
      setTimeout(() => d.ghost.remove(), 200);
      if (pile >= 0) shake(slot);
    }
    d.el.classList.remove('dragging');
    render();
  }
  window.addEventListener('pointerup', e => endDrag(e, false));
  window.addEventListener('pointercancel', e => endDrag(e, true));

  window.addEventListener('keydown', e => {
    if (overlay.classList.contains('show') || !G) return;
    const k = { '1': 0, '2': 1, '3': 2, '4': 3, 'a': 0, 's': 1, 'd': 2, 'f': 3 }[e.key.toLowerCase()];
    if (k !== undefined) { onMyCard(k); return; }
    if (selected >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) onPile(e.key === 'ArrowLeft' ? 0 : 1);
  });

  // ---------- rendering ----------
  function cardEl(id) {
    const el = document.createElement('div');
    if (!id) { el.className = 'pc empty'; return el; }
    const s = suitOf(id);
    el.className = 'pc' + (s === 'H' || s === 'D' ? ' red' : '');
    el.innerHTML = `<span class="rk">${label(rankOf(id))}</span><span class="st1">${SUIT_MARK[s]}</span><span class="big">${SUIT_MARK[s]}</span>`;
    return el;
  }

  function render() {
    if (!G) return;
    const opp = 1 - me;
    const oppField = $('opp-field'), myField = $('my-field');
    oppField.innerHTML = '';
    for (const c of G.players[opp].field) oppField.appendChild(cardEl(c));
    myField.innerHTML = '';
    G.players[me].field.forEach((c, slot) => {
      const el = cardEl(c);
      el.classList.add('mine');
      if (slot === selected) el.classList.add('sel');
      if (slot === dragSlot) el.classList.add('dragging');
      el.addEventListener('pointerdown', e => startDrag(e, slot, el));
      el.addEventListener('click', () => { if (!suppressClick) onMyCard(slot); });
      myField.appendChild(el);
    });
    $('opp-deck').textContent = G.players[opp].deck.length;
    $('my-deck').textContent = G.players[me].deck.length;
    const targets = dragSlot >= 0 ? validPiles(dragSlot) : selected >= 0 ? validPiles(selected) : [];
    for (let p = 0; p < 2; p++) {
      const holder = $('pile-' + p);
      const pile = G.piles[p];
      const top = pile[pile.length - 1] || null;
      holder.innerHTML = '';
      const el = top ? cardEl(top) : (() => { const e = document.createElement('div'); e.className = 'pc back'; return e; })();
      if (targets.includes(p)) el.classList.add('target');
      if (top && top !== lastPiles[p]) el.classList.add('bump');
      el.addEventListener('click', () => onPile(p));
      holder.appendChild(el);
      lastPiles[p] = top;
      $('pile-count-' + p).textContent = pile.length ? `${pile.length}枚` : '';
    }
    $('opp-name').textContent = mode === 'cpu' ? `CPU（${CPU_LABEL[level]}）` : '相手';
    $('my-name').textContent = 'あなた';
    if (G.phase === 'play') {
      msgEl.textContent = selected >= 0 ? '出す台札をタップしてください（←→キーでも選べます）' : '台札と数字が1つ違うカードを台札へドラッグ、またはタップ（キーボードは1〜4）';
    } else if (G.phase === 'ready') {
      msgEl.textContent = '';
    }
    if (G.phase === 'over' && !overlay.classList.contains('show')) later(showResult, 600);
  }

  function showResult() {
    if (!G || G.phase !== 'over' || overlay.classList.contains('show')) return;
    const win = G.winner === me;
    const opp = G.players[1 - me];
    const left = opp.deck.length + opp.field.filter(c => c).length;
    const buttons = [];
    if (mode === 'cpu' || isHost) buttons.push({ label: 'もう一度', primary: true, onClick: () => { hideOverlay(); startRound(); } });
    buttons.push({ label: 'モード選択に戻る', primary: false, onClick: showModeSelect });
    const draw = G.winner === -1;
    showOverlay(draw ? '引き分け！' : win ? 'あなたの勝ち！' : (mode === 'cpu' ? 'CPUの勝ち' : '相手の勝ち'),
      (draw ? '2人同時に出し切りました' : win ? `相手の残りは${left}枚でした` : `あなたの残りは${G.players[me].deck.length + G.players[me].field.filter(c => c).length}枚でした`) +
      (mode === 'online' && !isHost ? '。ホストが「もう一度」を押すと再戦が始まります' : ''), buttons);
  }

  // ---------- menus ----------
  function resetAll() {
    token++;
    clearTimeout(cpuTimer); clearTimeout(stuckTimer); stuckTimer = null;
    cleanupPeer();
    mode = null; isHost = false; me = 0; G = null; selected = -1;
    callEl.classList.remove('show');
    msgEl.textContent = '';
    for (const id of ['opp-field', 'my-field']) { $(id).innerHTML = ''; for (let i = 0; i < 4; i++) $(id).appendChild(cardEl(null)); }
    for (let p = 0; p < 2; p++) { $('pile-' + p).innerHTML = ''; $('pile-' + p).appendChild(cardEl(null)); $('pile-count-' + p).textContent = ''; }
    $('opp-deck').textContent = 22; $('my-deck').textContent = 22;
  }
  function showModeSelect() {
    resetAll();
    showOverlay('スピード', '早い者勝ちでカードを出し合う、2人用のリアルタイム対戦', [
      { label: 'CPU戦', primary: true, onClick: showCpuSetup },
      { label: 'オンライン対戦', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ]);
  }
  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>赤（♥♦）と黒（♠♣）の26枚ずつを使います。手前に4枚の場札を並べ、残りは山札です。</li>
        <li>「スピード！」の合図で中央に台札が出たら、順番は関係なく、台札と数字が1つ違うカードをどんどん重ねます（KとAもつながります）。</li>
        <li>場札を出すと山札から自動で補充されます。</li>
        <li>2人とも出せなくなったら、それぞれ山札から1枚を台札に出して再開します（山札がなければ場札から）。</li>
        <li>山札と場札を先に全部出し切った人の勝ち！</li>
        <li>操作：カードをタップ（出せる台札が2つあるときは台札もタップ）。キーボードは1〜4（またはA S D F）と←→。</li>
      </ul>`);
  }
  function showCpuSetup() {
    showOverlay('CPU戦', 'CPUの強さを選んでください', [
      { label: 'やさしい', primary: true, onClick: () => startCpu('easy') },
      { label: 'ふつう', primary: true, onClick: () => startCpu('normal') },
      { label: 'つよい', primary: true, onClick: () => startCpu('hard') },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ]);
  }
  function startCpu(lv) {
    mode = 'cpu'; isHost = false; me = 0; level = lv;
    hideOverlay();
    startRound();
  }

  // ---------- online (PeerJS, ホストが判定) ----------
  function cleanupPeer() {
    if (conn) { try { conn.close(); } catch (e) {} conn = null; }
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
  }
  function broadcastCall(text) { if (isHost && conn) { try { conn.send({ type: 'call', text }); } catch (e) {} } }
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
    showOverlay('オンライン対戦', 'インターネット経由で別の端末の人と対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: showJoinRoom },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ]);
  }
  function hostRoom() {
    cleanupPeer();
    mode = 'online'; isHost = true; me = 0;
    roomCode = randomCode();
    showOverlay('オンライン対戦', '部屋を準備しています…', [{ label: 'キャンセル', primary: false, onClick: showModeSelect }]);
    peer = new Peer('speed-room-' + roomCode);
    // 1文字コードは他の部屋と重なることがあるので、使用中なら別の文字で作り直す
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && (window.__roomRetry = (window.__roomRetry || 0) + 1) <= 20) setTimeout(() => hostRoom(), 0); });
    peer.on('open', () => { window.__roomRetry = 0; });
    peer.on('open', () => {
      showOverlay('このコードを相手に伝えてください', '相手が「部屋に入る」からコードを入力すると自動で対戦が始まります', [
        { label: 'キャンセル', primary: false, onClick: showModeSelect }
      ], `<div id="room-code">${roomCode}</div><div id="conn-status">相手の参加を待っています…</div>`);
    });
    peer.on('connection', c => {
      if (conn) { c.on('open', () => { c.send({ type: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      conn = c;
      conn.on('data', onData);
      conn.on('close', onDisconnected);
      conn.on('error', onDisconnected);
      conn.on('open', () => { hideOverlay(); startRound(); });
    });
    peer.on('error', () => { if (!G) errorOverlay('部屋を作成できませんでした。もう一度お試しください。'); });
  }
  function showJoinRoom() {
    cleanupPeer();
    showOverlay('部屋に入る', 'ホストから伝えられた1文字のコードを入力してください', [
      { label: '接続する', primary: true, onClick: joinRoom },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<input id="code-input" maxlength="1" placeholder="例: A" autocomplete="off" />`);
    const input = $('code-input');
    input.focus();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
  }
  function joinRoom() {
    const code = ($('code-input').value || '').trim().toUpperCase();
    if (!code) return;
    cleanupPeer();
    mode = 'online'; isHost = false; me = 1;
    showOverlay('接続中…', 'ホストの部屋に接続しています', [{ label: 'キャンセル', primary: false, onClick: showModeSelect }]);
    peer = new Peer();
    peer.on('open', () => {
      conn = peer.connect('speed-room-' + code, { reliable: true });
      conn.on('data', onData);
      conn.on('close', onDisconnected);
      conn.on('error', () => errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'));
      conn.on('open', () => showOverlay('接続しました', 'まもなく始まります…', []));
    });
    peer.on('error', () => { if (!G) errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'); });
  }
  function onData(data) {
    if (!data || typeof data !== 'object') return;
    if (isHost) {
      if (data.type === 'play' && G && doPlay(1, data.slot, data.pile)) sync();
      else if (data.type === 'play') sync(); // 間に合わなかった操作は最新の状態を送り直す
      return;
    }
    if (data.type === 'state') {
      G = data.G;
      if (G.phase !== 'over') hideOverlay();
      if (selected >= 0 && !validPiles(selected).length) selected = -1;
      render();
    } else if (data.type === 'call') {
      call(data.text, /^\d$/.test(data.text) ? 0 : 900);
    } else if (data.type === 'full') {
      errorOverlay('この部屋はすでに対戦中です。');
      cleanupPeer();
    }
  }
  function onDisconnected() {
    if (mode !== 'online') return;
    token++;
    showOverlay('相手が切断しました', '通信が切れてしまいました', [
      { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
    ]);
  }

  $('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('beforeunload', cleanupPeer);
  showModeSelect();
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: () => hostRoom(), join: (n, c) => { showJoinRoom(); const i = document.getElementById('code-input'); if (i) i.value = c; joinRoom(); } });
})();
