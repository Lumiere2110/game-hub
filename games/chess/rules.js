// チェスのルールだけを書いたファイル。画面・通信・タイマーは使わない。
// ルールの計算は、分離する前のコードをそのまま移したもの（同じ動きかどうかは tests/ で確かめている）。
//
// state（ゲームの状態）の形：
//   board    … 64個の配列。board[行 * 8 + 列] が { type, color } か null。行0が黒の側
//              type は k=キング q=クイーン r=ルーク b=ビショップ n=ナイト p=ポーン
//   turn     … 今の手番（'w'＝白 か 'b'＝黒）
//   castling … キャスリングの権利 { wk, wq, bk, bq }（k はキング側、q はクイーン側）
//   ep       … アンパッサンで取れるマス { r, c }。なければ null
//   halfmove … 駒を取らず、ポーンも動かさずに続いた手数（100 で引き分け）
//   last     … 最後の手 { from, to }。最初は null
// action（操作）の形：
//   { type: 'move', from: { r, c }, to: { r, c }, promotion: 'q' | 'r' | 'b' | 'n' | null }

export function idx(r,c){return r*8+c;}
function inB(r,c){return r>=0&&r<8&&c>=0&&c<8;}

function newGame() {
  const board = new Array(64).fill(null);
  const back = ['r','n','b','q','k','b','n','r'];
  for (let c=0;c<8;c++){
    board[idx(0,c)] = { type: back[c], color:'b' };
    board[idx(1,c)] = { type:'p', color:'b' };
    board[idx(6,c)] = { type:'p', color:'w' };
    board[idx(7,c)] = { type: back[c], color:'w' };
  }
  return { board, turn: 'w', castling: {wk:true, wq:true, bk:true, bq:true}, ep: null, halfmove: 0 };
}

// 状態の写しを作る
function cloneState(s){
  return {
    board: s.board.slice(),
    turn: s.turn,
    castling: { wk:s.castling.wk, wq:s.castling.wq, bk:s.castling.bk, bq:s.castling.bq },
    ep: s.ep ? {r:s.ep.r, c:s.ep.c} : null,
    halfmove: s.halfmove
  };
}

const KNIGHT_OFFS = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const KING_OFFS = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const BISHOP_DIRS = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ROOK_DIRS = [[-1,0],[1,0],[0,-1],[0,1]];

// (r, c) が byColor の駒に狙われているか
function isSquareAttacked(board, r, c, byColor) {
  const pawnDir = byColor === 'w' ? 1 : -1;
  for (const dc of [-1,1]) {
    const pr = r + pawnDir, pc = c + dc;
    if (inB(pr,pc)) { const p = board[idx(pr,pc)]; if (p && p.type==='p' && p.color===byColor) return true; }
  }
  for (const [dr,dc] of KNIGHT_OFFS) {
    const nr=r+dr, nc=c+dc;
    if (inB(nr,nc)) { const p = board[idx(nr,nc)]; if (p && p.type==='n' && p.color===byColor) return true; }
  }
  for (const [dr,dc] of KING_OFFS) {
    const nr=r+dr, nc=c+dc;
    if (inB(nr,nc)) { const p = board[idx(nr,nc)]; if (p && p.type==='k' && p.color===byColor) return true; }
  }
  for (const [dr,dc] of BISHOP_DIRS) {
    let nr=r+dr, nc=c+dc;
    while (inB(nr,nc)) { const p = board[idx(nr,nc)]; if (p) { if (p.color===byColor && (p.type==='b'||p.type==='q')) return true; break; } nr+=dr; nc+=dc; }
  }
  for (const [dr,dc] of ROOK_DIRS) {
    let nr=r+dr, nc=c+dc;
    while (inB(nr,nc)) { const p = board[idx(nr,nc)]; if (p) { if (p.color===byColor && (p.type==='r'||p.type==='q')) return true; break; } nr+=dr; nc+=dc; }
  }
  return false;
}

function findKing(board, color) {
  for (let i=0;i<64;i++) { const p=board[i]; if (p && p.type==='k' && p.color===color) return {r:(i/8)|0, c:i%8}; }
  return null;
}

// color のキングがチェックされているか
export function isInCheck(state, color) {
  const k = findKing(state.board, color);
  if (!k) return false;
  return isSquareAttacked(state.board, k.r, k.c, color==='w'?'b':'w');
}

// 駒の動きだけを見た手の一覧（自分のキングが取られる手も入っている）
function genPseudoMoves(s) {
  const moves = [];
  const board = s.board;
  const color = s.turn;
  const enemy = color === 'w' ? 'b' : 'w';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[idx(r,c)];
    if (!p || p.color !== color) continue;
    if (p.type === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;
      const r1 = r+dir;
      if (inB(r1,c) && !board[idx(r1,c)]) {
        pushPawnMove(moves, p, r,c,r1,c,null,promoRow);
        const r2 = r+2*dir;
        if (r === startRow && !board[idx(r2,c)]) moves.push({from:{r,c}, to:{r:r2,c}, piece:p, doublePush:true});
      }
      for (const dc of [-1,1]) {
        const cc = c+dc;
        if (!inB(r1,cc)) continue;
        const target = board[idx(r1,cc)];
        if (target && target.color === enemy) pushPawnMove(moves, p, r,c,r1,cc,target,promoRow);
        else if (!target && s.ep && s.ep.r===r1 && s.ep.c===cc) moves.push({from:{r,c}, to:{r:r1,c:cc}, piece:p, isEnPassant:true});
      }
    } else if (p.type === 'n') {
      for (const [dr,dc] of KNIGHT_OFFS) {
        const nr=r+dr, nc=c+dc;
        if (!inB(nr,nc)) continue;
        const t = board[idx(nr,nc)];
        if (!t || t.color===enemy) moves.push({from:{r,c},to:{r:nr,c:nc},piece:p,captured:t});
      }
    } else if (p.type === 'k') {
      for (const [dr,dc] of KING_OFFS) {
        const nr=r+dr, nc=c+dc;
        if (!inB(nr,nc)) continue;
        const t = board[idx(nr,nc)];
        if (!t || t.color===enemy) moves.push({from:{r,c},to:{r:nr,c:nc},piece:p,captured:t});
      }
      addCastleMoves(s, moves, r, c, color);
    } else {
      const dirs = p.type==='b' ? BISHOP_DIRS : p.type==='r' ? ROOK_DIRS : BISHOP_DIRS.concat(ROOK_DIRS);
      for (const [dr,dc] of dirs) {
        let nr=r+dr, nc=c+dc;
        while (inB(nr,nc)) {
          const t = board[idx(nr,nc)];
          if (!t) moves.push({from:{r,c},to:{r:nr,c:nc},piece:p});
          else { if (t.color===enemy) moves.push({from:{r,c},to:{r:nr,c:nc},piece:p,captured:t}); break; }
          nr+=dr; nc+=dc;
        }
      }
    }
  }
  return moves;
}

// ポーンの手を加える。奥の段に着くときは、昇格する駒ごとに4つの手にする
function pushPawnMove(moves, piece, r,c,r1,c1,captured,promoRow) {
  if (r1 === promoRow) { for (const promo of ['q','r','b','n']) moves.push({from:{r,c}, to:{r:r1,c:c1}, piece, captured, promotion:promo}); }
  else moves.push({from:{r,c}, to:{r:r1,c:c1}, piece, captured});
}

// キャスリングの手を加える
function addCastleMoves(s, moves, r, c, color) {
  if (isInCheck(s, color)) return;
  const board = s.board;
  const enemy = color==='w'?'b':'w';
  const homeRow = color==='w'?7:0;
  if (r !== homeRow || c !== 4) return;
  const rights = s.castling;
  const kingside = color==='w'?rights.wk:rights.bk;
  const queenside = color==='w'?rights.wq:rights.bq;
  if (kingside) {
    if (!board[idx(homeRow,5)] && !board[idx(homeRow,6)] &&
        board[idx(homeRow,7)] && board[idx(homeRow,7)].type==='r' && board[idx(homeRow,7)].color===color &&
        !isSquareAttacked(board, homeRow,5, enemy) && !isSquareAttacked(board, homeRow,6, enemy)) {
      moves.push({from:{r,c}, to:{r:homeRow,c:6}, piece:board[idx(r,c)], castle:'K'});
    }
  }
  if (queenside) {
    if (!board[idx(homeRow,1)] && !board[idx(homeRow,2)] && !board[idx(homeRow,3)] &&
        board[idx(homeRow,0)] && board[idx(homeRow,0)].type==='r' && board[idx(homeRow,0)].color===color &&
        !isSquareAttacked(board, homeRow,3, enemy) && !isSquareAttacked(board, homeRow,2, enemy)) {
      moves.push({from:{r,c}, to:{r:homeRow,c:2}, piece:board[idx(r,c)], castle:'Q'});
    }
  }
}

// 手を進めた後の新しい状態を返す
export function applyMove(s, move) {
  const ns = cloneState(s);
  const board = ns.board;
  const { from, to, piece, captured, promotion, isEnPassant, castle, doublePush } = move;
  board[idx(from.r,from.c)] = null;
  let placed = piece;
  if (promotion) placed = { type: promotion, color: piece.color };
  board[idx(to.r,to.c)] = placed;
  if (isEnPassant) { const capR = piece.color==='w' ? to.r+1 : to.r-1; board[idx(capR, to.c)] = null; }
  if (castle === 'K') { const homeRow = piece.color==='w'?7:0; board[idx(homeRow,5)] = board[idx(homeRow,7)]; board[idx(homeRow,7)] = null; }
  else if (castle === 'Q') { const homeRow = piece.color==='w'?7:0; board[idx(homeRow,3)] = board[idx(homeRow,0)]; board[idx(homeRow,0)] = null; }
  if (piece.type === 'k') { if (piece.color==='w') { ns.castling.wk=false; ns.castling.wq=false; } else { ns.castling.bk=false; ns.castling.bq=false; } }
  function clearRookRight(r,c) {
    if (r===7&&c===0) ns.castling.wq=false;
    if (r===7&&c===7) ns.castling.wk=false;
    if (r===0&&c===0) ns.castling.bq=false;
    if (r===0&&c===7) ns.castling.bk=false;
  }
  if (piece.type === 'r') clearRookRight(from.r, from.c);
  if (captured && captured.type === 'r') clearRookRight(to.r, to.c);
  ns.ep = doublePush ? { r: (from.r+to.r)/2, c: from.c } : null;
  ns.halfmove = (captured || piece.type==='p' || isEnPassant) ? 0 : s.halfmove + 1;
  ns.turn = s.turn === 'w' ? 'b' : 'w';
  return ns;
}

// 指せる手の一覧（自分のキングが取られる手を除く）
export function genLegalMoves(s) {
  const pseudo = genPseudoMoves(s);
  const legal = [];
  for (const m of pseudo) { const ns = applyMove(s, m); if (!isInCheck(ns, s.turn)) legal.push(m); }
  return legal;
}

// どちらも詰ませられない駒しか残っていないか
export function insufficientMaterial(board) {
  const pieces = board.filter(p => p);
  if (pieces.length > 4) return false;
  const minorOrPawn = pieces.filter(p => p.type !== 'k');
  if (minorOrPawn.length === 0) return true; // K vs K
  if (minorOrPawn.length === 1 && (minorOrPawn[0].type === 'b' || minorOrPawn[0].type === 'n')) return true; // K+minor vs K
  return false;
}

// 内部の手を、やり取りする操作の形にする
export function toAction({ from, to, promotion }) { return { type: 'move', from, to, promotion: promotion || null }; }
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
    const move = action && genLegalMoves(state).find(m => action.type === 'move' && sameSquare(m.from, action.from)
      && sameSquare(m.to, action.to) && (m.promotion || null) === (action.promotion || null));
    if (!move) return { error: 'その手は指せません' };

    const { from, to } = move;
    const next = { ...applyMove(state, move), last: { from, to } };
    // castle は 'K'（キング側）か 'Q'（クイーン側）、enPassant はアンパッサンで取ったか
    const events = [{
      type: 'move', seat, from, to, captured: !!move.captured || !!move.isEnPassant,
      promotion: move.promotion || null, castle: move.castle || null, enPassant: !!move.isEnPassant
    }];
    const end = rules.result(next);
    if (end) events.push({ type: 'end', ...end });
    return { state: next, events };
  },

  // 勝敗。{ winner, reason } を返す（引き分けは winner が null）。まだ続くなら null
  result(state) {
    if (genLegalMoves(state).length === 0) {
      return isInCheck(state, state.turn)
        ? { winner: state.turn === 'w' ? 'b' : 'w', reason: 'checkmate' }
        : { winner: null, reason: 'stalemate' };
    }
    if (state.halfmove >= 100) return { winner: null, reason: 'fifty' };                     // 50手ルール
    if (insufficientMaterial(state.board)) return { winner: null, reason: 'material' };      // 駒不足
    return null;
  },

  // その席に見せてよい情報。隠す情報がないゲームなので、全員に同じものを見せる
  viewFor(state, seat) { return { ...structuredClone(state), me: seat }; }
};
