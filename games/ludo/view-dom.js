// ルドーの 2D の盤。渡された内容を見せるだけで、ルールも進行も知らない。
// 3D の盤（view-3d.js）と同じ draw() / roll() / setVisible() を持つので、差し替えて使える。
import { trackCell } from './rules.js';
import { SIZE, COLORS, TRACK, HOME_COLUMN, BASE_ORIGIN, baseSpot, layoutTokens } from './board.js';

const SEATS = [0, 1, 2, 3], TOKENS = [0, 1, 2, 3];
const percent = v => v / SIZE * 100 + '%';
function add(parent, className, style = {}) {
  const el = document.createElement('div');
  el.className = className;
  Object.assign(el.style, style);
  parent.appendChild(el);
  return el;
}
const area = (r, c, h, w) => ({ top: percent(r), left: percent(c), height: percent(h), width: percent(w) });

// container：盤を入れる要素　　onToken(seat, token)：コマが押されたとき
export function createBoard2d({ container: board, onToken }) {
  const starts = SEATS.map(seat => trackCell(seat, 0)), stars = SEATS.map(seat => trackCell(seat, 8));
  TRACK.forEach(([r, c], cell) => {
    const square = add(board, 'sq', area(r, c, 1, 1)), seat = starts.indexOf(cell);
    if (seat >= 0) {              // スタートのマスには進む向きの矢印
      square.style.background = COLORS[seat].hex;
      square.style.color = 'rgba(255,255,255,0.9)';
      square.innerHTML = `<span style="display:inline-block;transform:rotate(${seat * 90}deg)">➜</span>`;
    } else if (stars.includes(cell)) square.textContent = '★';
  });
  HOME_COLUMN.forEach((cells, seat) => cells.forEach(([r, c]) => add(board, 'sq', { ...area(r, c, 1, 1), background: COLORS[seat].hex })));
  const bases = BASE_ORIGIN.map(([r, c], seat) => {
    const base = add(board, 'base', { ...area(r, c, 6, 6), background: COLORS[seat].hex });
    add(board, 'base-inner', area(r + 1, c + 1, 4, 4));
    for (const token of TOKENS) {
      const [sr, sc] = baseSpot(seat, token);
      add(board, 'spot', { ...area(sr, sc, 1.3, 1.3), background: COLORS[seat].hex });
    }
    return base;
  });
  const [red, green, yellow, blue] = COLORS.map(color => color.hex);
  add(board, '', {
    ...area(6, 6, 3, 3),
    background: `conic-gradient(from -45deg, ${green} 0 90deg, ${yellow} 90deg 180deg, ${blue} 180deg 270deg, ${red} 270deg 360deg)`
  }).id = 'center';
  const tokenEls = COLORS.map((color, seat) => TOKENS.map(token => {
    const el = add(board, 'token', { background: `radial-gradient(circle at 35% 30%, ${color.light}, ${color.hex} 60%)` });
    el.addEventListener('click', () => onToken(seat, token));
    return el;
  }));

  return {
    // state：見せる状態　turn：手番の席（なければ -1）　movable：押せるコマの番号（手番の席のもの）
    // moving：今進んでいるコマ { seat, token }（なければ null）
    draw({ state, turn, movable, moving }) {
      for (const seat of SEATS) {
        bases[seat].classList.toggle('active', turn === seat);
        tokenEls[seat].forEach((el, token) => {
          el.style.display = state.active.includes(seat) ? '' : 'none';
          el.classList.toggle('movable', seat === state.turn && movable.includes(token));
          el.classList.toggle('moving', !!moving && moving.seat === seat && moving.token === token);
        });
      }
      for (const { seat, token, spot: [r, c], shift: [dr, dc], scale } of layoutTokens(state)) {
        const el = tokenEls[seat][token];
        el.style.top = percent(r + dr);
        el.style.left = percent(c + dc);
        el.style.setProperty('--s', scale);
      }
    },
    roll() {},                 // 2D のさいころは盤の外（view.js）にあるので、何もしない
    setVisible(value) { board.hidden = !value; }
  };
}
