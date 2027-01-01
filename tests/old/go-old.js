// 分離する前の go.html の本体（比べるための控え。編集しない）
(() => {
  // ================= Core Go engine (validated: capture/suicide/ko/scoring) =================
  const SIZE = 9;
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const NEI = [[-1,0],[1,0],[0,-1],[0,1]];
  function idx(r,c){return r*SIZE+c;}
  function inB(r,c){return r>=0&&r<SIZE&&c>=0&&c<SIZE;}
  function emptyBoard(){ return new Array(SIZE*SIZE).fill(EMPTY); }
  function opponent(p){ return p===BLACK?WHITE:BLACK; }
  function boardKey(board){ return board.join(''); }

  function groupAt(board, r, c) {
    const color = board[idx(r,c)];
    if (color === EMPTY) return null;
    const stones = [];
    const liberties = new Set();
    const seen = new Set([idx(r,c)]);
    const stack = [[r,c]];
    while (stack.length) {
      const [cr,cc] = stack.pop();
      stones.push([cr,cc]);
      for (const [dr,dc] of NEI) {
        const nr=cr+dr, nc=cc+dc;
        if (!inB(nr,nc)) continue;
        const v = board[idx(nr,nc)];
        if (v === EMPTY) liberties.add(idx(nr,nc));
        else if (v === color && !seen.has(idx(nr,nc))) { seen.add(idx(nr,nc)); stack.push([nr,nc]); }
      }
    }
    return { color, stones, liberties };
  }

  function playMove(board, r, c, color) {
    if (board[idx(r,c)] !== EMPTY) return null;
    const nb = board.slice();
    nb[idx(r,c)] = color;
    const enemy = opponent(color);
    let capturedCount = 0;
    const seenGroups = new Set();
    for (const [dr,dc] of NEI) {
      const nr=r+dr, nc=c+dc;
      if (!inB(nr,nc)) continue;
      if (nb[idx(nr,nc)] === enemy && !seenGroups.has(idx(nr,nc))) {
        const g = groupAt(nb, nr, nc);
        for (const [sr,sc] of g.stones) seenGroups.add(idx(sr,sc));
        if (g.liberties.size === 0) {
          for (const [gr,gc] of g.stones) nb[idx(gr,gc)] = EMPTY;
          capturedCount += g.stones.length;
        }
      }
    }
    const ownGroup = groupAt(nb, r, c);
    if (ownGroup.liberties.size === 0) return null;
    return { board: nb, captured: capturedCount };
  }

  function scoreBoard(board) {
    const visited = new Array(SIZE*SIZE).fill(false);
    let black = 0, white = 0;
    for (let i=0;i<SIZE*SIZE;i++) {
      if (board[i] === BLACK) black++;
      else if (board[i] === WHITE) white++;
    }
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      if (board[idx(r,c)] !== EMPTY || visited[idx(r,c)]) continue;
      const region = [];
      const borderColors = new Set();
      const stack = [[r,c]];
      visited[idx(r,c)] = true;
      while (stack.length) {
        const [cr,cc] = stack.pop();
        region.push([cr,cc]);
        for (const [dr,dc] of NEI) {
          const nr=cr+dr, nc=cc+dc;
          if (!inB(nr,nc)) continue;
          const v = board[idx(nr,nc)];
          if (v === EMPTY) { if (!visited[idx(nr,nc)]) { visited[idx(nr,nc)]=true; stack.push([nr,nc]); } }
          else borderColors.add(v);
        }
      }
      if (borderColors.size === 1) {
        const owner = borderColors.has(BLACK) ? BLACK : WHITE;
        if (owner === BLACK) black += region.length; else white += region.length;
        for (const [tr,tc] of region) territoryOwner[idx(tr,tc)] = owner;
      }
    }
    return { black, white };
  }
  let territoryOwner = new Array(SIZE*SIZE).fill(0);

  function legalMoves(board, color, history) {
    const moves = [];
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      if (board[idx(r,c)] !== EMPTY) continue;
      const res = playMove(board, r, c, color);
      if (!res) continue;
      if (history.has(boardKey(res.board))) continue;
      moves.push({ r, c, result: res });
    }
    return moves;
  }

  function countLibertiesAt(board, r, c) { const g = groupAt(board, r, c); return g ? g.liberties.size : 0; }

  function chooseAIMove(board, color, history) {
    const moves = legalMoves(board, color, history);
    if (moves.length === 0) return null;
    let best = null, bestScore = -Infinity;
    for (const m of moves) {
      let score = 0;
      score += m.result.captured * 1000;
      const ownLib = countLibertiesAt(m.result.board, m.r, m.c);
      if (ownLib === 1 && m.result.captured === 0) score -= 500;
      score += ownLib * 2;
      const enemy = opponent(color);
      const seen = new Set();
      for (const [dr,dc] of NEI) {
        const nr = m.r+dr, nc = m.c+dc;
        if (!inB(nr,nc)) continue;
        if (m.result.board[idx(nr,nc)] === enemy) {
          const key = idx(nr,nc);
          if (seen.has(key)) continue;
          const g = groupAt(m.result.board, nr, nc);
          for (const [sr,sc] of g.stones) seen.add(idx(sr,sc));
          if (g.liberties.size === 1) score += 30 * g.stones.length;
        }
      }
      let nearby = 0;
      for (let dr=-2; dr<=2; dr++) for (let dc=-2; dc<=2; dc++) {
        const nr=m.r+dr, nc=m.c+dc;
        if (inB(nr,nc) && board[idx(nr,nc)] !== EMPTY) nearby++;
      }
      score += Math.min(nearby, 4) * 3;
      score += Math.random() * 2;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return { move: best, score: bestScore };
  }

  // ================= UI layer =================
  const boardEl = document.getElementById('board');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const passBanner = document.getElementById('pass-banner');
  const backBtn = document.getElementById('back-btn');
  const passBtn = document.getElementById('pass-btn');
  const cardBlack = document.getElementById('card-black');
  const cardWhite = document.getElementById('card-white');
  const nameBlack = document.getElementById('name-black');
  const nameWhite = document.getElementById('name-white');
  const capsBlack = document.getElementById('caps-black');
  const capsWhite = document.getElementById('caps-white');

  let board, current, mode, humanColor, aiColor, gameActive, cellEls, stoneEls, history, passStreak, captures, lastMove, showingResult;
  let peer = null, conn = null, roomCode = null;
  const AI_PASS_THRESHOLD = 8;

  function buildBoardDOM() {
    boardEl.innerHTML = '';
    cellEls = Array.from({ length: SIZE }, () => Array(SIZE));
    stoneEls = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.addEventListener('click', () => onCellClick(r,c));
      boardEl.appendChild(cell);
      cellEls[r][c] = cell;
    }
  }

  function renderBoard() {
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      const cell = cellEls[r][c];
      const marks = cell.querySelectorAll('.territory-mark');
      marks.forEach(m => m.remove());
      const val = board[idx(r,c)];
      const existing = stoneEls[r][c];
      if (val === EMPTY) {
        if (existing) { existing.remove(); stoneEls[r][c] = null; }
        continue;
      }
      if (!existing) {
        const stone = document.createElement('div');
        stone.className = 'stone ' + (val===BLACK?'black':'white') + ' pop';
        cell.appendChild(stone);
        stoneEls[r][c] = stone;
      } else {
        const curColor = existing.classList.contains('black') ? BLACK : WHITE;
        if (curColor !== val) { existing.className = 'stone ' + (val===BLACK?'black':'white') + ' pop'; }
      }
      stoneEls[r][c].classList.toggle('last-move', !!(lastMove && lastMove.r===r && lastMove.c===c));
    }
  }

  function updateHUD() {
    cardBlack.classList.toggle('active', current === BLACK && gameActive);
    cardWhite.classList.toggle('active', current === WHITE && gameActive);
    capsBlack.textContent = 'アゲハマ: ' + captures.black;
    capsWhite.textContent = 'アゲハマ: ' + captures.white;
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
    passBtn.disabled = !gameActive || ((mode === 'cpu' || mode === 'online') && current !== humanColor);
  }

  function setBoardDisabled(disabled) { boardEl.classList.toggle('disabled', disabled); }

  function showPassBanner(text) {
    passBanner.textContent = text;
    passBanner.classList.add('show');
    setTimeout(() => passBanner.classList.remove("show"), 2000);
  }

  function onCellClick(r, c) {
    if (!gameActive) return;
    if ((mode === 'cpu' || mode === 'online') && current !== humanColor) return;
    if (board[idx(r,c)] !== EMPTY) return;
    const res = playMove(board, r, c, current);
    if (!res) return;
    if (history.has(boardKey(res.board))) return;
    applyPlacement(r, c, res, true);
  }

  function applyPlacement(r, c, res, broadcast) { HubUndo.push(current);
    const mover = current;
    captures[mover===BLACK?'black':'white'] += res.captured;
    board = res.board;
    history.add(boardKey(board));
    lastMove = { r, c };
    passStreak = 0;
    if (mode === 'online' && broadcast && mover === humanColor && conn) {
      conn.send({ type: 'move', r, c });
    }
    renderBoard();
    current = opponent(current);
    updateHUD();
    proceedTurn();
  }

  function doPass(broadcast) {
    if (!gameActive) return; HubUndo.push(current);
    showPassBanner((current===BLACK?'黒':'白') + 'はパスしました');
    if (mode === 'online' && broadcast && current === humanColor && conn) conn.send({ type: 'pass' });
    passStreak++;
    lastMove = null;
    current = opponent(current);
    updateHUD();
    if (passStreak >= 2) { endGame(); return; }
    proceedTurn();
  }

  passBtn.addEventListener('click', () => { if (!passBtn.disabled) doPass(true); });

  function proceedTurn() {
    if (!gameActive) return;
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
    if (!gameActive) return;
    const result = chooseAIMove(board, current, history);
    if (!result || (passStreak >= 1 && result.score < AI_PASS_THRESHOLD)) {
      doPass(false);
      return;
    }
    applyPlacement(result.move.r, result.move.c, result.move.result, false);
  }

  function endGame() {
    gameActive = false;
    setBoardDisabled(true);
    territoryOwner = new Array(SIZE*SIZE).fill(0);
    const score = scoreBoard(board);
    for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
      const owner = territoryOwner[idx(r,c)];
      if (owner) {
        const mark = document.createElement('div');
        mark.className = 'territory-mark ' + (owner===BLACK?'black':'white');
        cellEls[r][c].appendChild(mark);
      }
    }
    let title;
    const diff = score.black - score.white;
    let winner = diff > 0 ? BLACK : (diff < 0 ? WHITE : null);
    if (!winner) title = '引き分け！';
    else if (mode === 'cpu') title = winner === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち';
    else if (mode === 'online') title = winner === humanColor ? 'あなたの勝ち！' : '相手の勝ち';
    else title = (winner === BLACK ? '黒' : '白') + 'の勝ち！';
    const buttons = mode === 'online'
      ? [
          { label: 'もう一度', primary: true, onClick: () => { if (conn) conn.send({ type: 'rematch' }); startGame('online', humanColor); } },
          { label: 'モード選択に戻る', primary: false, onClick: () => { cleanupPeer(); showModeSelect(); } }
        ]
      : [
          { label: 'もう一度', primary: true, onClick: () => startGame(mode, humanColor) },
          { label: 'モード選択に戻る', primary: false, onClick: showModeSelect }
        ];
    showOverlay(title, `黒 ${score.black} - 白 ${score.white}（地＋石、中国式）`, buttons);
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
    captures = { black: 0, white: 0 };
    updateHUD();
    cardBlack.classList.remove('active');
    cardWhite.classList.remove('active');
    showOverlay('囲碁', '対戦モードを選んでください', [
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
      if (board[idx(data.r,data.c)] === EMPTY) {
        const res = playMove(board, data.r, data.c, current);
        if (res && !history.has(boardKey(res.board))) applyPlacement(data.r, data.c, res, false);
      }
    } else if (data.type === 'pass') {
      doPass(false);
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
    peer = new Peer('go-room-' + roomCode);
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
      conn = peer.connect('go-room-' + code, { reliable: true });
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
    history = new Set([boardKey(board)]);
    current = BLACK;
    passStreak = 0;
    captures = { black: 0, white: 0 };
    lastMove = null;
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
    get: () => (gameActive ? ({ board, current, history: [...history], passStreak, captures, lastMove }) : null),
    set: s => { board = s.board; current = s.current; history = new Set(s.history); passStreak = s.passStreak; captures = s.captures; lastMove = s.lastMove; gameActive = true; hideOverlay(); },
    refresh: () => { renderBoard(); updateHUD(); proceedTurn(); },
    mode: () => mode === 'online' ? 'online' : 'local', isHost: () => false, myId: () => humanColor,
    people: () => [[BLACK,'黒'],[WHITE,'白']].map(([id, name]) => ({ id, name: mode === 'cpu' ? (id === aiColor ? 'CPU' : 'あなた') : name, cpu: mode === 'cpu' && id === aiColor })),
    active: () => gameActive && !document.getElementById('overlay').classList.contains('show'),
    sendPeer: m => { if (conn) { try { conn.send(m); } catch (e) {} } }
  });
  // パーティ（ハブ）から開かれたときに、部屋の作り方・入り方を教える
  HubParty.register({ host: () => hostRoom(), join: (n, c) => { showJoinRoom(); const i = document.getElementById('code-input'); if (i) i.value = c; joinRoom(); } });
})();
