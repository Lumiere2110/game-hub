// 囲碁の盤（HTML の要素で描く）。ルールは知らず、渡された内容を見せるだけ。
import { SIZE, EMPTY, BLACK, WHITE } from './rules.js';

const PASS_BANNER_MS = 2000;    // 「パスしました」を出しておく時間

export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  const boardEl = $('board'), passBtn = $('pass-btn'), passBanner = $('pass-banner');
  const colorClass = { [BLACK]: 'black', [WHITE]: 'white' };
  let actions = [];             // 今できる操作（置く・パス）
  let bannerTimer = null;

  const cells = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.addEventListener('click', () => {
      const action = actions.find(a => a.type === 'place' && a.r === r && a.c === c);
      if (action) onAction(action);
    });
    boardEl.appendChild(cell);
    cells.push({ cell, r, c, stone: null, color: EMPTY, mark: null });
  }
  passBtn.addEventListener('click', () => {
    const action = actions.find(a => a.type === 'pass');
    if (action) onAction(action);
  });

  function showPass(seat) {
    passBanner.textContent = (seat === BLACK ? '黒' : '白') + 'はパスしました';
    passBanner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hidePass, PASS_BANNER_MS);
  }
  function hidePass() { passBanner.classList.remove('show'); }

  return {
    show({ view, events, actions: nextActions, result, playing }) {
      actions = nextActions;
      cells.forEach((item, i) => {
        const color = view.board[i];
        if (color !== item.color) {
          if (item.stone) item.stone.remove();
          item.stone = null;
          item.color = color;
          if (color !== EMPTY) {
            item.stone = document.createElement('div');
            item.stone.className = `stone ${colorClass[color]} pop`;
            item.cell.appendChild(item.stone);
          }
        }
        const isLast = !!view.last && view.last.r === item.r && view.last.c === item.c;
        if (item.stone) item.stone.classList.toggle('last-move', isLast);
        // 終局したら、陣地に持ち主の印を付ける
        if (item.mark) { item.mark.remove(); item.mark = null; }
        if (result && result.owner[i] !== EMPTY) {
          item.mark = document.createElement('div');
          item.mark.className = `territory-mark ${colorClass[result.owner[i]]}`;
          item.cell.appendChild(item.mark);
        }
      });
      $('caps-black').textContent = 'アゲハマ: ' + view.captures[BLACK];
      $('caps-white').textContent = 'アゲハマ: ' + view.captures[WHITE];
      boardEl.classList.toggle('disabled', actions.length === 0);
      passBtn.disabled = actions.length === 0;

      const pass = events.find(e => e.type === 'pass');
      if (pass) showPass(pass.seat);
      else if (!playing) hidePass();
    }
  };
}
