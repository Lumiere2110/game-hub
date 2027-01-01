// 分離する前の shogi.html の本体（比べるための控え。編集しない）
(() => {
  // ================= Core shogi engine (validated: perft(1)=30, nifu/forced-promo/uchifuzume checked) =================
  function idx(r,c){return r*9+c;}
  function inB(r,c){return r>=0&&r<9&&c>=0&&c<9;}

  function newGame() {
    const board = new Array(81).fill(null);
    const back = ['l','n','s','g','k','g','s','n','l'];
    for (let c=0;c<9;c++) {
      board[idx(0,c)] = { type: back[c], color:'g', promoted:false };
      board[idx(2,c)] = { type:'p', color:'g', promoted:false };
      board[idx(6,c)] = { type:'p', color:'s', promoted:false };
      board[idx(8,c)] = { type: back[c], color:'s', promoted:false };
    }
    board[idx(1,1)] = { type:'r', color:'g', promoted:false };
    board[idx(1,7)] = { type:'b', color:'g', promoted:false };
    board[idx(7,1)] = { type:'b', color:'s', promoted:false };
    board[idx(7,7)] = { type:'r', color:'s', promoted:false };
    return { board, turn: 's', hand: { s:{p:0,l:0,n:0,s:0,g:0,b:0,r:0}, g:{p:0,l:0,n:0,s:0,g:0,b:0,r:0} } };
  }

  function cloneState(st) {
    return {
      board: st.board.map(p => p ? {type:p.type,color:p.color,promoted:p.promoted} : null),
      turn: st.turn,
      hand: { s:{...st.hand.s}, g:{...st.hand.g} }
    };
  }

  function fwd(color){ return color==='s' ? -1 : 1; }
  function enemyOf(color){ return color==='s' ? 'g' : 's'; }
  function promoZone(color){ return color==='s' ? [0,1,2] : [6,7,8]; }
  function inPromoZone(color,row){ return promoZone(color).includes(row); }
  function farthest(color){ return color==='s' ? 0 : 8; }
  function farthest2(color){ return color==='s' ? [0,1] : [7,8]; }

  const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
  const ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];
  const KING8 = DIAG.concat(ORTHO);

  function pieceTargets(board, piece, r, c) {
    const results = [];
    const color = piece.color;
    const f = fwd(color);
    const enemy = enemyOf(color);
    function tryStep(dr,dc) {
      const nr=r+dr, nc=c+dc;
      if (!inB(nr,nc)) return;
      const t = board[idx(nr,nc)];
      if (!t || t.color===enemy) results.push({r:nr,c:nc,captured:t});
    }
    function trySlide(dr,dc) {
      let nr=r+dr, nc=c+dc;
      while (inB(nr,nc)) {
        const t = board[idx(nr,nc)];
        if (!t) results.push({r:nr,c:nc,captured:null});
        else { if (t.color===enemy) results.push({r:nr,c:nc,captured:t}); break; }
        nr+=dr; nc+=dc;
      }
    }
    const GOLD = [[f,-1],[f,0],[f,1],[0,-1],[0,1],[-f,0]];
    const SILVER = [[f,-1],[f,0],[f,1],[-f,-1],[-f,1]];
    const t = piece.type, promoted = piece.promoted;
    if (t==='k') { for (const [dr,dc] of KING8) tryStep(dr,dc); }
    else if (t==='g') { for (const [dr,dc] of GOLD) tryStep(dr,dc); }
    else if (t==='p') { if (promoted) { for (const [dr,dc] of GOLD) tryStep(dr,dc); } else tryStep(f,0); }
    else if (t==='s') { if (promoted) { for (const [dr,dc] of GOLD) tryStep(dr,dc); } else { for (const [dr,dc] of SILVER) tryStep(dr,dc); } }
    else if (t==='n') { if (promoted) { for (const [dr,dc] of GOLD) tryStep(dr,dc); } else { tryStep(2*f,-1); tryStep(2*f,1); } }
    else if (t==='l') { if (promoted) { for (const [dr,dc] of GOLD) tryStep(dr,dc); } else trySlide(f,0); }
    else if (t==='b') { for (const [dr,dc] of DIAG) trySlide(dr,dc); if (promoted) for (const [dr,dc] of ORTHO) tryStep(dr,dc); }
    else if (t==='r') { for (const [dr,dc] of ORTHO) trySlide(dr,dc); if (promoted) for (const [dr,dc] of DIAG) tryStep(dr,dc); }
    return results;
  }

  function isSquareAttacked(board, r, c, byColor) {
    for (let i=0;i<81;i++) {
      const p = board[i];
      if (!p || p.color !== byColor) continue;
      const pr = (i/9)|0, pc = i%9;
      const targets = pieceTargets(board, p, pr, pc);
      if (targets.some(t => t.r===r && t.c===c)) return true;
    }
    return false;
  }

  function findKing(board, color) {
    for (let i=0;i<81;i++) { const p=board[i]; if (p && p.type==='k' && p.color===color) return {r:(i/9)|0,c:i%9}; }
    return null;
  }
  function isInCheck(state, color) {
    const k = findKing(state.board, color);
    if (!k) return false;
    return isSquareAttacked(state.board, k.r, k.c, enemyOf(color));
  }

  const PROMOTABLE = ['p','l','n','s','b','r'];

  function genPseudoBoardMoves(state) {
    const moves = [];
    const board = state.board, color = state.turn;
    for (let r=0;r<9;r++) for (let c=0;c<9;c++) {
      const p = board[idx(r,c)];
      if (!p || p.color !== color) continue;
      const targets = pieceTargets(board, p, r, c);
      for (const t of targets) {
        const canPromote = PROMOTABLE.includes(p.type) && !p.promoted && (inPromoZone(color,r) || inPromoZone(color,t.r));
        if (canPromote) {
          const forced = ((p.type==='p'||p.type==='l') && t.r===farthest(color)) ||
                         (p.type==='n' && farthest2(color).includes(t.r));
          if (forced) {
            moves.push({type:'move', from:{r,c}, to:{r:t.r,c:t.c}, piece:p, captured:t.captured, promote:true});
          } else {
            moves.push({type:'move', from:{r,c}, to:{r:t.r,c:t.c}, piece:p, captured:t.captured, promote:false});
            moves.push({type:'move', from:{r,c}, to:{r:t.r,c:t.c}, piece:p, captured:t.captured, promote:true});
          }
        } else {
          moves.push({type:'move', from:{r,c}, to:{r:t.r,c:t.c}, piece:p, captured:t.captured, promote:false});
        }
      }
    }
    return moves;
  }

  function genPseudoDropMoves(state) {
    const moves = [];
    const board = state.board, color = state.turn;
    const hand = state.hand[color];
    for (const pieceType of Object.keys(hand)) {
      if (hand[pieceType] <= 0) continue;
      for (let r=0;r<9;r++) for (let c=0;c<9;c++) {
        if (board[idx(r,c)]) continue;
        if (pieceType==='p') {
          if (r===farthest(color)) continue;
          let nifu = false;
          for (let rr=0;rr<9;rr++) { const q=board[idx(rr,c)]; if (q && q.color===color && q.type==='p' && !q.promoted) { nifu=true; break; } }
          if (nifu) continue;
        } else if (pieceType==='l') {
          if (r===farthest(color)) continue;
        } else if (pieceType==='n') {
          if (farthest2(color).includes(r)) continue;
        }
        moves.push({type:'drop', pieceType, to:{r,c}, color});
      }
    }
    return moves;
  }

  function applyMove(state, move) {
    const ns = cloneState(state);
    const board = ns.board;
    if (move.type === 'move') {
      const { from, to, piece, captured, promote } = move;
      board[idx(from.r,from.c)] = null;
      const placed = { type: piece.type, color: piece.color, promoted: piece.promoted || promote };
      board[idx(to.r,to.c)] = placed;
      if (captured) ns.hand[state.turn][captured.type] += 1;
    } else {
      const { pieceType, to, color } = move;
      board[idx(to.r,to.c)] = { type: pieceType, color, promoted:false };
      ns.hand[color][pieceType] -= 1;
    }
    ns.turn = enemyOf(state.turn);
    return ns;
  }

  function genLegalMoves(state) {
    const pseudo = genPseudoBoardMoves(state).concat(genPseudoDropMoves(state));
    const legal = [];
    for (const m of pseudo) {
      const ns = applyMove(state, m);
      if (isInCheck(ns, state.turn)) continue;
      if (m.type === 'drop' && m.pieceType === 'p') {
        if (isInCheck(ns, ns.turn)) {
          const oppMoves = genLegalMoves(ns);
          if (oppMoves.length === 0) continue;
        }
      }
      legal.push(m);
    }
    return legal;
  }

  // ---------- Evaluation & AI ----------
  const BASE_VALUE = { p:100, l:300, n:350, s:500, g:550, b:800, r:1000, k:0 };
  function pieceValue(piece) {
    if (!piece.promoted) return BASE_VALUE[piece.type];
    if (piece.type==='b') return 1050;
    if (piece.type==='r') return 1250;
    return 550;
  }
  function evaluate(state) {
    let score = 0;
    for (const p of state.board) { if (!p) continue; const v = pieceValue(p); score += p.color==='s' ? v : -v; }
    for (const t of Object.keys(state.hand.s)) score += state.hand.s[t] * BASE_VALUE[t];
    for (const t of Object.keys(state.hand.g)) score -= state.hand.g[t] * BASE_VALUE[t];
    return score;
  }
  function moveOrderScore(m) {
    if (m.type==='drop') return m.pieceType==='p' ? -10 : 50;
    let s = m.promote ? 400 : 0;
    if (m.captured) s += pieceValue(m.captured)*10 - pieceValue(m.piece);
    return s;
  }
  function orderMoves(moves) { return moves.slice().sort((a,b)=>moveOrderScore(b)-moveOrderScore(a)); }

  function negamax(state, depth, alpha, beta, colorMul) {
    const moves = genLegalMoves(state);
    if (moves.length === 0) return isInCheck(state, state.turn) ? -100000 - depth : 0;
    if (depth === 0) return colorMul * evaluate(state);
    const ordered = orderMoves(moves);
    let best = -Infinity;
    for (const m of ordered) {
      const ns = applyMove(state, m);
      const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  function findBestMove(state, depth) {
    const moves = orderMoves(genLegalMoves(state));
    if (moves.length===0) return null;
    const colorMul = state.turn==='s' ? 1 : -1;
    let bestMove=moves[0], bestVal=-Infinity, alpha=-Infinity, beta=Infinity;
    for (const m of moves) {
      const ns = applyMove(state, m);
      const val = -negamax(ns, depth-1, -beta, -alpha, -colorMul);
      if (val>bestVal) { bestVal=val; bestMove=m; }
      if (bestVal>alpha) alpha=bestVal;
    }
    return bestMove;
  }

  // ================= UI layer =================
  const KANJI = { p:'歩', l:'香', n:'桂', s:'銀', g:'金', b:'角', r:'飛', k:'王' };
  const KANJI_GOTE_KING = '玉';
  const KANJI_PROMOTED = { p:'と', l:'杏', n:'圭', s:'全', b:'馬', r:'龍' };
  const HAND_ORDER = ['r','b','g','s','n','l','p'];

  function glyphFor(piece) {
    if (piece.type === 'k') return piece.color === 's' ? KANJI.k : KANJI_GOTE_KING;
    if (piece.promoted) return KANJI_PROMOTED[piece.type];
    return KANJI[piece.type];
  }

  const boardEl = document.getElementById('board');
  const handGEl = document.getElementById('hand-g');
  const handSEl = document.getElementById('hand-s');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButtons = document.getElementById('overlay-buttons');
  const overlayExtra = document.getElementById('overlay-extra');
  const backBtn = document.getElementById('back-btn');
  const cardG = document.getElementById('card-g');
  const cardS = document.getElementById('card-s');
  const nameG = document.getElementById('name-g');
  const nameS = document.getElementById('name-s');
  const statusG = document.getElementById('status-g');
  const statusS = document.getElementById('status-s');

  let state, mode, humanColor, aiColor, gameActive, selectedSquare, selectedDrop, legalTargets, lastMove;
  let peer = null, conn = null, roomCode = null;
  const AI_DEPTH = 3;

  function setBoardDisabled(disabled) { boardEl.classList.toggle('disabled', disabled); }

  function renderHand(color) {
    const el = color === 's' ? handSEl : handGEl;
    el.innerHTML = '';
    const hand = state.hand[color];
    const canInteract = gameActive && state.turn === color && !((mode === 'cpu' || mode === 'online') && state.turn !== humanColor);
    for (const t of HAND_ORDER) {
      const cnt = hand[t];
      if (cnt <= 0) continue;
      const btn = document.createElement('div');
      btn.className = 'hand-piece' + (color==='g' ? ' gote' : '');
      if (!canInteract) btn.classList.add('disabled');
      if (selectedDrop && selectedDrop.color===color && selectedDrop.pieceType===t) btn.classList.add('selected');
      const glyphSpan = document.createElement('span');
      glyphSpan.textContent = KANJI[t];
      if (color==='g') glyphSpan.style.display = 'inline-block';
      if (color==='g') glyphSpan.style.transform = 'rotate(180deg)';
      btn.appendChild(glyphSpan);
      const cntSpan = document.createElement('span');
      cntSpan.className = 'cnt';
      cntSpan.textContent = 'x' + cnt;
      btn.appendChild(cntSpan);
      btn.addEventListener('click', () => onHandClick(color, t));
      el.appendChild(btn);
    }
  }

  function renderBoard() {
    boardEl.innerHTML = '';
    const checkColor = isInCheck(state, state.turn) ? state.turn : null;
    for (let r=0;r<9;r++) {
      for (let c=0;c<9;c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        if (lastMove) {
          if (lastMove.type==='move' && lastMove.from.r===r && lastMove.from.c===c) cell.classList.add('last-from');
          if (lastMove.to.r===r && lastMove.to.c===c) cell.classList.add('last-to');
        }
        if (selectedSquare && selectedSquare.r===r && selectedSquare.c===c) cell.classList.add('selected');
        const p = state.board[idx(r,c)];
        if (p) {
          if (checkColor && p.type==='k' && p.color===checkColor) cell.classList.add('check');
          const span = document.createElement('span');
          span.className = 'piece ' + p.color + (p.promoted ? ' promoted' : '');
          span.textContent = glyphFor(p);
          cell.appendChild(span);
        }
        if (legalTargets) {
          const mv = legalTargets.find(m => m.to.r===r && m.to.c===c);
          if (mv) {
            const dot = document.createElement('div');
            dot.className = 'dot-hint' + (mv.type==='move' && mv.captured ? ' capture' : '');
            cell.appendChild(dot);
          }
        }
        cell.addEventListener('click', () => onCellClick(r,c));
        boardEl.appendChild(cell);
      }
    }
    renderHand('s');
    renderHand('g');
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
    statusS.textContent = gameActive && state.turn==='s' && isInCheck(state,'s') ? '王手！' : '';
    statusG.textContent = gameActive && state.turn==='g' && isInCheck(state,'g') ? '王手！' : '';
  }

  function clearSelection() { selectedSquare = null; selectedDrop = null; legalTargets = null; }

  function onHandClick(color, pieceType) {
    if (!gameActive) return;
    if (state.turn !== color) return;
    if ((mode === 'cpu' || mode === 'online') && state.turn !== humanColor) return;
    if (selectedDrop && selectedDrop.color===color && selectedDrop.pieceType===pieceType) { clearSelection(); renderBoard(); return; }
    selectedSquare = null;
    selectedDrop = { color, pieceType };
    legalTargets = genLegalMoves(state).filter(m => m.type==='drop' && m.pieceType===pieceType);
    renderBoard();
  }

  function onCellClick(r, c) {
    if (!gameActive) return;
    if ((mode === 'cpu' || mode === 'online') && state.turn !== humanColor) return;
    const clickedPiece = state.board[idx(r,c)];

    if (legalTargets) {
      const candidates = legalTargets.filter(m => m.to.r===r && m.to.c===c);
      if (candidates.length > 0) {
        if (candidates.length > 1) {
          showPromotionPicker(candidates);
        } else {
          commitMove(candidates[0]);
        }
        return;
      }
    }
    if (clickedPiece && clickedPiece.color === state.turn) {
      selectedDrop = null;
      selectedSquare = { r, c };
      legalTargets = genLegalMoves(state).filter(m => m.type==='move' && m.from.r===r && m.from.c===c);
      renderBoard();
    } else {
      clearSelection();
      renderBoard();
    }
  }

  function showPromotionPicker(candidates) {
    const promoteMove = candidates.find(m => m.promote);
    const plainMove = candidates.find(m => !m.promote);
    overlayTitle.textContent = '成りますか？';
    overlayText.textContent = '';
    overlayExtra.innerHTML = '';
    overlayButtons.innerHTML = '';
    const mk = (label, mv) => {
      const btn = document.createElement('button');
      btn.className = 'choice';
      btn.textContent = label;
      btn.addEventListener('click', () => { overlay.classList.remove('show'); commitMove(mv); });
      overlayButtons.appendChild(btn);
    };
    mk('成る', promoteMove);
    mk('成らない', plainMove);
    overlay.classList.add('show');
  }

  function commitMove(move, broadcast = true) { HubUndo.push(state.turn);
    const mover = state.turn;
    state = applyMove(state, move);
    lastMove = move;
    clearSelection();
    if (mode === 'online' && broadcast && mover === humanColor && conn) {
      conn.send({ type: 'move', payload: move });
    }
    renderBoard();
    updateHUD();
    checkGameEnd();
    if (gameActive) proceedTurn();
  }

  function checkGameEnd() {
    const moves = genLegalMoves(state);
    if (moves.length === 0) {
      gameActive = false;
      setBoardDisabled(true);
      const inCheck = isInCheck(state, state.turn);
      let title, text;
      if (inCheck) {
        const winner = enemyOf(state.turn);
        text = (winner === 's' ? '先手' : '後手') + 'の勝ち（詰み）';
        if (mode === 'cpu') title = winner === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち';
        else if (mode === 'online') title = winner === humanColor ? 'あなたの勝ち！' : '相手の勝ち';
        else title = (winner === 's' ? '先手' : '後手') + 'の勝ち！';
      } else {
        title = '引き分け';
        text = '動かせる駒がありません';
      }
      showResult(title, text);
    }
  }

  function showResult(title, text) {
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
    showOverlay('将棋', '対戦モードを選んでください', [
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
      const p = data.payload;
      const moves = genLegalMoves(state);
      let m;
      if (p.type === 'drop') {
        m = moves.find(mm => mm.type==='drop' && mm.pieceType===p.pieceType && mm.to.r===p.to.r && mm.to.c===p.to.c);
      } else {
        m = moves.find(mm => mm.type==='move' && mm.from.r===p.from.r && mm.from.c===p.from.c &&
                              mm.to.r===p.to.r && mm.to.c===p.to.c && !!mm.promote===!!p.promote);
      }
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
    peer = new Peer('shogi-room-' + roomCode);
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
      conn = peer.connect('shogi-room-' + code, { reliable: true });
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
