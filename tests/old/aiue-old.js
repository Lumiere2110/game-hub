(() => {
  const SLOTS = 7;
  const MAX_CHAIN = 3; // 1ターンに攻撃できるのは最大3回（当たるたびに続けて攻撃）
  // 五十音表（縦書きの並び：あ行から順に列）
  const COLS = ['あいうえお', 'かきくけこ', 'さしすせそ', 'たちつてと', 'なにぬねの', 'はひふへほ', 'まみむめも', 'や ゆ よ', 'らりるれろ', 'わ を ん'];
  const KANA = COLS.join('').replace(/ /g, '');
  const VOWEL = {};
  for (const col of COLS) [...col].forEach((ch, i) => { if (ch !== ' ') VOWEL[ch] = 'あいうえお'[i]; });
  VOWEL['ん'] = 'ん'; VOWEL['を'] = 'お';
  const SMALL = { 'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ゎ': 'わ', 'ゕ': 'か', 'ゖ': 'け', 'ゔ': 'う' };
  const THEMES = ['文房具', 'コンビニにあるもの', '動物', 'くだもの・やさい', '料理・食べもの', 'お菓子', '乗りもの', 'スポーツ', '家の中にあるもの', '学校にあるもの', '職業', '国・都市', '色・形', '生きもの（海）', '体の部分', '天気・自然', 'おもちゃ・遊び', '楽器', '台所にあるもの', '飲みもの', '虫', '花・植物', 'キャラクター', 'お店', '季節の行事'];

  // 入力をゲーム用の文字にそろえる：カタカナ→ひらがな、濁点・半濁点をとる、小さい字は大きく、「ー」は前の字の母音に
  function normalizeWord(raw) {
    let s = String(raw || '').trim().replace(/[\s　]+/g, '');
    s = s.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
    s = s.normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC');
    s = [...s].map(ch => SMALL[ch] || ch).join('');
    let out = '';
    for (const ch of s) {
      if (ch === 'ー' || ch === '〜' || ch === '～') { const prev = out[out.length - 1]; if (!prev || !VOWEL[prev] || prev === 'ん') return { err: '「ー」の前に母音がありません' }; out += VOWEL[prev]; continue; }
      if (!KANA.includes(ch)) return { err: 'ひらがな（カタカナ）だけで書いてください' };
      out += ch;
    }
    if (out.length < 2) return { err: '2文字以上にしてください' };
    if (out.length > SLOTS) return { err: `${SLOTS}文字以内にしてください（そろえた後：${out.length}文字）` };
    return { word: out };
  }

  const $ = id => document.getElementById(id);
  const themeEl = $('theme'), boardsEl = $('boards'), msgEl = $('msg'), keysEl = $('keys'), actionsEl = $('actions'), logEl = $('log');
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayText = $('overlay-text');
  const overlayExtra = $('overlay-extra'), overlayButtons = $('overlay-buttons');
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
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
  function hideOverlay() { overlay.classList.remove('show'); overlay.dataset.kind = ''; }

  // ---------- state ----------
  let mode = null;            // 'local' | 'online'
  let isHost = false;
  let myId = 'local';
  let players = [];
  let G = null, V = null;
  let localCount = 3;
  let localNames = [];
  let themeChoice = '';       // 空ならランダム
  let lastSeen = {};          // 新しく開いたマスのアニメーション用
  let peer = null, conn = null, roomCode = null;
  const guests = new Map();
  const mySeat = () => players.findIndex(p => p.id === myId);
  const isAuthority = () => mode === 'local' || isHost;

  // ---------- engine (ローカル/ホスト) ----------
  function newGame() {
    const n = players.length;
    G = {
      n,
      theme: themeChoice.trim() || THEMES[Math.floor(Math.random() * THEMES.length)],
      phase: 'write',        // write → play → over
      words: Array(n).fill(null),
      open: Array.from({ length: n }, () => Array(SLOTS).fill(false)),
      alive: Array(n).fill(true),
      outOrder: [],
      called: {},            // かな → 当たったか
      turn: Math.floor(Math.random() * n),
      chain: 0,
      log: [],
      seq: 0,
      winners: null
    };
  }
  const realLen = i => G.words[i].length;
  const fullyOpen = i => G.open[i].slice(0, realLen(i)).every(Boolean);
  function addLog(text, cls = '') { G.log.push({ id: ++G.seq, text, cls }); if (G.log.length > 60) G.log.shift(); }
  function submitWord(seat, raw) {
    if (G.phase !== 'write' || !(seat >= 0 && seat < G.n) || G.words[seat]) return false;
    const r = normalizeWord(raw);
    if (r.err) return false;
    G.words[seat] = r.word;
    if (G.words.every(Boolean)) {
      G.phase = 'play';
      addLog(`お題は「${G.theme}」。${players[G.turn].name}さんから攻撃スタート！`);
    }
    return true;
  }
  function nextTurn() {
    G.chain = 0;
    for (let k = 1; k <= G.n; k++) { const j = (G.turn + k) % G.n; if (G.alive[j]) { G.turn = j; return; } }
  }
  function attack(seat, ch) {
    if (G.phase !== 'play' || seat !== G.turn || !KANA.includes(ch) || ch in G.called) return false;
    let hits = 0;
    const hitNames = [];
    for (let i = 0; i < G.n; i++) {
      let h = 0;
      for (let k = 0; k < realLen(i); k++) if (G.words[i][k] === ch && !G.open[i][k]) { G.open[i][k] = true; h++; }
      if (h) { hits += h; hitNames.push(`${players[i].name}${h > 1 ? `×${h}` : ''}`); }
    }
    G.called[ch] = hits > 0;
    const who = players[seat].name;
    addLog(hits ? `${who}：「${ch}」→ 命中！（${hitNames.join('、')}）` : `${who}：「${ch}」→ はずれ`, hits ? 'hit' : '');
    const justOut = [];
    for (let i = 0; i < G.n; i++) if (G.alive[i] && fullyOpen(i)) { G.alive[i] = false; G.outOrder.push(i); justOut.push(i); }
    for (const i of justOut) addLog(`${players[i].name}さん脱落！ 言葉は「${G.words[i]}」`, 'out');
    const alive = G.alive.map((a, i) => a ? i : -1).filter(i => i >= 0);
    if (alive.length <= 1) {
      G.phase = 'over';
      G.winners = alive.length === 1 ? alive : justOut; // 最後の1人が同時に倒れたら引き分け
      return true;
    }
    G.chain++;
    if (hits && G.alive[seat] && G.chain < MAX_CHAIN) return true; // 当たったらもう一度
    nextTurn();
    return true;
  }

  // ---------- views ----------
  function viewFor(seat) {
    if (!G) return null;
    const over = G.phase === 'over';
    const boards = G.words.map((w, i) => {
      if (!w) return null;
      const showAll = over || !G.alive[i];
      return Array.from({ length: SLOTS }, (_, k) => {
        const ch = w[k] || null;
        if (showAll || G.open[i][k]) return { c: ch || '×', o: !!ch && G.open[i][k], b: !ch };
        return { c: null, mine: seat === i ? (ch || '×') : null };
      });
    });
    return {
      n: G.n, theme: G.theme, phase: G.phase, turn: G.turn, chain: G.chain, alive: G.alive, outOrder: G.outOrder,
      called: G.called, log: G.log, winners: G.winners, boards, submitted: G.words.map(Boolean), me: seat
    };
  }
  function afterChange() {
    if (isHost) for (const [id, c] of guests) { try { c.send({ type: 'sync', players, view: viewFor(players.findIndex(p => p.id === id)) }); } catch (e) {} }
    V = viewFor(mode === 'online' ? mySeat() : -1);
    render();
  }
  function act(a) {
    if (mode === 'online' && !isHost) { if (conn) conn.send({ type: 'act', action: a }); return; }
    if (applyAction(mode === 'online' ? mySeat() : -1, a)) afterChange();
  }
  // 一手戻る（common.js）：手を進める前後の状態を記録する
  function applyAction(x, y) { HubUndo.before((players[x] && players[x].id)); const r = applyAction__raw(x, y); HubUndo.after(r); return r; }
  function applyAction__raw(seat, a) {
    if (!G) return false;
    if (a.type === 'word') return submitWord(mode === 'local' ? a.seat : seat, a.text);
    if (a.type === 'attack') return attack(mode === 'local' ? G.turn : seat, String(a.ch || ''));
    return false;
  }

  // ---------- render ----------
  function render() {
    const S = V;
    if (!S) return;
    const me = S.me;
    themeEl.textContent = `お題：${S.theme}`;
    if (S.phase === 'write') {
      boardsEl.innerHTML = ''; keysEl.innerHTML = ''; actionsEl.innerHTML = ''; logEl.innerHTML = '';
      const waiting = players.filter((p, i) => !S.submitted[i]).map(p => p.name);
      msgEl.innerHTML = `言葉を書いています…（まだ：${esc(waiting.join('、'))}）`;
      if (mode === 'local') localWriteGate();
      else if (!S.submitted[me]) { if (!($('word-input') && overlay.classList.contains('show'))) showWordInput(me); }
      else {
        showOverlay('言葉を決めました', `ほかの人が書き終わるのを待っています（まだ：${waiting.join('、')}）`, [{ label: 'モード選択に戻る', primary: false, onClick: showModeSelect }]);
        overlay.dataset.kind = 'write';
      }
      return;
    }
    if (overlay.dataset.kind === 'write') hideOverlay();
    boardsEl.innerHTML = players.map((p, i) => {
      const b = S.boards[i] || [];
      const cls = 'board' + (S.phase === 'play' && i === S.turn ? ' turn' : '') + (!S.alive[i] ? ' out' : '');
      const status = !S.alive[i] ? `脱落（${S.outOrder.indexOf(i) + 1}番目）` : (S.phase === 'play' && i === S.turn ? '攻撃中' : '');
      const slots = b.map((s, k) => {
        const key = `${i}-${k}`;
        const isNew = s.o && !lastSeen[key];
        if (s.o) lastSeen[key] = true;
        if (s.c) return `<div class="slot ${s.b ? 'blank' : 'open'}${isNew ? ' new' : ''}">${esc(s.c)}</div>`;
        return `<div class="slot">${s.mine ? `<span class="mine">${esc(s.mine)}</span>` : ''}</div>`;
      }).join('');
      return `<div class="${cls}"><div class="nm">${i === S.turn && S.phase === 'play' ? '⚔️' : ''}${esc(p.name)}${i === me ? '（あなた）' : ''}<small>${status}</small></div><div class="slots">${slots}</div></div>`;
    }).join('');
    const canAttack = S.phase === 'play' && (mode === 'local' || me === S.turn);
    keysEl.innerHTML = COLS.map(col => [...col].map(ch => {
      if (ch === ' ') return '<button class="key empty" disabled></button>';
      const used = ch in S.called;
      return `<button class="key${used ? (S.called[ch] ? ' hit' : ' used') : ''}" data-k="${ch}"${used || !canAttack ? ' disabled' : ''}>${ch}</button>`;
    }).join('')).join('');
    keysEl.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => act({ type: 'attack', ch: b.dataset.k })));
    logEl.innerHTML = S.log.slice().reverse().map(l => `<div class="${l.cls}">${esc(l.text)}</div>`).join('');
    actionsEl.innerHTML = '';
    if (S.phase === 'play') {
      const tn = players[S.turn].name;
      const extra = S.chain > 0 ? `<b>命中！続けて攻撃できます</b>（あと${MAX_CHAIN - S.chain}回）` : '';
      if (mode === 'local') msgEl.innerHTML = `<b>${esc(tn)}</b>さんの攻撃：五十音から1文字えらんでください ${extra}`;
      else if (me === S.turn) msgEl.innerHTML = `あなたの攻撃！五十音から1文字えらんでください ${extra}`;
      else msgEl.innerHTML = `${esc(tn)}さんが攻撃中… ${S.chain > 0 ? '（連続攻撃中）' : ''}`;
    } else if (S.phase === 'over') {
      msgEl.innerHTML = '';
      if (overlay.dataset.kind !== 'peek') showResult(S);
    }
  }
  function showResult(S) {
    const w = S.winners || [];
    const ranking = [...w, ...S.outOrder.filter(i => !w.includes(i)).reverse()];
    const rows = ranking.map((i, r) => `<tr><td>${w.includes(i) ? '👑' : `${r + 1}位`}</td><td>${esc(players[i].name)}</td><td>${esc((S.boards[i] || []).filter(s => !s.b).map(s => s.c).join(''))}</td></tr>`).join('');
    const title = w.length === 1 ? `${players[w[0]].name}さんの勝ち！` : '引き分け！';
    overlay.dataset.kind = 'result';
    showOverlay(title, isAuthority() ? '' : 'ホストが次のゲームを始めるのを待っています', [
      ...(isAuthority() ? [{ label: 'もう一度', primary: true, onClick: () => { hideOverlay(); lastSeen = {}; newGame(); afterChange(); } }] : []),
      { label: '盤面を見る', primary: false, onClick: () => { overlay.dataset.kind = 'peek'; overlay.classList.remove('show'); actionsEl.innerHTML = ''; const b = document.createElement('button'); b.className = 'choice'; b.textContent = '結果に戻る'; b.onclick = () => showResult(V); actionsEl.appendChild(b); } },
      { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
    ], `<table class="result-table">${rows}</table>`);
  }
  function showWordInput(seat, onDone) {
    overlay.dataset.kind = 'write';
    const nm = players[seat].name;
    showOverlay(mode === 'local' ? `${nm}さんの言葉` : '言葉を決めよう', `お題「${V.theme}」に合う言葉を2〜${SLOTS}文字のひらがなで書いてください。濁点・小さい字・「ー」は自動でそろえます`, [
      { label: '決定', primary: true, onClick: submit }
    ], `<input id="word-input" maxlength="14" autocomplete="off" placeholder="例：けしごむ"><div id="word-prev" class="preview">　</div>`);
    const inp = $('word-input'), prev = $('word-prev');
    inp.focus();
    inp.addEventListener('input', () => {
      if (!inp.value.trim()) { prev.textContent = '　'; prev.className = 'preview'; return; }
      const r = normalizeWord(inp.value);
      prev.textContent = r.err || `ゲームでは「${r.word}」（${r.word.length}文字）になります`;
      prev.className = 'preview' + (r.err ? ' err' : '');
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    function submit() {
      const r = normalizeWord(inp.value);
      if (r.err) { prev.textContent = r.err; prev.className = 'preview err'; inp.focus(); return; }
      hideOverlay();
      act({ type: 'word', seat, text: inp.value });
      if (onDone) onDone();
    }
  }

  // ---------- local ----------
  function localWriteGate() {
    const seat = G.words.findIndex(w => !w);
    if (seat < 0) return;
    showOverlay('言葉を書く番', `端末を「${players[seat].name}」さんに渡してください。ほかの人は画面を見ないでください`, [
      { label: '書く', primary: true, onClick: () => showWordInput(seat) }
    ], `<div style="font-size:15px;color:#ffe066">お題：${esc(G.theme)}</div>`);
  }

  // ---------- menus ----------
  function resetAll() {
    cleanupPeer();
    mode = null; isHost = false; myId = 'local'; players = []; G = null; V = null; lastSeen = {};
    overlay.dataset.kind = '';
    themeEl.textContent = ''; boardsEl.innerHTML = ''; msgEl.innerHTML = ''; keysEl.innerHTML = ''; actionsEl.innerHTML = ''; logEl.innerHTML = '';
  }
  function showModeSelect() {
    resetAll();
    showOverlay('あいうえバトル', 'お題に合う言葉をこっそり書いて、1文字ずつ攻撃して当て合おう！ 最後まで言葉が残った人の勝ち（2〜5人）', [
      { label: '1台で遊ぶ（集まって）', primary: true, onClick: showLocalSetup },
      { label: 'オンライン対戦（各自の端末）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: showRules }
    ]);
  }
  HubKit.onRules(() => showRules());
  function showRules() {
    HubKit.openRules(`
      <ul class="rules">
        <li>お題（例：文房具）に合う言葉を、2〜${SLOTS}文字のひらがなでこっそり決めます。何文字かは相手にわかりません（余ったマスは「×」になります）。</li>
        <li>濁点・半濁点はとって書きます（「ぶどう」→「ふとう」）。小さい字は大きく（「きっぷ」→「きつふ」）、「ー」は前の字の母音にします（「らーめん」→「らあめん」）。入力すると自動でそろえます。</li>
        <li>順番に、五十音表から1文字えらんで<b>攻撃</b>します。その文字を持っている人は全員（攻撃した本人も！）その文字が公開されます。</li>
        <li>攻撃が<b>だれかに当たったら続けてもう一度</b>攻撃できます（1ターンに最大${MAX_CHAIN}回まで）。はずれたら次の人へ。一度使った文字はもう使えません。</li>
        <li>言葉の文字がすべて公開された人は<b>脱落</b>です。最後まで残った人の勝ち！</li>
      </ul>`);
  }
  function themeHtml() {
    return `<div class="row" style="font-size:13px;color:#9aa3d6">お題 <input id="theme-input" maxlength="20" placeholder="空欄ならランダム" value="${esc(themeChoice)}"></div>`;
  }
  function bindTheme() { const t = $('theme-input'); if (t) t.addEventListener('input', () => { themeChoice = t.value; }); }
  function showLocalSetup() {
    while (localNames.length < 5) localNames.push('');
    const inputs = Array.from({ length: localCount }, (_, i) => `<input data-i="${i}" maxlength="8" placeholder="プレイヤー${i + 1}" value="${esc(localNames[i])}">`).join('');
    showOverlay('1台で遊ぶ', '人数と名前を決めてください。言葉は1人ずつ端末を回して書きます', [
      { label: 'ゲーム開始', primary: true, onClick: () => {
        mode = 'local'; myId = 'local';
        players = Array.from({ length: localCount }, (_, i) => ({ id: 'p' + i, name: (localNames[i] || '').trim() || `プレイヤー${i + 1}` }));
        hideOverlay();
        newGame();
        afterChange();
      } },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<div class="seg">${[2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n === localCount ? 'on' : ''}">${n}人</button>`).join('')}</div>
        <div class="names">${inputs}</div>${themeHtml()}`);
    overlayExtra.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { localCount = +b.dataset.n; showLocalSetup(); }));
    overlayExtra.querySelectorAll('[data-i]').forEach(inp => inp.addEventListener('input', () => { localNames[+inp.dataset.i] = inp.value; }));
    bindTheme();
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
    showOverlay('オンライン対戦', '各自の端末で参加します（2〜5人）。まず名前を入力してください', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: () => withName(hostRoom) },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ], `<input id="name-input" maxlength="8" placeholder="なまえ" autocomplete="off" value="${esc(loadName())}" style="width:200px" />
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
    players = [{ id: 'host', name }];
    roomCode = randomCode();
    showOverlay('オンライン対戦', '部屋を準備しています…', [{ label: 'キャンセル', primary: false, onClick: showModeSelect }]);
    peer = new Peer('aiue-room-' + roomCode);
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
  function renderLobby() {
    if (G) return;
    for (const c of guests.values()) { try { c.send({ type: 'lobby', names: players.map(p => p.name) }); } catch (e) {} }
    showOverlay('部屋を作りました', 'コードを伝えて参加してもらいましょう（2人以上で開始できます）', [
      { label: 'ゲーム開始', primary: true, disabled: players.length < 2, onClick: () => { hideOverlay(); newGame(); afterChange(); } },
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ], `<div id="room-code">${roomCode}</div><div class="member-list">${players.map(p => esc(p.name)).join('<br>')}</div>${themeHtml()}`);
    bindTheme();
  }
  function onHostData(c, data) { if (HubUndo.handle(data, c.peer)) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'hello') {
      if (G || players.length >= 5) { c.send({ type: 'full' }); return; }
      guests.set(c.peer, c);
      players.push({ id: c.peer, name: String(data.name || '').trim().slice(0, 8) || 'ゲスト' });
      renderLobby();
    } else if (data.type === 'act' && G) {
      const seat = players.findIndex(p => p.id === c.peer);
      if (seat >= 0 && applyAction(seat, data.action || {})) afterChange();
    }
  }
  function onGuestLeft(id) {
    if (!guests.has(id)) return;
    guests.delete(id);
    const i = players.findIndex(p => p.id === id);
    if (i < 0) return;
    if (!G) { players.splice(i, 1); renderLobby(); return; }
    players[i] = { id: 'left-' + id, name: players[i].name + '(退出)' };
    // 退出した人は脱落あつかい
    if (G.phase === 'write' && !G.words[i]) { G.words[i] = 'ん'.repeat(2); }
    if (G.phase !== 'over' && G.alive[i]) {
      G.alive[i] = false; G.outOrder.push(i);
      if (G.phase === 'play') {
        addLog(`${players[i].name}さんが退出しました`, 'out');
        const alive = G.alive.filter(Boolean).length;
        if (alive <= 1) { G.phase = 'over'; G.winners = G.alive.map((a, k) => a ? k : -1).filter(k => k >= 0); }
        else if (G.turn === i) nextTurn();
      } else if (G.words.every(Boolean)) {
        G.phase = 'play';
        if (!G.alive[G.turn]) nextTurn();
        addLog(`お題は「${G.theme}」。${players[G.turn].name}さんから攻撃スタート！`);
        if (G.alive.filter(Boolean).length <= 1) { G.phase = 'over'; G.winners = G.alive.map((a, k) => a ? k : -1).filter(k => k >= 0); }
      }
    }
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
      conn = peer.connect('aiue-room-' + code, { reliable: true });
      conn.on('open', () => conn.send({ type: 'hello', name }));
      conn.on('data', onGuestData);
      conn.on('close', onHostLost);
      conn.on('error', () => errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'));
    });
    peer.on('error', () => { if (!V) errorOverlay('コードが正しいか、ホストが待機しているか確認してください。'); });
  }
  function onGuestData(data) { if (HubUndo.handle(data, null)) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'lobby') {
      showOverlay('参加しました', 'ホストの開始を待っています', [
        { label: '退出する', primary: false, onClick: showModeSelect }
      ], `<div class="member-list">${data.names.map(esc).join('<br>')}</div>`);
    } else if (data.type === 'sync') {
      players = data.players;
      const prev = V;
      V = data.view;
      if (prev && prev.phase === 'over' && V.phase !== 'over') { lastSeen = {}; hideOverlay(); }
      if (V.phase === 'play' && overlay.dataset.kind !== 'peek') hideOverlay();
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

  $('back-btn').addEventListener('click', showModeSelect);
  window.addEventListener('beforeunload', cleanupPeer);
  showModeSelect();
  // 一手戻る（common.js）にゲームの状態と通信のしかたを教える
  HubUndo.setup({
    get: () => G, set: s => { G = s; }, refresh: () => afterChange(),
    mode: () => mode, isHost: () => isHost, myId: () => myId,
    people: () => players.map(p => ({ id: p.id, name: p.name, cpu: !!p.cpu || /^cpu/i.test(String(p.id)) })),
    sendToHost: m => { if (conn) { try { conn.send(m); } catch (e) {} } },
    sendTo: (id, m) => { const c = guests.get(id); if (c) { try { c.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: n => hostRoom(n), join: (n, c) => joinRoom(n, c) });
})();
