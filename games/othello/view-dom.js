// オセロの 2D の盤（HTML の要素で描く）。ルールは知らず、渡された内容を見せるだけ。
// 3D の盤（view-3d.js）も同じ show() と onAction を持つので、差し替えて使える。
import { EMPTY, BLACK, WHITE } from './rules.js';

const FLIP_HALF_MS = 160;       // 石が返る動きの半分の時間

// boardEl：盤を入れる要素　　onAction(action)：置けるマスがクリックされたときに呼ばれる
export function createView2d({ boardEl, onAction }) {
  const colorClass = { [BLACK]: 'black', [WHITE]: 'white' };
  let actions = [];             // 今クリックできる操作

  // マスを 8×8 個作る。discs には、そのマスにある石の要素を入れる
  const cells = [], discs = [];
  for (let r = 0; r < 8; r++) {
    cells.push([]); discs.push(Array(8).fill(null));
    for (let c = 0; c < 8; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.addEventListener('click', () => {
        const action = actions.find(a => a.r === r && a.c === c);
        if (action) onAction(action);
      });
      boardEl.appendChild(cell);
      cells[r].push(cell);
    }
  }

  function drawDisc(r, c, value, animate) {
    const disc = discs[r][c];
    if (value === EMPTY) {
      if (disc) { disc.remove(); discs[r][c] = null; }
    } else if (!disc) {
      const el = document.createElement('div');
      el.className = `disc ${colorClass[value]}${animate ? ' pop' : ''}`;
      el.dataset.color = value;
      cells[r][c].appendChild(el);
      discs[r][c] = el;
    } else if (+disc.dataset.color !== value) {
      disc.dataset.color = value;
      if (animate) flipDisc(disc); else disc.className = `disc ${colorClass[value]}`;
    }
  }
  // 横につぶして、色を変えてから元の幅に戻す
  function flipDisc(el) {
    el.style.transition = 'transform 0.16s ease-in';
    el.style.transform = 'scaleX(0)';
    setTimeout(() => {
      el.className = `disc ${colorClass[el.dataset.color]}`;
      requestAnimationFrame(() => {
        el.style.transition = 'transform 0.16s ease-out';
        el.style.transform = 'scaleX(1)';
      });
    }, FLIP_HALF_MS);
  }

  // 置ける場所の黄色いドット
  function drawHints() {
    boardEl.querySelectorAll('.hint').forEach(el => el.remove());
    for (const { r, c } of actions) {
      const dot = document.createElement('div');
      dot.className = 'hint';
      cells[r][c].appendChild(dot);
    }
    boardEl.classList.toggle('disabled', actions.length === 0);
  }

  return {
    // 盤を今の内容に合わせる。view / events / actions は進行役の update と同じ
    show({ view, events, actions: nextActions }) {
      actions = nextActions;
      const animate = events.length > 0;      // 何か起きたときだけ動きをつける
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) drawDisc(r, c, view.board[r][c], animate);
      drawHints();
    },
    setVisible(visible) { boardEl.hidden = !visible; }
  };
}
