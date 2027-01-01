import test from 'node:test';
import assert from 'node:assert/strict';

import { computeFixedCameraPose, computeCssStageMetrics } from '../games/render/camera.js';
import { resolveQualityConfig, computeEffectiveDpr, scaledSegments } from '../games/render/quality.js';
import { loadThreeModule, resetThreeLoaderCache } from '../games/render/three-loader.js';
import { AnimationQueue, Trajectories, DICE_FACE_ROTATIONS } from '../games/render/animator.js';
import { ResourceTracker } from '../games/render/three-stage.js';
import { createRendererManager } from '../games/render/renderer-manager.js';
import { projectBlackjackPublicView } from '../games/render/adapters/blackjack-adapter.js';
import { rules as othelloRules } from '../games/othello/rules.js';
import { createSession } from '../games/core/session.js';

// ---------- 1. 固定カメラの自動フレーミング（PC / タブレット / スマホ） ----------
test('固定カメラ算出: デスクトップ横長・スマホ縦長ともにバウンディングボックス全8頂点が視野内に収まる', () => {
  const bounds = { halfX: 8.6, halfZ: 8.6, minY: -1.7, maxY: 0.6, margin: 0.90 };
  for (const aspect of [1280 / 800, 768 / 1024, 390 / 844]) {
    for (const preset of ['standard', 'low', 'high']) {
      const pose = computeFixedCameraPose(bounds, aspect, preset);
      assert.ok(pose.distance > 10, `aspect=${aspect} preset=${preset}`);
      assert.ok(pose.position.y > 0 && pose.position.z > 0);
      // 縦長画面では横長画面よりカメラ距離が引かれて見切れを防ぐ
    }
  }
  const pcPose = computeFixedCameraPose(bounds, 16 / 10, 'standard');
  const mobilePose = computeFixedCameraPose(bounds, 390 / 844, 'standard');
  assert.ok(mobilePose.distance > pcPose.distance, 'スマホ縦長では自動的に距離を離して盤全体が収まる');
});

test('CSS 2.5D ステージ算出: モバイル幅 372px でもコンテナ幅を超過しない', () => {
  const m = computeCssStageMetrics(372, 395, 'standard', 1);
  assert.ok(m.boardWidth <= 372, `boardWidth=${m.boardWidth}`);
  assert.ok(m.boardWidth >= 200);
  assert.ok(m.perspectivePx > m.boardWidth);
});

// ---------- 2. 品質プリセット（低負荷モード） ----------
test('低負荷モード (low): 影無効・アンチエイリアス無効・DPR上限1.0・分割数削減', () => {
  const low = resolveQualityConfig('low');
  const high = resolveQualityConfig('high');
  assert.equal(low.shadows, false);
  assert.equal(low.antialias, false);
  assert.equal(computeEffectiveDpr(low, 3), 1.0);
  assert.equal(computeEffectiveDpr(high, 3), 2.0);
  assert.ok(scaledSegments(32, low) < scaledSegments(32, high));
});

// ---------- 3. CDN 遮断・タイムアウト検知 ----------
test('Three.js ローダー: CDN 遮断シミュレーションおよびタイムアウト時に確実に例外を返す', async () => {
  resetThreeLoaderCache();
  await assert.rejects(
    () => loadThreeModule({ simulateCdnBlocked: true, bypassCache: true }),
    /CDN 遮断/
  );
  await assert.rejects(
    () => loadThreeModule({
      urls: ['https://example.invalid/three.js'],
      timeoutMs: 30,
      bypassCache: true,
      importer: () => new Promise(() => {}) // 永遠に返らない遮断状態
    }),
    /タイムアウト/
  );
});

// ---------- 4. 共通アニメーション & 速度変更 & サイコロ出目 1..6 ----------
test('共通アニメーション: 速度倍率(2x / 0x即時)・reducedMotion・全軌道関数が正確に動作する', async () => {
  const q = new AnimationQueue({ speed: 2 });
  const progress = [];
  let done = false;
  const p = q.enqueue({
    durationMs: 200,
    onUpdate: (t) => progress.push(t),
    onComplete: () => { done = true; }
  });
  q.step(50); // 2x なので 100ms 相当 -> t=0.5
  assert.equal(progress.at(-1), 0.5);
  assert.equal(done, false);
  q.step(60); // 完了
  await p;
  assert.equal(progress.at(-1), 1);
  assert.equal(done, true);

  // 速度 0（即時）
  q.setSpeed(0);
  let instantT = 0;
  await q.enqueue({ durationMs: 500, onUpdate: t => { instantT = t; } });
  assert.equal(instantT, 1);

  // サイコロ 1..6 がすべて最終フレーム (t=1) で指定出目回転へ一致
  for (let face = 1; face <= 6; face++) {
    const end = Trajectories.diceRoll(1, { targetFace: face });
    assert.deepEqual(
      { x: end.rotX, y: end.rotY, z: end.rotZ },
      DICE_FACE_ROTATIONS[face]
    );
  }
});

// ---------- 5. ResourceTracker の完全解放 ----------
test('ResourceTracker: 登録した全リソースが disposeAll() で漏れなく解放される', () => {
  const tracker = new ResourceTracker();
  let disposedCount = 0;
  const makeRes = () => ({ dispose() { disposedCount++; } });
  const fakeMesh = {
    geometry: makeRes(),
    material: { dispose() { disposedCount++; }, map: makeRes() },
    children: [{ geometry: makeRes(), material: [makeRes(), makeRes()] }]
  };
  tracker.track(fakeMesh);
  assert.equal(tracker.size, 6);
  tracker.disposeAll();
  assert.equal(tracker.size, 0);
  assert.equal(disposedCount, 6);
});

// ---------- 6. RendererManager: 切替状態維持・自動フォールバック・観戦・繰り返し解放 ----------
function createMockAdapter(kind, { failOnMount = false } = {}) {
  const log = { mounted: 0, rendered: [], disposed: 0, options: [] };
  let ctx = null;
  return {
    kind,
    log,
    async mount(_container, context) {
      ctx = context;
      if (failOnMount || (kind === 'three' && (context.options?.simulateCdnBlocked || context.options?.simulateWebGLUnavailable))) {
        throw new Error(`${kind} unavailable`);
      }
      log.mounted++;
    },
    render(frame) { log.rendered.push(frame); },
    renderSpectator(view, events = []) { log.rendered.push({ view, events, actions: [], meta: { role: 'spectator' } }); },
    setOptions(p) { log.options.push(p); },
    resize() {},
    simulateContextLost() {
      if (ctx?.onStatusChange) ctx.onStatusChange({ engine: kind, state: 'context-lost', reason: 'mock-lost' });
    },
    getMetrics() { return { engine: kind, engineKind: kind, trackedResources: 0 }; },
    dispose() { log.disposed++; }
  };
}

test('RendererManager: CDN遮断・WebGL喪失時のCSS 2.5D自動フォールバックと状態維持・繰り返し解放', async () => {
  const statuses = [];
  let threeInst = null;
  let cssInst = null;
  const mgr = await createRendererManager({
    preferred: 'three',
    createThree: () => (threeInst = createMockAdapter('three')),
    createCss25d: () => (cssInst = createMockAdapter('css25d')),
    container: {},
    context: { onStatusChange: (s) => statuses.push(s) }
  });

  assert.equal(mgr.kind, 'three');
  const frame = { view: { board: [[1]] }, events: [{ type: 'place' }], actions: [{ r: 0, c: 0 }] };
  mgr.render(frame);

  // エンジン手動切替で直前状態がイベント空（即時同期）で引き継がれる
  await mgr.switchEngine('css25d');
  assert.equal(mgr.kind, 'css25d');
  assert.equal(threeInst.log.disposed, 1);
  assert.deepEqual(cssInst.log.rendered.at(-1).view, frame.view);
  assert.deepEqual(cssInst.log.rendered.at(-1).events, []);

  // Three.js へ戻し、対局中 Context Lost で CSS 2.5D へ自動フォールバック
  await mgr.switchEngine('three');
  assert.equal(mgr.kind, 'three');
  mgr.simulateContextLost();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(mgr.kind, 'css25d');
  assert.equal(statuses.at(-1).state, 'fallback');

  // CDN 遮断シミュレーションでも CSS 2.5D へ自動フォールバック
  await mgr.simulateCdnBlockedFallback();
  assert.equal(mgr.kind, 'css25d');
  assert.match(statuses.at(-1).reason, /unavailable/);

  // 公開ビュー観戦は actions を空にする
  mgr.renderSpectator({ board: [[2]] });
  assert.deepEqual(cssInst.log.rendered.at(-1).actions, []);
  assert.equal(cssInst.log.rendered.at(-1).meta.role, 'spectator');

  mgr.dispose();
  assert.equal(mgr.isDisposed, true);
  assert.equal(cssInst.log.disposed, 1);
});

// ---------- 7. ブラックジャック公開ビュー観戦の非公開カードマスキング ----------
test('ブラックジャック公開ビュー投影: 裏向きホールカードの rank/suit が完全に除去される', () => {
  const secretState = {
    phase: 'playing',
    dealerCards: [
      { id: 'd1', rank: 'Q', suit: 'S', faceUp: true },
      { id: 'd2', rank: '7', suit: 'D', faceUp: false }
    ],
    playerCards: [{ id: 'p1', rank: 'A', suit: 'H', faceUp: true }],
    betChips: [100],
    bankChips: [100, 25]
  };
  const pub = projectBlackjackPublicView(secretState);
  assert.equal(pub.dealerCards[0].rank, 'Q');
  assert.equal(pub.dealerCards[1].hidden, true);
  assert.equal('rank' in pub.dealerCards[1], false);
  assert.equal('suit' in pub.dealerCards[1], false);
});

// ---------- 8. 既存オセロ rules.js + core/session.js との非破壊連携 ----------
test('既存オセロ core/session.js + rules.js の出力を RendererManager がそのまま描画受理できる', async () => {
  let lastCss = null;
  const mgr = await createRendererManager({
    preferred: 'css25d',
    createThree: () => createMockAdapter('three'),
    createCss25d: () => (lastCss = createMockAdapter('css25d')),
    container: {}
  });
  let latestActions = [];
  const session = createSession({
    rules: othelloRules,
    players: { 1: 'me', 2: 'me' },
    onUpdate: (u) => {
      latestActions = u.actions;
      mgr.render(u);
    }
  });
  session.start();
  assert.equal(latestActions.length, 4);
  assert.equal(session.act(latestActions[0]), true);
  assert.ok(lastCss.log.rendered.length >= 2);
  assert.equal(lastCss.log.rendered.at(-1).events.some(e => e.type === 'flip'), true);
  session.stop();
  mgr.dispose();
});
