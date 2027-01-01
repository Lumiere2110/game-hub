// 分離する前の gomoku.html の本体（比べるための控え。編集しない）
(() => {
  const SIZE = 15;
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const DIRS4 = [[1,0],[0,1],[1,1],[1,-1]];

  const boardEl = document.getElementById('board');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const backBtn = document.getElementById('back-btn');
  const cardBlack = document.getElementById('card-black');
  const cardWhite = document.getElementById('card-white');
  const nameBlack = document.getElementById('name-black');
  const nameWhite = document.getElementById('name-white');

  let board, current, mode, humanColor, aiColor, gameActive, cellEls, stoneEls;
  let peer = null, conn = null, roomCode = null;

  function opponent(p) { return p === BLACK ? WHITE : BLACK; }
  function inBounds(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
  function emptyBoard() { return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY)); }

  // ---------- win detection ----------
  function checkWinAt(b, r, c, player) {
    for (const [dr, dc] of DIRS4) {
      const line = [[r, c]];
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc) && b[nr][nc] === player) { line.push([nr, nc]); nr += dr; nc += dc; }
      nr = r - dr; nc = c - dc;
      while (inBounds(nr, nc) && b[nr][nc] === player) { line.unshift([nr, nc]); nr -= dr; nc -= dc; }
      if (line.length >= 5) return line;
    }
    return null;
  }

  // ---------- AI (pattern scoring) ----------
  const SHAPE_SCORE = { five: 100000, openFour: 10000, four: 1500, openThree: 1200, three: 150, openTwo: 100, two: 15, one: 1 };

  function lineScore(b, r, c, dr, dc, player) {
    // count consecutive same-color including (r,c) as if player's stone is placed
    let count = 1;
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc) && b[nr][nc] === player) { count++; nr += dr; nc += dc; }
    const frontOpen = inBounds(nr, nc) && b[nr][nc] === EMPTY;
    let br = r - dr, bc = c - dc;
    while (inBounds(br, bc) && b[br][bc] === player) { count++; br -= dr; bc -= dc; }
    const backOpen = inBounds(br, bc) && b[br][bc] === EMPTY;
    const openEnds = (frontOpen ? 1 : 0) + (backOpen ? 1 : 0);
    if (count >= 5) return SHAPE_SCORE.five;
    if (count === 4) return openEnds === 2 ? SHAPE_SCORE.openFour : (openEnds === 1 ? SHAPE_SCORE.four : 0);
    if (count === 3) return openEnds === 2 ? SHAPE_SCORE.openThree : (openEnds === 1 ? SHAPE_SCORE.three : 0);
    if (count === 2) return openEnds === 2 ? SHAPE_SCORE.openTwo : (openEnds === 1 ? SHAPE_SCORE.two : 0);
    return openEnds > 0 ? SHAPE_SCORE.one : 0;
  }

  function evaluatePoint(b, r, c, player) {
    let total = 0;
    for (const [dr, dc] of DIRS4) total += lineScore(b, r, c, dr, dc, player);
    return total;
  }

  function candidateMoves(b) {
    const set = new Set();
    let any = false;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === EMPTY) continue;
      any = true;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && b[nr][nc] === EMPTY) set.add(nr * SIZE + nc);
      }
    }
    if (!any) return [{ r: (SIZE / 2) | 0, c: (SIZE / 2) | 0 }];
    return Array.from(set).map(v => ({ r: (v / SIZE) | 0, c: v % SIZE }));
  }

  function findBestMove(b, aiC) {
    const humanC = opponent(aiC);
    const moves = candidateMoves(b);
    let best = moves[0], bestScore = -Infinity;
    for (const m of moves) {
      const myScore = evaluatePoint(b, m.r, m.c, aiC);
      const oppScore = evaluatePoint(b, m.r, m.c, humanC);
      const score = myScore >= SHAPE_SCORE.five ? Infinity : myScore + oppScore * 1.05;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  // ---------- DOM / rendering ----------
  function buildBoardDOM() {
    boardEl.innerHTML = '';
    cellEls = Array.from({ length: SIZE }, () => Array(SIZE));
    stoneEls = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        const hint = document.createElement('div');
        hint.className = 'hint';
        cell.appendChild(hint);
        cell.addEventListener('click', () => onCellClick(r, c));
        boardEl.appendChild(cell);
        cellEls[r][c] = cell;
      }
    }
  }

  function renderBoard() {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const val = board[r][c];
        const existing = stoneEls[r][c];
        if (val === EMPTY) {
          if (existing) { existing.remove(); stoneEls[r][c] = null; }
          continue;
        }
        if (!existing) {
          const stone = document.createElement('div');
          stone.className = 'stone ' + (val === BLACK ? 'black' : 'white') + ' pop';
          cellEls[r][c].appendChild(stone);
          stoneEls[r][c] = stone;
        }
      }
    }
  }

  function highlightWin(line) {
    for (const [r, c] of line) {
      if (stoneEls[r][c]) stoneEls[r][c].classList.add('win');
    }
  }

  function updateHUD() {
    cardBlack.classList.toggle('active', current === BLACK && gameActive);
    cardWhite.classList.toggle('active', current === WHITE && gameActive);
    if (mode === 'cpu') {
      nameBlack.textContent = '黒' + (humanColor === BLACK ? '(あなた)' : '(CPU)');
      nameWhite.textContent = '白' + (humanColor === WHITE ? '(あなた)' : '(CPU)');
    } else if (mode === 'online') {
      nameBlack.textContent = '黒' + (humanColor === BLACK ? '(あなた)' : '(相手)');
      nameWhite.textContent = '白' + (humanColor === WHITE ? '(あなた)' : '(相手)');
    } else {
      nameBlack.textContent = '黒';
      nameWhite.textContent = '白';
    }
  }

  function setBoardDisabled(disabled) {
    boardEl.classList.toggle('disabled', disabled);
  }

  function onCellClick(r, c) {
    if (!gameActive) return;
    if ((mode === 'cpu' || mode === 'online') && current !== humanColor) return;
    if (board[r][c] !== EMPTY) return;
    applyMove(r, c);
  }

  function applyMove(r, c, broadcast = true) { HubUndo.push(current);
    const mover = current;
    board[r][c] = mover;
    renderBoard();
    if (mode === 'online' && broadcast && mover === humanColor && conn) {
      conn.send({ type: 'move', r, c });
    }
    const winLine = checkWinAt(board, r, c, mover);
    if (winLine) {
      endGame(mover, winLine);
      return;
    }
    if (candidateMoves(board).length === 0 && !hasEmpty()) {
      endGame(null, null);
      return;
    }
    current = opponent(current);
    updateHUD();
    proceedTurn();
  }

  function hasEmpty() {
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (board[r][c] === EMPTY) return true;
    return false;
  }

  function proceedTurn() {
    if (mode === 'cpu' && current === aiColor) {
      setBoardDisabled(true);
      setTimeout(() => { if (gameActive && mode === 'cpu' && current === aiColor) doAIMove(); }, 1000);
    } else if (mode === 'online' && current !== humanColor) {
      setBoardDisabled(true);
    } else {
      setBoardDisabled(false);
    }
  }

  function doAIMove() {
    const move = findBestMove(board, aiColor);
    if (move) applyMove(move.r, move.c);
  }

  function endGame(winner, winLine) {
    gameActive = false;
    setBoardDisabled(true);
    if (winLine) highlightWin(winLine);
    let title;
    if (!winner) {
      title = '引き分け！';
    } else if (mode === 'cpu') {
      title = winner === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち';
    } else if (mode === 'online') {
      title = winner === humanColor ? 'あなたの勝ち！' : '相手の勝ち';
    } else {
      title = (winner === BLACK ? '黒' : '白') + 'の勝ち！';
    }
    const buttons = mode === 'online'
      ? [
          { label: 'もう一度', primary: true, onClick: () => { if (conn) conn.send({ type: 'rematch' }); startGame('online', humanColor); } },
          { label: 'モード選択に戻る', primary: false, onClick: () => { cleanupPeer(); showModeSelect(); } }
        ]
      : [
          { label: 'もう一度', primary: true, onClick: () => startGame(mode, humanColor) },
          { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
        ];
    showOverlay(title, winner ? '' : '盤面が埋まりました', buttons);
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
    board = emptyBoard();
    if (!cellEls) buildBoardDOM();
    renderBoard();
    current = BLACK;
    mode = null;
    updateHUD();
    cardBlack.classList.remove('active');
    cardWhite.classList.remove('active');
    showOverlay('五目並べ', '対戦モードを選んでください', [
      { label: '対人戦（同じ画面）', primary: true, onClick: () => startGame('pvp', BLACK) },
      { label: 'CPU戦', primary: true, onClick: showColorSelect },
      { label: 'オンライン対戦（別のPC）', primary: true, onClick: showOnlineMenu },
      { label: 'ルール説明', primary: false, onClick: () => HubKit.showRules() }
    ]);
  }

  function showColorSelect() {
    showOverlay('CPU戦', 'あなたの色を選んでください', [
      { label: '黒（先手）で始める', primary: true, onClick: () => startGame('cpu', BLACK) },
      { label: '白（後手）で始める', primary: true, onClick: () => startGame('cpu', WHITE) },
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
      if (board[data.r][data.c] === EMPTY) applyMove(data.r, data.c, false);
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
    peer = new Peer('gomoku-room-' + roomCode);
    // 1文字コードは他の部屋と重なることがあるので、使用中なら別の文字で作り直す
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && (window.__roomRetry = (window.__roomRetry || 0) + 1) <= 20) setTimeout(() => hostRoom(), 0); });
    peer.on('open', () => { window.__roomRetry = 0; });
    peer.on('open', () => {
      showOverlay(
        'このコードを相手に伝えてください',
        '相手が「部屋に入る」からコードを入力すると自動で対戦が始まります（あなたは黒番です）',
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
      conn.on('open', () => startGame('online', BLACK));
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
    if (input) {
      input.focus();
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
    }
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
      conn = peer.connect('gomoku-room-' + code, { reliable: true });
      setupConnection();
      conn.on('open', () => startGame('online', WHITE));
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
    aiColor = opponent(humanColor);
    board = emptyBoard();
    current = BLACK;
    gameActive = true;
    if (!cellEls) buildBoardDOM();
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
    get: () => (gameActive ? ({ board, current }) : null),
    set: s => { board = s.board; current = s.current; gameActive = true; hideOverlay(); },
    refresh: () => { renderBoard(); updateHUD(); proceedTurn(); },
    mode: () => mode === 'online' ? 'online' : 'local', isHost: () => false, myId: () => humanColor,
    people: () => [[BLACK,'黒'],[WHITE,'白']].map(([id, name]) => ({ id, name: mode === 'cpu' ? (id === aiColor ? 'CPU' : 'あなた') : name, cpu: mode === 'cpu' && id === aiColor })),
    active: () => gameActive && !document.getElementById('overlay').classList.contains('show'),
    sendPeer: m => { if (conn) { try { conn.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: () => hostRoom(), join: (n, c) => { showJoinRoom(); const i = document.getElementById('code-input'); if (i) i.value = c; joinRoom(); } });
})();
