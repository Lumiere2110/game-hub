// ぷよぷよの画面（2D）。届いた内容を描くだけで、ルールは進めない。
import { COLS, ROWS, childPos } from './rules.js';

const COLORS = ['transparent', '#e84d4d', '#4de87a', '#4d8fe8', '#e8d24d', '#8a8a96'];

// マスの中に丸いぷよを1つずつ入れて、丸の方を返す
function addPuyos(container, count, className) {
  return Array.from({ length: count }, () => {
    const cell = document.createElement('div'), puyo = document.createElement('div');
    cell.className = className;
    puyo.className = 'puyo';
    cell.appendChild(puyo);
    container.appendChild(cell);
    return puyo;
  });
}

// 1人分の盤。name は 'a'（左）か 'b'（右）
function createBoard(name) {
  const $ = part => document.getElementById(`${part}-${name}`);
  const puyos = addPuyos($('board'), ROWS * COLS, 'pcell');
  const nextPuyos = addPuyos($('next'), 2, 'next-cell');
  const label = document.createElement('div');      // 「○連鎖！」を盤の上に重ねる
  label.className = 'chain-label';
  $('board').parentElement.appendChild(label);

  return view => {
    const colors = view.board.flat();
    if (view.pair) {
      const { axisR, axisC, colorA, colorB } = view.pair, child = childPos(view.pair);
      if (axisR >= 0) colors[axisR * COLS + axisC] = colorA;
      if (child.r >= 0) colors[child.r * COLS + child.c] = colorB;
    }
    puyos.forEach((puyo, i) => {
      puyo.style.background = COLORS[colors[i]];
      puyo.classList.toggle('pop', !!view.popping && view.popping.includes(i));
    });
    label.textContent = view.chain ? `${view.chain}連鎖！` : '';
    label.classList.toggle('show', view.chain >= 1);
    if (view.next) {
      nextPuyos[0].style.background = COLORS[view.next.a];
      nextPuyos[1].style.background = COLORS[view.next.b];
    }
    $('stats').textContent = 'SCORE ' + view.score;
  };
}

export function createView() {
  const boards = [createBoard('a'), createBoard('b')];
  return { show: (seat, view) => boards[seat](view) };
}
