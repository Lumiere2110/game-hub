// 分離する前の gungi.html の本体（比べるための控え。編集しない）
(() => {
  // ================= Core engine (original ruleset inspired by the anime's stacking board game) =================
  const SIZE = 9;
  function idx(r,c){return r*SIZE+c;}
  function inB(r,c){return r>=0&&r<SIZE&&c>=0&&c<SIZE;}
  function fwd(color){ return color==='s' ? -1 : 1; }
  function enemyOf(color){ return color==='s' ? 'g' : 's'; }

  function newGame() {
    const cells = Array.from({length: SIZE*SIZE}, () => []);
    function place(r,c,type,color){ cells[idx(r,c)].push({type,color}); }
    function setupSide(color, backRow, midRow, frontRow) {
      const back = ['toride','ninja','samurai','taishou','sui','taishou','samurai','ninja','toride'];
      for (let c=0;c<9;c++) place(backRow,c,back[c],color);
      place(midRow,1,'kiba',color); place(midRow,2,'yumi',color);
      place(midRow,6,'yumi',color); place(midRow,7,'kiba',color);
      for (let c=0;c<9;c++) place(frontRow,c,'hei',color);
    }
    setupSide('s', 8, 7, 6);
    setupSide('g', 0, 1, 2);
    return { cells, turn: 's' };
  }
  function cloneState(st) {
    return { cells: st.cells.map(stack => stack.map(p => ({type:p.type, color:p.color}))), turn: st.turn };
  }
  function topOf(state, r, c) { const st = state.cells[idx(r,c)]; return st.length ? st[st.length-1] : null; }
  function heightOf(state, r, c) { return state.cells[idx(r,c)].length; }

  const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
  const ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];
  const KING8 = DIAG.concat(ORTHO);

  function pieceDestinations(state, r, c) {
    const piece = topOf(state, r, c);
    if (!piece) return [];
    const f = fwd(piece.color);
    const enemy = enemyOf(piece.color);
    const results = [];
    function canLand(nr, nc) {
      if (!inB(nr,nc)) return false;
      const h = heightOf(state, nr, nc);
      if (h === 0) return true;
      const t = topOf(state, nr, nc);
      if (t.color === enemy) return true;
      return h < 3;
    }
    function tryStep(dr, dc) { const nr=r+dr, nc=c+dc; if (canLand(nr,nc)) results.push({r:nr,c:nc}); }
    function trySlide(dr, dc) {
      let nr=r+dr, nc=c+dc;
      while (inB(nr,nc)) {
        if (heightOf(state,nr,nc) === 0) { results.push({r:nr,c:nc}); }
        else { if (canLand(nr,nc)) results.push({r:nr,c:nc}); break; }
        nr+=dr; nc+=dc;
      }
    }
    switch (piece.type) {
      case 'sui': for (const [dr,dc] of KING8) tryStep(dr,dc); break;
      case 'taishou': for (const [dr,dc] of ORTHO) trySlide(dr,dc); for (const [dr,dc] of DIAG) tryStep(dr,dc); break;
      case 'yumi': for (const [dr,dc] of ORTHO) trySlide(dr,dc); break;
      case 'samurai': for (const [dr,dc] of [[f,-1],[f,0],[f,1],[-f,-1],[-f,1]]) tryStep(dr,dc); break;
      case 'ninja':
        for (const [dr,dc] of DIAG) {
          tryStep(dr,dc);
          const nr2=r+dr*2, nc2=c+dc*2;
          if (canLand(nr2,nc2)) results.push({r:nr2,c:nc2});
        }
        break;
      case 'kiba':
        for (const dcSign of [-1,1]) { const nr=r+2*f, nc=c+dcSign; if (canLand(nr,nc)) results.push({r:nr,c:nc}); }
        break;
      case 'hei': tryStep(f,0); break;
      case 'toride': break;
    }
    return results;
  }

  function applyMove(state, from, to) {
    const ns = cloneState(state);
    const fromStack = ns.cells[idx(from.r,from.c)];
    const moving = fromStack.pop();
    const toStack = ns.cells[idx(to.r,to.c)];
    let captured = null;
    if (toStack.length > 0 && toStack[toStack.length-1].color !== moving.color) captured = toStack.pop();
    toStack.push(moving);
    ns.turn = enemyOf(state.turn);
    return { state: ns, captured };
  }

  function genLegalMoves(state) {
    const moves = [];
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      const t = topOf(state, r, c);
      if (!t || t.color !== state.turn) continue;
      for (const d of pieceDestinations(state, r, c)) moves.push({ from:{r,c}, to:d });
    }
    return moves;
  }

  // ---------- AI ----------
  const VALUES = { sui:100000, taishou:900, yumi:600, samurai:500, ninja:450, kiba:400, hei:100, toride:200 };
  function evaluate(state) {
    let score = 0;
    for (let i=0;i<SIZE*SIZE;i++) {
      const stack = state.cells[i];
      for (let h=0; h<stack.length; h++) {
        const p = stack[h];
        let v = VALUES[p.type];
        if (p.type === 'sui') v = (h === stack.length-1) ? -100 : 350;
        score += p.color==='s' ? v : -v;
      }
    }
    return score;
  }
  function moveScore(state, m) {
    const t = topOf(state, m.to.r, m.to.c);
    if (t && t.color !== state.turn) return VALUES[t.type]*10;
    return 0;
  }
  function orderMoves(state, moves) { return moves.slice().sort((a,b) => moveScore(state,b) - moveScore(state,a)); }

  function negamax(state, depth, alpha, beta, colorMul) {
    const moves = genLegalMoves(state);
    if (moves.length === 0) return -99000 - depth;
    if (depth === 0) return colorMul * evaluate(state);
    const ordered = orderMoves(state, moves);
    let best = -Infinity;
    for (const m of ordered) {
      const { state: ns, captured } = applyMove(state, m.from, m.to);
      if (captured && captured.type === 'sui') return 99000 + depth;
      const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  function findBestMove(state, depth) {
    const moves = orderMoves(state, genLegalMoves(state));
    if (moves.length === 0) return null;
    const colorMul = state.turn === 's' ? 1 : -1;
    let bestMove = moves[0], bestVal = -Infinity, alpha=-Infinity, beta=Infinity;
    for (const m of moves) {
      const { state: ns, captured } = applyMove(state, m.from, m.to);
      if (captured && captured.type === 'sui') return m;
      const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
      if (val > bestVal) { bestVal = val; bestMove = m; }
      if (bestVal > alpha) alpha = bestVal;
    }
    return bestMove;
  }

  // ================= UI layer =================
  const KANJI = { sui:'帥', taishou:'将', samurai:'侍', ninja:'忍', kiba:'馬', yumi:'弓', hei:'兵', toride:'砦' };

  const boardEl = document.getElementById('board');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const backBtn = document.getElementById('back-btn');
  const cardS = document.getElementById('card-s');
  const cardG = document.getElementById('card-g');
  const nameS = document.getElementById('name-s');
  const nameG = document.getElementById('name-g');
  const statusS = document.getElementById('status-s');
  const statusG = document.getElementById('status-g');

  let state, mode, humanColor, aiColor, gameActive, selectedSquare, legalTargets, lastMove;
  let peer = null, conn = null, roomCode = null;
  const AI_DEPTH = 2;

  function setBoardDisabled(disabled) { boardEl.classList.toggle('disabled', disabled); }

  function renderBoard() {
    boardEl.innerHTML = '';
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      if (lastMove) {
        if (lastMove.from.r===r && lastMove.from.c===c) cell.classList.add('last-from');
        if (lastMove.to.r===r && lastMove.to.c===c) cell.classList.add('last-to');
      }
      if (selectedSquare && selectedSquare.r===r && selectedSquare.c===c) cell.classList.add('selected');
      const stack = state.cells[idx(r,c)];
      if (stack.length > 0) {
        const top = stack[stack.length-1];
        const span = document.createElement('span');
        span.className = 'piece ' + top.color;
        span.textContent = KANJI[top.type];
        cell.appendChild(span);
        if (stack.length > 1) {
          const badge = document.createElement('div');
          badge.className = 'stack-badge';
          badge.textContent = String(stack.length);
          cell.appendChild(badge);
          const bar = document.createElement('div');
          bar.className = 'buried-bar';
          for (let h=0; h<stack.length-1; h++) {
            const seg = document.createElement('span');
            seg.className = stack[h].color;
            bar.appendChild(seg);
          }
          cell.appendChild(bar);
        }
      }
      if (legalTargets) {
        const mv = legalTargets.find(m => m.to.r===r && m.to.c===c);
        if (mv) {
          const isCapture = stack.length > 0 && stack[stack.length-1].color !== state.turn;
          const dot = document.createElement('div');
          dot.className = 'dot-hint' + (isCapture ? ' capture' : '');
          cell.appendChild(dot);
        }
      }
      cell.addEventListener('click', () => onCellClick(r,c));
      boardEl.appendChild(cell);
    }
  }

  function updateHUD() {
    cardS.classList.toggle('active', state.turn === 's' && gameActive);
    cardG.classList.toggle('active', state.turn === 'g' && gameActive);
    if (mode === 'cpu') {
      nameS.textContent = '先手' + (humanColor === 's' ? '(あなた)' : '(CPU)');
      nameG.textContent = '後手' + (humanColor === 'g' ? '(あなた)' : '(CPU)');
    } else if (mode === 'online') {
      nameS.textContent = '先手' + (humanColor === 's' ? '(あなた)' : '(相手)');
      nameG.textContent = '後手' + (humanColor === 'g' ? '(あなた)' : '(相手)');
    } else {
      nameS.textContent = '先手';
      nameG.textContent = '後手';
    }
    statusS.textContent = '';
    statusG.textContent = '';
  }

  function clearSelection() { selectedSquare = null; legalTargets = null; }

  function onCellClick(r, c) {
    if (!gameActive) return;
    if ((mode === 'cpu' || mode === 'online') && state.turn !== humanColor) return;
    const top = topOf(state, r, c);

    if (legalTargets) {
      const mv = legalTargets.find(m => m.to.r===r && m.to.c===c);
      if (mv) { commitMove(mv); return; }
    }
    if (top && top.color === state.turn) {
      selectedSquare = { r, c };
      legalTargets = pieceDestinations(state, r, c).map(d => ({ from:{r,c}, to:d }));
      renderBoard();
    } else {
      clearSelection();
      renderBoard();
    }
  }

  function commitMove(move, broadcast = true) { HubUndo.push(state.turn);
    const mover = state.turn;
    const { state: ns, captured } = applyMove(state, move.from, move.to);
    state = ns;
    lastMove = move;
    clearSelection();
    if (mode === 'online' && broadcast && mover === humanColor && conn) {
      conn.send({ type: 'move', from: move.from, to: move.to });
    }
    renderBoard();
    updateHUD();
    if (captured && captured.type === 'sui') { endGame(mover, 'marshal'); return; }
    if (gameActive) checkNoMoves();
    if (gameActive) proceedTurn();
  }

  function checkNoMoves() {
    if (genLegalMoves(state).length === 0) { endGame(enemyOf(state.turn), 'nomoves'); }
  }

  function endGame(winner, reason) {
    gameActive = false;
    setBoardDisabled(true);
    let title;
    const text = reason === 'marshal' ? '帥を討ち取りました' : '相手が動かせる駒を失いました';
    if (mode === 'cpu') title = winner === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち';
    else if (mode === 'online') title = winner === humanColor ? 'あなたの勝ち！' : '相手の勝ち';
    else title = (winner === 's' ? '先手' : '後手') + 'の勝ち！';
    const buttons = mode === 'online'
      ? [
          { label: 'もう一度', primary: true, onClick: () => { if (conn) conn.send({ type: 'rematch' }); startGame('online', humanColor); } },
          { label: 'モード選択に戻る', primary: false, onClick: () => { cleanupPeer(); showModeSelect(); } }
        ]
      : [
          { label: 'もう一度', primary: true, onClick: () => startGame(mode, humanColor) },
          { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
        ];
    showOverlay(title, text, buttons);
  }

  function proceedTurn() {
    if (mode === 'cpu' && state.turn === aiColor) {
      setBoardDisabled(true);
      setTimeout(() => { if (gameActive && mode === 'cpu' && state.turn === aiColor) doAIMove(); }, 900);
    } else if (mode === 'online' && state.turn !== humanColor) {
      setBoardDisabled(true);
    } else {
      setBoardDisabled(false);
    }
  }

  function doAIMove() {
    if (!gameActive) return;
    const move = findBestMove(state, AI_DEPTH);
    if (move) commitMove(move);
  }

  // ---------- overlay screens ----------
  function showOverlay(title, text, buttons, extraHtml) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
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

  function showModeSelect() {
    cleanupPeer();
    gameActive = false;
    state = newGame();
    clearSelection(); lastMove = null;
    mode = null;
    renderBoard();
    updateHUD();
    cardS.classList.remove('active');
    cardG.classList.remove('active');
    showOverlay('軍議', '対戦モードを選んでください', [
      { label: '対人戦（同じ画面）', primary: true, onClick: () => startGame('pvp', 's') },
      { label: 'CPU戦', primary: true, onClick: showColorSelect },
      { label: 'オンライン対戦（別のPC）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: () => HubKit.showRules() }
    ]);
  }

  function showColorSelect() {
    showOverlay('CPU戦', 'あなたの手番を選んでください', [
      { label: '先手で始める', primary: true, onClick: () => startGame('cpu', 's') },
      { label: '後手で始める', primary: true, onClick: () => startGame('cpu', 'g') },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ]);
  }

  // ---------- online multiplayer (WebRTC via PeerJS) ----------
  function cleanupPeer() {
    if (conn) { try { conn.close(); } catch (e) {} conn = null; }
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
  }
  function randomCode(len = 1) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function showOnlineMenu() {
    showOverlay('オンライン対戦', 'インターネット経由で別のパソコンの人と対戦できます', [
      { label: '部屋を作る（ホスト）', primary: true, onClick: hostRoom },
      { label: '部屋に入る（参加）', primary: true, onClick: showJoinRoom },
      { label: '戻る', primary: false, onClick: showModeSelect }
    ]);
  }
  function setupConnection() {
    conn.on('data', handleRemoteData);
    conn.on('close', onPeerDisconnected);
    conn.on('error', onPeerDisconnected);
  }
  function onPeerDisconnected() {
    if (mode === 'online' && gameActive) {
      gameActive = false;
      setBoardDisabled(true);
      showOverlay('相手が切断しました', '通信が切れてしまいました', [
        { label: 'モード選択に戻る', primary: true, onClick: showModeSelect }
      ]);
    }
  }
  function handleRemoteData(data) { if (HubUndo.handle(data)) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'move') {
      const moves = genLegalMoves(state);
      const m = moves.find(mm => mm.from.r===data.from.r && mm.from.c===data.from.c && mm.to.r===data.to.r && mm.to.c===data.to.c);
      if (m) commitMove(m, false);
    } else if (data.type === 'rematch') {
      startGame('online', humanColor);
    }
  }
  function hostRoom() {
    cleanupPeer();
    roomCode = randomCode();
    showOverlay('オンライン対戦', '部屋を準備しています…', [
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ]);
    peer = new Peer('gungi-room-' + roomCode);
    // 1文字コードは他の部屋と重なることがあるので、使用中なら別の文字で作り直す
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && (window.__roomRetry = (window.__roomRetry || 0) + 1) <= 20) setTimeout(() => hostRoom(), 0); });
    peer.on('open', () => { window.__roomRetry = 0; });
    peer.on('open', () => {
      showOverlay(
        'このコードを相手に伝えてください',
        '相手が「部屋に入る」からコードを入力すると自動で対戦が始まります（あなたは先手です）',
        [{ label: 'キャンセル', primary: false, onClick: showModeSelect }],
        `<div id="room-code">${roomCode}</div>
         <button id="copy-code-btn" class="choice secondary">コードをコピー</button>
         <div id="conn-status">相手の参加を待っています…</div>`
      );
      const copyBtn = document.getElementById('copy-code-btn');
      if (copyBtn) {
        copyBtn.addEventListener('click', () => {
          navigator.clipboard.writeText(roomCode).then(() => {
            copyBtn.textContent = 'コピーしました！';
            setTimeout(() => { copyBtn.textContent = 'コードをコピー'; }, 1500);
          });
        });
      }
    });
    peer.on('connection', (c) => {
      conn = c;
      setupConnection();
      conn.on('open', () => startGame('online', 's'));
    });
    peer.on('error', () => {
      showOverlay('接続エラー', '部屋を作成できませんでした。もう一度お試しください。', [
        { label: '戻る', primary: true, onClick: showModeSelect }
      ]);
    });
  }
  function showJoinRoom() {
    cleanupPeer();
    showOverlay(
      '部屋に入る',
      'ホストから伝えられた1文字のコードを入力してください',
      [
        { label: '接続する', primary: true, onClick: joinRoom },
        { label: '戻る', primary: false, onClick: showModeSelect }
      ],
      `<input id="code-input" maxlength="1" placeholder="例: A" autocomplete="off" />`
    );
    const input = document.getElementById('code-input');
    if (input) { input.focus(); input.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); }); }
  }
  function joinRoom() {
    const input = document.getElementById('code-input');
    const code = input ? input.value.trim().toUpperCase() : '';
    if (!code) return;
    cleanupPeer();
    showOverlay('接続中…', 'ホストの部屋に接続しています', [
      { label: 'キャンセル', primary: false, onClick: showModeSelect }
    ]);
    peer = new Peer();
    peer.on('open', () => {
      conn = peer.connect('gungi-room-' + code, { reliable: true });
      setupConnection();
      conn.on('open', () => startGame('online', 'g'));
      conn.on('error', () => {
        showOverlay('接続エラー', 'コードが正しいか、ホストが待機しているか確認してください。', [
          { label: 'もう一度', primary: true, onClick: showJoinRoom },
          { label: '戻る', primary: false, onClick: showModeSelect }
        ]);
      });
    });
    peer.on('error', () => {
      showOverlay('接続エラー', 'コードが正しいか、ホストが待機しているか確認してください。', [
        { label: 'もう一度', primary: true, onClick: showJoinRoom },
        { label: '戻る', primary: false, onClick: showModeSelect }
      ]);
    });
  }

  function startGame(selectedMode, chosenHumanColor) { HubUndo.reset();
    mode = selectedMode;
    humanColor = chosenHumanColor;
    aiColor = enemyOf(humanColor);
    state = newGame();
    clearSelection(); lastMove = null;
    gameActive = true;
    renderBoard();
    updateHUD();
    hideOverlay();
    proceedTurn();
  }

  backBtn.addEventListener('click', showModeSelect);
  window.addEventListener('beforeunload', cleanupPeer);

  showModeSelect();
  // 一手戻る（common.js）にゲームの状態と通信のしかたを教える
  HubUndo.setup({
    peer: true,
    get: () => (gameActive ? ({ state, lastMove }) : null),
    set: s => { state = s.state; lastMove = s.lastMove; clearSelection(); gameActive = true; hideOverlay(); },
    refresh: () => { renderBoard(); updateHUD(); proceedTurn(); },
    mode: () => mode === 'online' ? 'online' : 'local', isHost: () => false, myId: () => humanColor,
    people: () => [['s','先手'],['g','後手']].map(([id, name]) => ({ id, name: mode === 'cpu' ? (id === aiColor ? 'CPU' : 'あなた') : name, cpu: mode === 'cpu' && id === aiColor })),
    active: () => gameActive && !document.getElementById('overlay').classList.contains('show'),
    sendPeer: m => { if (conn) { try { conn.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: () => hostRoom(), join: (n, c) => { showJoinRoom(); const i = document.getElementById('code-input'); if (i) i.value = c; joinRoom(); } });
})();
