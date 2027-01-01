// =====================================================================
//  共通 Renderer Manager（Three.js 主方式 ⇔ CSS 2.5D 代替方式 統合管理）
//  - Table Shell（Gemini）および 共通実行基盤（Codex）からの統一窓口
//  - エンジン切替時の状態完全維持（直前フレーム＋オプションを再適用）
//  - WebGL 非対応 / CDN 遮断 / 対局中 webglcontextlost 時の自動フォールバック
//  - 公開情報ベースの観戦（renderSpectator）をネイティブサポート
//  - 繰り返し mount / dispose でのリソース完全解放を保証
// =====================================================================

/**
 * Three.js と CSS 2.5D の切替・自動フォールバック・状態維持を統括するマネージャを生成する。
 * @param {Object} config
 * @param {'three' | 'css25d'} [config.preferred='three']
 * @param {function(): import('./types.js').BoardRendererAdapter} config.createThree
 * @param {function(): import('./types.js').BoardRendererAdapter} config.createCss25d
 * @param {HTMLElement} config.container
 * @param {import('./types.js').RendererMountContext} [config.context]
 */
export async function createRendererManager({
  preferred = 'three',
  createThree,
  createCss25d,
  container,
  context = {}
}) {
  /** @type {import('./types.js').BoardRendererAdapter | null} */
  let active = null;
  /** @type {'three' | 'css25d' | null} */
  let activeKind = null;
  /** @type {import('./types.js').RenderFrame | null} */
  let lastFrame = null;
  /** @type {import('./types.js').RenderOptions} */
  let currentOptions = Object.assign({
    cameraPreset: 'standard',
    quality: 'medium',
    renderMode: 'ondemand',
    animationSpeed: 1,
    legalDisplayMode: 'candidates',
    touchAimMode: true,
    instancedPieces: true,
    preserveDrawingBuffer: false,
    cdnTimeoutMs: 5000,
    simulateCdnBlocked: false,
    simulateWebGLUnavailable: false
  }, context.options || {});

  let disposed = false;
  let visible = true;
  let mountSeq = 0;

  const notifyStatus = (ev) => {
    if (context.onStatusChange) context.onStatusChange(ev);
  };

  /**
   * @param {'three' | 'css25d'} kind
   * @param {string | null} [fallbackReason]
   */
  async function mountKind(kind, fallbackReason = null) {
    const seq = ++mountSeq;
    if (disposed) return;

    if (active) {
      try { active.dispose(); } catch (_) {}
      active = null;
    }

    const instance = kind === 'three' ? createThree() : createCss25d();
    const mountCtx = {
      ...context,
      options: { ...currentOptions },
      onStatusChange: (ev) => {
        if (seq !== mountSeq || disposed) return;
        if (ev && ev.state === 'context-lost' && kind === 'three') {
          mountKind('css25d', ev.reason || 'WebGL コンテキスト喪失（webglcontextlost）');
          return;
        }
        notifyStatus(ev);
      }
    };

    try {
      await instance.mount(container, mountCtx);
      if (disposed || seq !== mountSeq) {
        try { instance.dispose(); } catch (_) {}
        return;
      }
      active = instance;
      activeKind = kind;
      if (typeof active.setVisible === 'function') active.setVisible(visible);
      if (lastFrame) {
        // 切替・フォールバック時は直前の盤面状態をイベント空（即時同期）で復元する
        active.render({ ...lastFrame, events: [] });
      }
      notifyStatus({
        engine: kind,
        state: fallbackReason ? 'fallback' : 'ready',
        reason: fallbackReason || undefined
      });
    } catch (err) {
      try { instance.dispose(); } catch (_) {}
      if (disposed || seq !== mountSeq) return;
      if (kind === 'three') {
        const reason = err && err.message ? err.message : String(err);
        await mountKind('css25d', reason);
      } else {
        notifyStatus({ engine: kind, state: 'error', reason: err ? err.message : String(err) });
        throw err;
      }
    }
  }

  await mountKind(preferred);

  return {
    get kind() { return activeKind; },
    get instance() { return active; },
    get isDisposed() { return disposed; },

    /** @param {import('./types.js').RenderFrame} frame */
    render(frame) {
      if (disposed) return;
      lastFrame = frame;
      if (active) active.render(frame);
    },

    /**
     * 公開情報ベースの観戦描画（非公開情報や操作可能アクションを強制除外）。
     * @param {Object<string, *>} publicView
     * @param {Array<Object<string, *>>} [events]
     */
    renderSpectator(publicView, events = []) {
      if (disposed) return;
      const specFrame = {
        view: publicView,
        events,
        actions: [],
        result: publicView && publicView.result ? publicView.result : null,
        meta: { role: 'spectator' }
      };
      lastFrame = specFrame;
      if (active) {
        if (typeof active.renderSpectator === 'function') active.renderSpectator(publicView, events);
        else active.render(specFrame);
      }
    },

    /** @param {Array<Object<string, *>>} batch */
    async enqueueAnimations(batch) {
      if (disposed || !active) return;
      if (typeof active.enqueueAnimations === 'function') {
        await active.enqueueAnimations(batch);
      }
    },

    /** @param {{ width: number, height: number }} [rect] */
    resize(rect) {
      if (!disposed && active) active.resize(rect);
    },

    /** @param {import('./types.js').RenderOptions} partial */
    async setOptions(partial = {}) {
      if (disposed) return;
      const needsThreeRecreate =
        activeKind === 'three' &&
        (
          (partial.preserveDrawingBuffer !== undefined && partial.preserveDrawingBuffer !== currentOptions.preserveDrawingBuffer) ||
          (partial.quality !== undefined && (partial.quality === 'low') !== (currentOptions.quality === 'low'))
        );

      currentOptions = { ...currentOptions, ...partial };
      if (needsThreeRecreate) {
        await mountKind('three');
      } else if (active) {
        await active.setOptions(partial);
      }
    },

    /** @param {'high' | 'medium' | 'low'} quality */
    setQuality(quality) {
      return this.setOptions({ quality });
    },

    /** @param {number} animationSpeed */
    setAnimationSpeed(animationSpeed) {
      return this.setOptions({ animationSpeed });
    },

    /** @param {'three' | 'css25d'} kind */
    async switchEngine(kind, overrideOptions = {}) {
      if (disposed) return;
      currentOptions = { ...currentOptions, ...overrideOptions };
      await mountKind(kind);
    },

    /** CDN 遮断時の代替描画テスト用トリガ */
    async simulateCdnBlockedFallback() {
      if (disposed) return;
      currentOptions = { ...currentOptions, simulateCdnBlocked: true, simulateWebGLUnavailable: false };
      await mountKind('three');
      currentOptions.simulateCdnBlocked = false;
    },

    /** WebGL 利用不可時の代替描画テスト用トリガ */
    async simulateWebGLUnavailableFallback() {
      if (disposed) return;
      currentOptions = { ...currentOptions, simulateWebGLUnavailable: true, simulateCdnBlocked: false };
      await mountKind('three');
      currentOptions.simulateWebGLUnavailable = false;
    },

    /** 稼働中 WebGL コンテキスト喪失テスト用トリガ */
    simulateContextLost() {
      if (!disposed && active && typeof active.simulateContextLost === 'function') {
        active.simulateContextLost();
      }
    },

    setVisible(v) {
      visible = !!v;
      if (!disposed && active && typeof active.setVisible === 'function') {
        active.setVisible(visible);
      }
    },

    getMetrics() {
      return active ? active.getMetrics() : null;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      mountSeq++;
      if (active) {
        try { active.dispose(); } catch (_) {}
        active = null;
      }
      lastFrame = null;
    }
  };
}
