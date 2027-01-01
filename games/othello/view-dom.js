// オセロの 2D 画面（HTML の要素で描く）。ルールは知らず、渡された内容を見せるだけ。
// 3D の画面を作るときも、同じ show() と onAction を持つファイルを用意すれば差し替えられる。
import { EMPTY, BLACK, WHITE, countDiscs } from './rules.js';

const PASS_BANNER_MS = 2000;    // 「パスしました」を出しておく時間
const FLIP_HALF_MS = 160;       // 石が返る動きの半分の時間

// onAction(action)：置けるマスがクリックされたときに呼ばれる
export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  const boardEl = $('board'), passBanner = $('pass-banner');
  const card = { [BLACK]: $('card-black'), [WHITE]: $('card-white') };
  const name = { [BLACK]: $('name-black'), [WHITE]: $('name-white') };
  const score = { [BLACK]: $('score-black'), [WHITE]: $('score-white') };
  const colorClass = { [BLACK]: 'black', [WHITE]: 'white' };

  let actions = [];             // 今クリックできる操作
  let bannerTimer = null;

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

  function showPass(seat) {
    passBanner.textContent = (seat === BLACK ? '黒' : '白') + 'はパスしました';
    passBanner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hidePass, PASS_BANNER_MS);
  }
  function hidePass() { passBanner.classList.remove('show'); }

  return {
    // 画面を今の内容に合わせる。
    //   view / events / actions … 進行役の update と同じ
    //   names   … 席ごとの名前 { 1: '黒(あなた)', 2: '白(CPU)' }
    //   playing … 対戦中なら true（手番の人の枠を光らせる）
    show({ view, events, actions: nextActions, names, playing }) {
      actions = nextActions;
      const animate = events.length > 0;      // 何か起きたときだけ動きをつける
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) drawDisc(r, c, view.board[r][c], animate);
      drawHints();

      const { black, white } = countDiscs(view.board);
      score[BLACK].textContent = black;
      score[WHITE].textContent = white;
      for (const seat of [BLACK, WHITE]) {
        name[seat].textContent = names[seat];
        card[seat].classList.toggle('active', playing && view.turn === seat);
      }
      const pass = events.find(e => e.type === 'pass');
      if (pass) showPass(pass.seat);
    },
    hidePass
  };
}
