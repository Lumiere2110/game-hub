// =====================================================================
//  共通 CSS 2.5D 代替描画コンポーネントキット（外部依存ゼロ）
//  - Three.js が使えない環境／CDN 遮断時／手動切替時の受け皿
//  - ボード・白黒石・オセロ反転石・汎用駒・トランプ・サイコロ・チップを統一スタイルで提供
// =====================================================================

import { computeCssStageMetrics } from '../camera.js';

const STYLE_ID = 'gh-render-css25d-kit';

export function ensureCss25dKitStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .gh25-stage {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      perspective: var(--gh25-persp, 960px);
      perspective-origin: 50% 42%;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }
    .gh25-board-wrap {
      position: relative;
      width: var(--gh25-w, 420px);
      height: var(--gh25-h, 420px);
      transform-style: preserve-3d;
      transform: translateY(var(--gh25-oy, -10px)) rotateX(var(--gh25-tilt, 32deg));
      transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .gh25-shadow {
      position: absolute;
      inset: 3%;
      background: radial-gradient(ellipse at 50% 52%, rgba(0,0,0,0.7) 48%, rgba(0,0,0,0) 76%);
      transform: translateZ(calc(var(--gh25-d, 22px) * -1.4)) translateY(10px) scale(1.08);
      pointer-events: none;
      filter: blur(8px);
    }
    .gh25-surface {
      position: absolute;
      inset: 0;
      border-radius: 6px;
      transform-style: preserve-3d;
    }
    .gh25-surface.wood {
      background:
        repeating-linear-gradient(0deg, rgba(120,72,20,0.045) 0 2px, rgba(255,232,185,0.03) 2px 6px),
        linear-gradient(135deg, #e4bc78 0%, #d7a85f 52%, #c59145 100%);
      box-shadow: inset 0 1px 0 rgba(255,240,205,0.55), inset 0 0 26px rgba(72,38,8,0.24), 0 0 0 1px rgba(90,54,16,0.65);
    }
    .gh25-surface.othello {
      background: radial-gradient(circle at 50% 45%, #15824a 0%, #0b5a32 100%);
      border: 8px solid #3d2416;
      box-shadow: inset 0 0 24px rgba(0,0,0,0.35), 0 0 0 1px #24140a;
    }
    .gh25-surface.felt {
      background: radial-gradient(circle at 50% 38%, #186e48 0%, #0e4a30 68%, #082c1d 100%);
      border: 10px solid #4a2a16;
      border-radius: 14px;
      box-shadow: inset 0 0 32px rgba(0,0,0,0.45), 0 0 0 1px #24140a;
    }
    .gh25-front-edge {
      position: absolute;
      left: 0; right: 0; bottom: 0;
      height: var(--gh25-d, 20px);
      transform-origin: bottom center;
      transform: rotateX(-90deg) translateY(var(--gh25-d, 20px));
      background: linear-gradient(180deg, #a87230 0%, #7c4e18 65%, #4c2d0d 100%);
      border-radius: 0 0 5px 5px;
      pointer-events: none;
    }
    .gh25-surface.othello .gh25-front-edge,
    .gh25-surface.felt .gh25-front-edge {
      left: -10px; right: -10px; bottom: -10px;
      background: linear-gradient(180deg, #4b2b17 0%, #2b170b 100%);
    }

    /* 石（碁石・オセロ石） */
    .gh25-stone {
      position: relative;
      width: 88%; height: 88%;
      border-radius: 50%;
      pointer-events: none;
      transform: translateZ(6px);
    }
    .gh25-stone.black {
      background: radial-gradient(circle at 33% 26%, #66718a 0%, #242a38 36%, #0d1018 78%, #040508 100%);
      box-shadow: 0 2px 0 #090b10, 0 4px 0 rgba(8,10,16,0.88), 2px 7px 9px rgba(0,0,0,0.6), inset 0 1px 2px rgba(190,210,255,0.3);
    }
    .gh25-stone.white {
      background: radial-gradient(circle at 33% 26%, #ffffff 0%, #f5f1e6 44%, #dcd4c3 82%, #bdb4a0 100%);
      box-shadow: 0 2px 0 #c2b9a5, 0 4px 0 rgba(138,128,108,0.9), 2px 7px 9px rgba(0,0,0,0.45), inset 0 1px 2px rgba(255,255,255,0.95);
    }
    .gh25-stone.drop { animation: gh25-drop var(--gh25-dur, 260ms) cubic-bezier(0.22,0.85,0.32,1.05) both; }
    .gh25-stone.flip { animation: gh25-flip var(--gh25-dur, 340ms) ease-in-out both; }
    .gh25-stone.last-move::after {
      content: ''; position: absolute; inset: 26%; border-radius: 50%;
      border: 2px solid #ffe066; box-shadow: 0 0 6px rgba(255,224,102,0.85);
    }
    .gh25-stone.win {
      box-shadow: 0 2px 0 #c79a1e, 0 0 14px 4px rgba(255,224,102,0.92);
    }

    /* トランプカード（3D反転対応） */
    .gh25-card {
      position: relative;
      width: 66px; height: 94px;
      border-radius: 7px;
      transform-style: preserve-3d;
      transition: transform var(--gh25-dur, 320ms) cubic-bezier(0.22, 0.85, 0.32, 1);
      box-shadow: 0 6px 12px rgba(0,0,0,0.45);
      flex-shrink: 0;
    }
    .gh25-card.facedown { transform: rotateY(180deg); }
    .gh25-card-face, .gh25-card-back {
      position: absolute; inset: 0; border-radius: 7px;
      backface-visibility: hidden; -webkit-backface-visibility: hidden;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
    }
    .gh25-card-face {
      background: #fbfaf5; border: 2px solid #d8d2c3; color: #181c28; font-weight: 700;
    }
    .gh25-card-face.red { color: #c82834; }
    .gh25-card-corner {
      position: absolute; top: 4px; left: 6px; font-size: 12px; line-height: 1.05; text-align: center;
    }
    .gh25-card-center { font-size: 28px; line-height: 1; }
    .gh25-card-back {
      transform: rotateY(180deg);
      background: linear-gradient(135deg, #222d63 0%, #151c42 50%, #263370 100%);
      border: 3px solid #f6f3ea;
      color: #ffe066;
      font-weight: 800;
      font-size: 13px;
      letter-spacing: 1px;
    }
    .gh25-card.deal-in { animation: gh25-deal var(--gh25-dur, 320ms) ease-out both; }

    /* カジノチップ */
    .gh25-chip {
      width: 38px; height: 38px; border-radius: 50%;
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 11px; font-weight: 800; color: #1a2033;
      border: 4px dashed rgba(255,255,255,0.85);
      box-shadow: 0 3px 0 rgba(0,0,0,0.45), 0 6px 8px rgba(0,0,0,0.4);
      background: radial-gradient(circle, #fff 46%, var(--chip-bg, #222738) 48%);
      transition: transform var(--gh25-dur, 300ms) ease-out;
    }

    /* サイコロ */
    .gh25-die {
      width: 48px; height: 48px; border-radius: 9px;
      background: #f7f3e8; border: 2px solid #b9ae97;
      box-shadow: 0 4px 0 #9f937c, 0 8px 12px rgba(0,0,0,0.45);
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 24px; font-weight: 800; color: #1b2030;
    }
    .gh25-die.one { color: #c92a34; }
    .gh25-die.roll { animation: gh25-roll var(--gh25-dur, 520ms) ease-out both; }

    /* 汎用駒 */
    .gh25-piece {
      width: 40px; height: 44px; border-radius: 12px 12px 8px 8px;
      display: inline-flex; align-items: center; justify-content: center;
      font-weight: 800; font-size: 15px; color: #fff;
      box-shadow: 0 4px 0 rgba(0,0,0,0.45), 0 7px 10px rgba(0,0,0,0.4);
    }

    @keyframes gh25-drop {
      0% { transform: translate3d(0, -14px, 50px) scale(1.14); opacity: 0.72; }
      68% { transform: translate3d(0, 0, 4px) scale(1.04, 0.96); opacity: 1; }
      100% { transform: translate3d(0, 0, 6px) scale(1); }
    }
    @keyframes gh25-flip {
      0% { transform: translateZ(6px) rotateX(0deg) scale(1); }
      50% { transform: translateZ(26px) rotateX(90deg) scale(1.08); }
      100% { transform: translateZ(6px) rotateX(180deg) scale(1); }
    }
    @keyframes gh25-deal {
      0% { opacity: 0; transform: translate3d(80px, -60px, 30px) scale(0.85); }
      100% { opacity: 1; transform: none; }
    }
    @keyframes gh25-roll {
      0% { transform: translateY(-22px) rotate(0deg) scale(1.1); }
      60% { transform: translateY(2px) rotate(360deg) scale(0.96); }
      100% { transform: translateY(0) rotate(360deg) scale(1); }
    }
    .gh25-stage.low-quality .gh25-shadow,
    .gh25-stage.low-quality .gh25-stone { box-shadow: none !important; filter: none !important; }
  `;
  document.head.appendChild(style);
}

/**
 * CSS 2.5D ステージ要素のサイズ・傾きをレスポンシブ更新する。
 * @param {HTMLElement} stageEl
 * @param {HTMLElement} container
 * @param {'standard' | 'low' | 'high'} presetKey
 * @param {number} [boardAspect=1]
 */
export function applyCss25dStageLayout(stageEl, container, presetKey, boardAspect = 1) {
  const rect = container.getBoundingClientRect();
  const m = computeCssStageMetrics(rect.width || 480, rect.height || 420, presetKey, boardAspect);
  stageEl.style.setProperty('--gh25-w', `${m.boardWidth}px`);
  stageEl.style.setProperty('--gh25-h', `${m.boardHeight}px`);
  stageEl.style.setProperty('--gh25-d', `${m.depthPx}px`);
  stageEl.style.setProperty('--gh25-tilt', `${m.tiltDeg}deg`);
  stageEl.style.setProperty('--gh25-persp', `${m.perspectivePx}px`);
  stageEl.style.setProperty('--gh25-oy', `${m.offsetYPx}px`);
  return m;
}

/**
 * CSS 2.5D カード DOM を生成（hidden 時は DOM にスート・ランクを一切書き込まない）。
 * @param {{ rank?: string, suit?: string, faceUp?: boolean, hidden?: boolean, dealIn?: boolean }} card
 */
export function createCss25dCardEl(card) {
  const masked = !!card.hidden || !card.rank || !card.suit;
  const el = document.createElement('div');
  el.className = `gh25-card${card.faceUp === false || masked ? ' facedown' : ''}${card.dealIn ? ' deal-in' : ''}`;

  const face = document.createElement('div');
  if (masked) {
    face.className = 'gh25-card-face';
    face.innerHTML = '<div class="gh25-card-center">?</div>';
  } else {
    const suitSym = ({ S: '♠', H: '♥', D: '♦', C: '♣' })[card.suit] || card.suit;
    const isRed = suitSym === '♥' || suitSym === '♦';
    face.className = `gh25-card-face${isRed ? ' red' : ''}`;
    face.innerHTML = `<div class="gh25-card-corner">${card.rank}<br>${suitSym}</div><div class="gh25-card-center">${suitSym}</div>`;
  }

  const back = document.createElement('div');
  back.className = 'gh25-card-back';
  back.textContent = 'GH';

  el.appendChild(face);
  el.appendChild(back);
  return el;
}

/**
 * CSS 2.5D チップ DOM を生成。
 * @param {number} value
 */
export function createCss25dChipEl(value = 100) {
  const colors = { 10: '#2c5fd6', 25: '#1d8a52', 100: '#222738', 500: '#b5283a' };
  const el = document.createElement('div');
  el.className = 'gh25-chip';
  el.style.setProperty('--chip-bg', colors[value] || '#222738');
  el.textContent = String(value);
  return el;
}
