// 盤のまわりの表示：点数・名前・手番の枠・「パスしました」。2D でも 3D でも同じものを使う。
import { BLACK, WHITE, countDiscs } from './rules.js';

const PASS_BANNER_MS = 2000;    // 「パスしました」を出しておく時間

export function createHud() {
  const $ = id => document.getElementById(id);
  const passBanner = $('pass-banner');
  const card = { [BLACK]: $('card-black'), [WHITE]: $('card-white') };
  const name = { [BLACK]: $('name-black'), [WHITE]: $('name-white') };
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
    // names … 席ごとの名前 { 1: '黒(あなた)', 2: '白(CPU)' }
    // playing … 対戦中なら true（手番の人の枠を光らせる）
    show({ view, events, names, playing }) {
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
