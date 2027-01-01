// 盤のまわりの表示：点数と「パスしました」。2D でも 3D でも同じものを使う。
// 名前と手番の枠は、盤ゲーム共通の core/duel.js が出す。
import { BLACK, WHITE, countDiscs } from './rules.js';

const PASS_BANNER_MS = 2000;    // 「パスしました」を出しておく時間

export function createHud() {
  const $ = id => document.getElementById(id);
  const passBanner = $('pass-banner');
  const score = { [BLACK]: $('score-black'), [WHITE]: $('score-white') };
  let bannerTimer = null;

  function hidePass() { passBanner.classList.remove('show'); }
  function showPass(seat) {
    passBanner.textContent = (seat === BLACK ? '黒' : '白') + 'はパスしました';
    passBanner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hidePass, PASS_BANNER_MS);
  }

  return {
    show({ view, events }) {
      const { black, white } = countDiscs(view.board);
      score[BLACK].textContent = black;
      score[WHITE].textContent = white;
      const pass = events.find(e => e.type === 'pass');
      if (pass) showPass(pass.seat);
    },
    hidePass
  };
}
