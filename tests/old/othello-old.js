// 比較用の控え。分離する前の games/othello.html（コミット dd0a669）の本体をそのまま写したもの。編集しない。
(() => {
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const DIRS = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  const WEIGHTS = [
    [120,-20,20,5,5,20,-20,120],
    [-20,-40,-5,-5,-5,-5,-40,-20],
    [20,-5,15,3,3,15,-5,20],
    [5,-5,3,3,3,3,-5,5],
    [5,-5,3,3,3,3,-5,5],
    [20,-5,15,3,3,15,-5,20],
    [-20,-40,-5,-5,-5,-5,-40,-20],
    [120,-20,20,5,5,20,-20,120]
  ];

  const boardEl = document.getElementById('board');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const passBanner = document.getElementById('pass-banner');
  const backBtn = document.getElementById('back-btn');
  const cardBlack = document.getElementById('card-black');
  const cardWhite = document.getElementById('card-white');
  const nameBlack = document.getElementById('name-black');
  const nameWhite = document.getElementById('name-white');
  const scoreBlack = document.getElementById('score-black');
  const scoreWhite = document.getElementById('score-white');

  let board, current, mode, humanColor, aiColor, gameActive, cellEls, discEls, currentMoves;
  let peer = null, conn = null, roomCode = null;

  function opponent(p) { return p === BLACK ? WHITE : BLACK; }
  function inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }

  function initialBoard() {
    const b = Array.from({ length: 8 }, () => Array(8).fill(EMPTY));
    b[3][3] = WHITE; b[3][4] = BLACK;
    b[4][3] = BLACK; b[4][4] = WHITE;
    return b;
  }

  function cloneBoard(b) { return b.map(row => row.slice()); }

  function getFlips(b, r, c, player) {
    if (b[r][c] !== EMPTY) return [];
    const opp = opponent(player);
    let all = [];
    for (const [dr, dc] of DIRS) {
      let nr = r + dr, nc = c + dc;
      const line = [];
      while (inBounds(nr, nc) && b[nr][nc] === opp) {
        line.push([nr, nc]);
        nr += dr; nc += dc;
      }
      if (line.length > 0 && inBounds(nr, nc) && b[nr][nc] === player) {
        all = all.concat(line);
      }
    }
    return all;
  }

  function validMoves(b, player) {
    const moves = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (b[r][c] !== EMPTY) continue;
        const flips = getFlips(b, r, c, player);
        if (flips.length > 0) moves.push({ r, c, flips });
      }
    }
    return moves;
  }

  function applyMoveToBoard(b, move, player) {
    const nb = cloneBoard(b);
    nb[move.r][move.c] = player;
    for (const [fr, fc] of move.flips) nb[fr][fc] = player;
    return nb;
  }

  function countDiscs(b) {
    let black = 0, white = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (b[r][c] === BLACK) black++;
      else if (b[r][c] === WHITE) white++;
    }
    return { black, white };
  }

  // ---------- AI ----------
  function evaluate(b, aiColor) {
    const opp = opponent(aiColor);
    let posScore = 0, myCount = 0, oppCount = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (b[r][c] === aiColor) { posScore += WEIGHTS[r][c]; myCount++; }
      else if (b[r][c] === opp) { posScore -= WEIGHTS[r][c]; oppCount++; }
    }
    const myMoves = validMoves(b, aiColor).length;
    const oppMoves = validMoves(b, opp).length;
    let mobilityScore = 0;
    if (myMoves + oppMoves > 0) mobilityScore = 100 * (myMoves - oppMoves) / (myMoves + oppMoves);
    let discScore = 0;
    if (myCount + oppCount > 0) discScore = 100 * (myCount - oppCount) / (myCount + oppCount);
    const emptyCount = 64 - myCount - oppCount;
    const discWeight = (64 - emptyCount) / 64;
    return posScore + mobilityScore * 2 + discScore * 3 * discWeight;
  }

  function finalScore(b, aiColor) {
    const opp = opponent(aiColor);
    const { black, white } = countDiscs(b);
    const diff = aiColor === BLACK ? black - white : white - black;
    return diff * 1000;
  }

  function orderMoves(moves) {
    return moves.slice().sort((a, b) => WEIGHTS[b.r][b.c] - WEIGHTS[a.r][a.c]);
  }

  function minimax(b, playerToMove, depth, alpha, beta, aiColor) {
    const moves = validMoves(b, playerToMove);
    if (depth <= 0) return evaluate(b, aiColor);
    if (moves.length === 0) {
      const oppMoves = validMoves(b, opponent(playerToMove));
      if (oppMoves.length === 0) return finalScore(b, aiColor);
      return minimax(b, opponent(playerToMove), depth - 1, alpha, beta, aiColor);
    }
    const ordered = orderMoves(moves);
    const maximizing = playerToMove === aiColor;
    let best = maximizing ? -Infinity : Infinity;
    for (const move of ordered) {
      const nb = applyMoveToBoard(b, move, playerToMove);
      const val = minimax(nb, opponent(playerToMove), depth - 1, alpha, beta, aiColor);
      if (maximizing) {
        best = Math.max(best, val);
        alpha = Math.max(alpha, val);
      } else {
        best = Math.min(best, val);
        beta = Math.min(beta, val);
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  function findBestMove(b, aiColor) {
    const moves = orderMoves(validMoves(b, aiColor));
    if (moves.length === 0) return null;
    const { black, white } = countDiscs(b);
    const emptyCount = 64 - black - white;
    const depth = emptyCount <= 10 ? emptyCount : 4;
    let bestMove = moves[0], bestVal = -Infinity;
    let alpha = -Infinity, beta = Infinity;
    for (const move of moves) {
      const nb = applyMoveToBoard(b, move, aiColor);
      const val = minimax(nb, opponent(aiColor), depth - 1, alpha, beta, aiColor);
      if (val > bestVal) { bestVal = val; bestMove = move; }
      alpha = Math.max(alpha, val);
    }
    return bestMove;
  }

  // ---------- DOM / rendering ----------
  function buildBoardDOM() {
    boardEl.innerHTML = '';
    cellEls = Array.from({ length: 8 }, () => Array(8));
    discEls = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.addEventListener('click', () => onCellClick(r, c));
        boardEl.appendChild(cell);
        cellEls[r][c] = cell;
      }
    }
  }

  function clearHints() {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const hint = cellEls[r][c].querySelector('.hint');
      if (hint) hint.remove();
    }
  }

  function showHints(moves) {
    clearHints();
    for (const m of moves) {
      const dot = document.createElement('div');
      dot.className = 'hint';
      cellEls[m.r][m.c].appendChild(dot);
    }
  }

  function flipDiscAnim(el, newColorClass) {
    el.style.transition = 'transform 0.16s ease-in';
    el.style.transform = 'scaleX(0)';
    setTimeout(() => {
      el.className = 'disc ' + newColorClass;
      requestAnimationFrame(() => {
        el.style.transition = 'transform 0.16s ease-out';
        el.style.transform = 'scaleX(1)';
      });
    }, 160);
  }

  function renderBoard(animate) {
    clearHints();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const val = board[r][c];
        const existing = discEls[r][c];
        if (val === EMPTY) {
          if (existing) { existing.remove(); discEls[r][c] = null; }
          continue;
        }
        const colorClass = val === BLACK ? 'black' : 'white';
        if (!existing) {
          const disc = document.createElement('div');
          disc.className = 'disc ' + colorClass + (animate ? ' pop' : '');
          cellEls[r][c].appendChild(disc);
          discEls[r][c] = disc;
        } else {
          const curColor = existing.classList.contains('black') ? 'black' : 'white';
          if (curColor !== colorClass) {
            if (animate) flipDiscAnim(existing, colorClass);
            else existing.className = 'disc ' + colorClass;
          }
        }
      }
    }
  }

  function updateHUD() {
    const { black, white } = countDiscs(board);
    scoreBlack.textContent = black;
    scoreWhite.textContent = white;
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

  function showPassBanner(player) {
    passBanner.textContent = (player === BLACK ? '黒' : '白') + 'はパスしました';
    passBanner.classList.add('show');
    setTimeout(() => passBanner.classList.remove("show"), 2000);
  }

  function setBoardDisabled(disabled) {
    boardEl.classList.toggle('disabled', disabled);
  }

  function onCellClick(r, c) {
    if (!gameActive) return;
    if ((mode === 'cpu' || mode === 'online') && current !== humanColor) return;
    const move = currentMoves.find(m => m.r === r && m.c === c);
    if (!move) return;
    applyMove(move);
  }

  function applyMove(move, broadcast = true) { HubUndo.push(current);
    const mover = current;
    board = applyMoveToBoard(board, move, current);
    current = opponent(current);
    renderBoard(true);
    updateHUD();
    if (mode === 'online' && broadcast && mover === humanColor && conn) {
      conn.send({ type: 'move', r: move.r, c: move.c });
    }
    proceedTurn();
  }

  function proceedTurn() {
    const moves = validMoves(board, current);
    if (moves.length === 0) {
      const otherMoves = validMoves(board, opponent(current));
      if (otherMoves.length === 0) {
        endGame();
        return;
      }
      showPassBanner(current);
      current = opponent(current);
      updateHUD();
      setTimeout(proceedTurn, 1600);
      return;
    }
    currentMoves = moves;
    if (mode === 'cpu' && current === aiColor) {
      setBoardDisabled(true);
      clearHints();
      setTimeout(() => { if (gameActive && mode === 'cpu' && current === aiColor) doAIMove(); }, 1000);
    } else if (mode === 'online' && current !== humanColor) {
      setBoardDisabled(true);
      clearHints();
    } else {
      setBoardDisabled(false);
      showHints(moves);
    }
  }

  function doAIMove() {
    const move = findBestMove(board, aiColor);
    if (move) applyMove(move);
  }

  function endGame() {
    gameActive = false;
    setBoardDisabled(true);
    clearHints();
    const { black, white } = countDiscs(board);
    let title;
    if (black === white) {
      title = '引き分け！';
    } else {
      const winner = black > white ? BLACK : WHITE;
      if (mode === 'cpu') {
        title = winner === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち';
      } else if (mode === 'online') {
        title = winner === humanColor ? 'あなたの勝ち！' : '相手の勝ち';
      } else {
        title = (winner === BLACK ? '黒' : '白') + 'の勝ち！';
      }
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
    showOverlay(title, `黒 ${black} - 白 ${white}`, buttons);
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

  function hideOverlay() {
    overlay.classList.remove('show');
  }

  function showModeSelect() {
    cleanupPeer();
    gameActive = false;
    board = initialBoard();
    if (!cellEls) buildBoardDOM();
    renderBoard(false);
    current = BLACK;
    mode = null;
    updateHUD();
    cardBlack.classList.remove('active');
    cardWhite.classList.remove('active');
    showOverlay('オセロ', '対戦モードを選んでください', [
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
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 見分けにくい文字は除外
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
      const move = currentMoves.find(m => m.r === data.r && m.c === data.c);
      if (move) applyMove(move, false);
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
    peer = new Peer('othello-room-' + roomCode);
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
      conn = peer.connect('othello-room-' + code, { reliable: true });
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
    board = initialBoard();
    current = BLACK;
    gameActive = true;
    if (!cellEls) buildBoardDOM();
    renderBoard(false);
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
