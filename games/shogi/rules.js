// 将棋のルールだけを書いたファイル。画面・通信・タイマーは使わない。
// ルールの計算は、分離する前のコードをそのまま移したもの（同じ動きかどうかは tests/ で確かめている）。
//
// state（ゲームの状態）の形：
//   board … 81個の配列。board[行 * 9 + 列] が { type, color, promoted } か null。行0が後手の側
//           type は p=歩 l=香 n=桂 s=銀 g=金 b=角 r=飛 k=玉。promoted は成っているか
//   turn  … 今の手番（'s'＝先手 か 'g'＝後手）
//   hand  … 持ち駒の数 { s: { p, l, n, s, g, b, r }, g: { … } }
//   last  … 最後の手 { from, to }（駒を打った手は from が null）。最初は null
// action（操作）の形：
//   { type: 'move', from: { r, c }, to: { r, c }, promote: 成るか }
//   { type: 'drop', pieceType: 'p' など, to: { r, c } }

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

// 状態の写しを作る
function cloneState(st) {
  return {
    board: st.board.map(p => p ? {type:p.type,color:p.color,promoted:p.promoted} : null),
    turn: st.turn,
    hand: { s:{...st.hand.s}, g:{...st.hand.g} }
  };
}

// 前に進む向き（先手は上、後手は下）
function fwd(color){ return color==='s' ? -1 : 1; }
function enemyOf(color){ return color==='s' ? 'g' : 's'; }
function promoZone(color){ return color==='s' ? [0,1,2] : [6,7,8]; }
function inPromoZone(color,row){ return promoZone(color).includes(row); }
// 一番奥の段
function farthest(color){ return color==='s' ? 0 : 8; }
// 奥の2段
function farthest2(color){ return color==='s' ? [0,1] : [7,8]; }

const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];
const KING8 = DIAG.concat(ORTHO);

// (r, c) の駒が動けるマスの一覧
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

// (r, c) が byColor の駒に狙われているか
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
// color の玉に王手がかかっているか
export function isInCheck(state, color) {
  const k = findKing(state.board, color);
  if (!k) return false;
  return isSquareAttacked(state.board, k.r, k.c, enemyOf(color));
}

const PROMOTABLE = ['p','l','n','s','b','r'];

// 盤の駒を動かす手の一覧（自分の玉が取られる手も入っている）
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

// 持ち駒を打つ手の一覧（二歩と、行き所のない駒は除く）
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

// 手を進めた後の新しい状態を返す
export function applyMove(state, move) {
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

// 指せる手の一覧（自分の玉が取られる手と、打ち歩詰めを除く）
export function genLegalMoves(state) {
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

// 内部の手を、やり取りする操作の形にする
export function toAction(m) {
  return m.type === 'drop'
    ? { type: 'drop', pieceType: m.pieceType, to: m.to }
    : { type: 'move', from: m.from, to: m.to, promote: m.promote };
}
// 内部の手と、届いた操作が同じ手か
function isSameMove(m, action) {
  if (m.type !== action.type || !sameSquare(m.to, action.to)) return false;
  return m.type === 'drop' ? m.pieceType === action.pieceType
    : sameSquare(m.from, action.from) && m.promote === action.promote;
}
// 2つのマスが同じか（届いた操作の形がおかしいときは false になる）
function sameSquare(a, b) { return !!a && !!b && a.r === b.r && a.c === b.c; }

// ---------- 全ゲーム共通の形（進行役が呼ぶ入り口） ----------
export const rules = {
  setup() { return { ...newGame(), last: null }; },

  // その席が今できる操作。自分の番でなければ空
  legalActions(state, seat) {
    if (seat !== state.turn || rules.result(state)) return [];
    return genLegalMoves(state).map(toAction);
  },

  // 操作を1つ進める。元の state は変えず、{ state, events } を返す。できない操作なら { error }
  apply(state, seat, action) {
    if (rules.result(state)) return { error: 'ゲームは終わっています' };
    if (seat !== state.turn) return { error: '自分の番ではありません' };
    const move = action && genLegalMoves(state).find(m => isSameMove(m, action));
    if (!move) return { error: 'その手は指せません' };

    const from = move.from || null, to = move.to;
    const next = { ...applyMove(state, move), last: { from, to } };
    const events = [move.type === 'drop'
      ? { type: 'drop', seat, pieceType: move.pieceType, to }
      : { type: 'move', seat, from, to, captured: move.captured ? move.captured.type : null, promote: move.promote }];
    const end = rules.result(next);
    if (end) events.push({ type: 'end', ...end });
    return { state: next, events };
  },

  // 勝敗。{ winner, reason } を返す（引き分けは winner が null）。まだ続くなら null
  result(state) {
    if (genLegalMoves(state).length > 0) return null;
    return isInCheck(state, state.turn)
      ? { winner: enemyOf(state.turn), reason: 'checkmate' }
      : { winner: null, reason: 'nomoves' };
  },

  // その席に見せてよい情報。隠す情報がないゲームなので、全員に同じものを見せる
  viewFor(state, seat) { return { ...structuredClone(state), me: seat }; }
};
