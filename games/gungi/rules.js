// 軍議のルールだけを書いたファイル。画面・通信・タイマーは使わない。
// ルールの計算は、分離する前のコードをそのまま移したもの（同じ動きかどうかは tests/ で確かめている）。
//
// state（ゲームの状態）の形：
//   cells … 81個の配列。cells[行 * 9 + 列] が重なった駒の一覧（最後が一番上）。行0が後手の側
//           駒は { type, color }。type は sui=帥 taishou=将 yumi=弓 samurai=侍 ninja=忍 kiba=馬 hei=兵 toride=砦
//   turn  … 今の手番（'s'＝先手 か 'g'＝後手）
//   last  … 最後の手 { from, to }。最初は null
// action（操作）の形：
//   { type: 'move', from: { r, c }, to: { r, c } }

export const SIZE = 9;
function idx(r,c){return r*SIZE+c;}
function inB(r,c){return r>=0&&r<SIZE&&c>=0&&c<SIZE;}
// 前に進む向き（先手は上、後手は下）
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
// 状態の写しを作る
function cloneState(st) {
  return { cells: st.cells.map(stack => stack.map(p => ({type:p.type, color:p.color}))), turn: st.turn };
}
// (r, c) の一番上の駒。なければ null
export function topOf(state, r, c) { const st = state.cells[idx(r,c)]; return st.length ? st[st.length-1] : null; }
// (r, c) に重なっている駒の数
function heightOf(state, r, c) { return state.cells[idx(r,c)].length; }

const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];
const KING8 = DIAG.concat(ORTHO);

// (r, c) の一番上の駒が動けるマスの一覧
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

// 手を進めた後の新しい状態と、取った駒 { state, captured } を返す
export function applyMove(state, from, to) {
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

// 動かせる手の一覧
export function genLegalMoves(state) {
  const moves = [];
  for (let r=0;r<SIZE;r++) for (let c=0;c<SIZE;c++) {
    const t = topOf(state, r, c);
    if (!t || t.color !== state.turn) continue;
    for (const d of pieceDestinations(state, r, c)) moves.push({ from:{r,c}, to:d });
  }
  return moves;
}

// 帥が盤に残っているか（下に隠れていても、取られてはいない）
function hasSui(state, color) {
  return state.cells.some(stack => stack.some(p => p.type === 'sui' && p.color === color));
}
// 内部の手を、やり取りする操作の形にする
export function toAction({ from, to }) { return { type: 'move', from, to }; }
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
    const move = action && genLegalMoves(state).find(m => action.type === 'move' && sameSquare(m.from, action.from) && sameSquare(m.to, action.to));
    if (!move) return { error: 'その手は指せません' };

    const { from, to } = move;
    const moved = applyMove(state, from, to);
    const next = { ...moved.state, last: { from, to } };
    const events = [{ type: 'move', seat, from, to, captured: moved.captured ? moved.captured.type : null }];
    const end = rules.result(next);
    if (end) events.push({ type: 'end', ...end });
    return { state: next, events };
  },

  // 勝敗。{ winner, reason } を返す。まだ続くなら null
  result(state) {
    for (const color of ['s', 'g']) {
      if (!hasSui(state, color)) return { winner: enemyOf(color), reason: 'marshal' };       // 帥を取られた
    }
    if (genLegalMoves(state).length === 0) return { winner: enemyOf(state.turn), reason: 'nomoves' };
    return null;
  },

  // その席に見せてよい情報。隠す情報がないゲームなので、全員に同じものを見せる
  viewFor(state, seat) { return { ...structuredClone(state), me: seat }; }
};
