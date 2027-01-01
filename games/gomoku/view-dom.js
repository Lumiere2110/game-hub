// 五目並べの盤（HTML の要素で描く）。ルールは知らず、渡された内容を見せるだけ。
import { SIZE, EMPTY, BLACK } from './rules.js';

export function createView({ onAction }) {
  const boardEl = document.getElementById('board');
  let actions = [];             // 今クリックできる操作

  const cells = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const hint = document.createElement('div');
    hint.className = 'hint';
    cell.appendChild(hint);
    cell.addEventListener('click', () => {
      const action = actions.find(a => a.r === r && a.c === c);
      if (action) onAction(action);
    });
    boardEl.appendChild(cell);
    cells.push({ cell, r, c, stone: null, color: EMPTY });
  }

  return {
    show({ view, actions: nextActions, result }) {
      actions = nextActions;
      for (const item of cells) {
        const color = view.board[item.r][item.c];
        if (color !== item.color) {
          if (item.stone) item.stone.remove();
          item.stone = null;
          item.color = color;
          if (color !== EMPTY) {
            item.stone = document.createElement('div');
            item.stone.className = `stone ${color === BLACK ? 'black' : 'white'} pop`;
            item.cell.appendChild(item.stone);
          }
        }
        // 勝ったときは、並んだ石を光らせる
        const won = !!result && !!result.line && result.line.some(([r, c]) => r === item.r && c === item.c);
        if (item.stone) item.stone.classList.toggle('win', won);
      }
      boardEl.classList.toggle('disabled', actions.length === 0);
    }
  };
}
