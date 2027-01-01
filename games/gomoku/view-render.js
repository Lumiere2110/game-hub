// =====================================================================
//  五目並べ 共通描画アダプタ統合ビュー（games/gomoku/view-render.js）
//  - 既存 games/core/duel.js / gomoku/rules.js / gomoku/cpu.js / board-public.js をそのまま再利用
//  - Three.js（主方式）⇔ CSS 2.5D（代替フォールバック）切替・設定保存・スマホタッチ対応
//  - 観戦者（publicView）の読み取り専用表示・合法手/直前手視覚化・アニメーション短縮対応
//  - Table Shell / 共通HUD との責任分離を維持（描画領域内部とステージ設定のみを所有）
// =====================================================================

import { SIZE, EMPTY } from './rules.js';
import { createGomokuRenderer } from '../render/adapters/gomoku-adapter.js';
import { ANIMATION_SPEED_PRESETS } from '../render/animator.js';

const PREFS_KEY = 'game-hub:gomoku:render-prefs:v1';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function savePrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (_) {}
}

function computeCandidateMoves(board) {
  const set = new Set();
  let any = false;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[r][c] === EMPTY) continue;
      any = true;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === EMPTY) {
            set.add(nr * SIZE + nc);
          }
        }
      }
    }
  }
  if (!any) return [{ r: (SIZE / 2) | 0, c: (SIZE / 2) | 0 }];
  return Array.from(set).map(v => ({ r: (v / SIZE) | 0, c: v % SIZE }));
}

/**
 * duel.js の update を共通描画基盤の RenderFrame へ正規化する（単体テスト可能）。
 * @param {{ view: Object, events?: Array<Object>, actions?: Array<Object>, result?: Object|null, playing?: boolean }} update
 */
export function normalizeGomokuDuelUpdate(update) {
  const view = update.view || { board: Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY)), turn: 1, last: null };
  const actions = Array.isArray(update.actions) ? update.actions : [];
  const rawEvents = Array.isArray(update.events) ? update.events : [];
  const result = update.result || null;

  // duel.js の publicView 観戦時は view.me が未定義かつ actions が空
  const isSpectator = view.me === undefined && actions.length === 0 && !!(update.playing || result);

  const events = rawEvents
    .filter(ev => ev && ev.type === 'place')
    .map(ev => ({ type: 'place', r: ev.r, c: ev.c, color: ev.seat }));

  const candidateMoves = actions.length > 0 ? computeCandidateMoves(view.board) : [];

  return {
    view: {
      board: view.board,
      turn: view.turn,
      lastMove: view.last || null,
      winLine: result && result.line ? result.line : null,
      candidateMoves
    },
    events,
    actions: isSpectator ? [] : actions,
    result: result ? { winner: result.winner, winLine: result.line || null } : null,
    meta: { role: isSpectator ? 'spectator' : 'player' }
  };
}

/**
 * games/core/duel.js 契約（createView({ onAction }) -> { show(update) }）の実装。
 * @param {{ onAction: function(Object): void }} opts
 */
export function createView({ onAction }) {
  const boardEl = document.getElementById('board');
  const coordEl = document.getElementById('render-coord');
  const statusEl = document.getElementById('render-status');
  const btnEngine = document.getElementById('btn-render-engine');
  const btnLegal = document.getElementById('btn-render-legal');
  const btnSpeed = document.getElementById('btn-render-speed');
  const btnQuality = document.getElementById('btn-render-quality');

  const saved = loadPrefs();
  const prefs = {
    engine: saved.engine === 'css25d' ? 'css25d' : 'three',
    legalDisplayMode: ['candidates', 'all', 'none'].includes(saved.legalDisplayMode) ? saved.legalDisplayMode : 'candidates',
    animationSpeed: [ANIMATION_SPEED_PRESETS.normal, ANIMATION_SPEED_PRESETS.fast, ANIMATION_SPEED_PRESETS.instant].includes(saved.animationSpeed)
      ? saved.animationSpeed
      : ANIMATION_SPEED_PRESETS.normal,
    quality: saved.quality === 'low' ? 'low' : 'medium'
  };

  let renderer = null;
  let pendingUpdate = null;
  let lastSpectator = false;

  const legalLabels = { candidates: '合法手: 候補', all: '合法手: 全点', none: '合法手: オフ' };
  const speedLabels = { 1: 'アニメ: 標準', 1.75: 'アニメ: 短縮', 0: 'アニメ: 即時' };

  function syncToolbar() {
    const kind = renderer ? renderer.kind : prefs.engine;
    if (btnEngine) {
      btnEngine.textContent = kind === 'three' ? '表示: 3D (Three.js)' : '表示: 2.5D (CSS)';
      btnEngine.dataset.engine = kind;
    }
    if (btnLegal) btnLegal.textContent = legalLabels[prefs.legalDisplayMode] || '合法手: 候補';
    if (btnSpeed) btnSpeed.textContent = speedLabels[prefs.animationSpeed] || 'アニメ: 標準';
    if (btnQuality) btnQuality.textContent = prefs.quality === 'low' ? '負荷: 低負荷' : '負荷: 標準';
  }

  function setStatus(text, isWarning = false) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('show', !!text);
    statusEl.classList.toggle('warn', !!isWarning);
  }

  function applyUpdate(update) {
    const frame = normalizeGomokuDuelUpdate(update);
    lastSpectator = frame.meta.role === 'spectator';
    if (lastSpectator) {
      setStatus('観戦中（読み取り専用）', false);
      renderer.renderSpectator(frame.view, frame.events);
    } else {
      if (statusEl && statusEl.textContent === '観戦中（読み取り専用）') setStatus('');
      renderer.render(frame);
    }
  }

  // 非同期マウント（マウント完了前に届いた show() は pendingUpdate に保持して即時反映）
  const mountPromise = createGomokuRenderer({
    container: boardEl,
    preferred: prefs.engine,
    context: {
      options: {
        cameraPreset: 'standard',
        quality: prefs.quality,
        renderMode: 'ondemand',
        animationSpeed: prefs.animationSpeed,
        legalDisplayMode: prefs.legalDisplayMode,
        touchAimMode: true,
        instancedPieces: true,
        preserveDrawingBuffer: false
      },
      onAction: (action) => {
        if (!lastSpectator && onAction) onAction(action);
      },
      onHover: (info) => {
        if (coordEl) coordEl.textContent = info ? `交点: ${info.label}` : '交点: —';
      },
      onStatusChange: (ev) => {
        syncToolbar();
        if (ev.state === 'fallback') {
          setStatus('3D 表示が利用できないため CSS 2.5D に自動切替しました', true);
        }
      }
    }
  }).then(inst => {
    renderer = inst;
    syncToolbar();
    if (pendingUpdate) {
      const u = pendingUpdate;
      pendingUpdate = null;
      applyUpdate(u);
    }
    return inst;
  });

  // ステージ設定ボタンのバインド
  if (btnEngine) {
    btnEngine.addEventListener('click', async () => {
      await mountPromise;
      const next = renderer.kind === 'three' ? 'css25d' : 'three';
      prefs.engine = next;
      savePrefs(prefs);
      setStatus('');
      await renderer.switchEngine(next);
      syncToolbar();
    });
  }
  if (btnLegal) {
    btnLegal.addEventListener('click', async () => {
      await mountPromise;
      const order = ['candidates', 'all', 'none'];
      prefs.legalDisplayMode = order[(order.indexOf(prefs.legalDisplayMode) + 1) % order.length];
      savePrefs(prefs);
      await renderer.setOptions({ legalDisplayMode: prefs.legalDisplayMode });
      syncToolbar();
    });
  }
  if (btnSpeed) {
    btnSpeed.addEventListener('click', async () => {
      await mountPromise;
      const order = [ANIMATION_SPEED_PRESETS.normal, ANIMATION_SPEED_PRESETS.fast, ANIMATION_SPEED_PRESETS.instant];
      prefs.animationSpeed = order[(order.indexOf(prefs.animationSpeed) + 1) % order.length];
      savePrefs(prefs);
      await renderer.setAnimationSpeed(prefs.animationSpeed);
      syncToolbar();
    });
  }
  if (btnQuality) {
    btnQuality.addEventListener('click', async () => {
      await mountPromise;
      prefs.quality = prefs.quality === 'low' ? 'medium' : 'low';
      savePrefs(prefs);
      await renderer.setQuality(prefs.quality);
      syncToolbar();
    });
  }

  window.addEventListener('pagehide', () => {
    if (renderer) renderer.dispose();
  });

  syncToolbar();

  return {
    show(update) {
      if (!renderer) {
        pendingUpdate = update;
        return;
      }
      applyUpdate(update);
    }
  };
}
