// =====================================================================
//  共通 Renderer Adapter マネージャ（Table Shell / 共通実行基盤 統合窓口）
//  - 主方式 Three.js が初期化失敗・WebGL非対応・Context Lost した際に
//    自動で代替方式 CSS 2.5D へフォールバックし、直前フレームを復元する。
// =====================================================================

export async function createResilientRenderer({
  preferred = 'three',
  createThree,
  createCss25d,
  container,
  context = {}
}) {
  let active = null;
  let activeKind = null;
  let lastFrame = null;
  let currentOptions = Object.assign({
    cameraPreset: 'standard',
    legalDisplayMode: 'candidates',
    touchAimMode: true,
    renderMode: 'ondemand',
    instancedPieces: true,
    preserveDrawingBuffer: true,
    simulateWebGLUnavailable: false
  }, context.options || {});
  let disposed = false;

  const notifyStatus = (status) => {
    if (context.onStatusChange) context.onStatusChange(status);
  };

  async function mountKind(kind, fallbackReason = null) {
    if (disposed) return;
    if (active) {
      try { active.dispose(); } catch (_) {}
      active = null;
    }

    const instance = kind === 'three' ? createThree() : createCss25d();
    const wrappedContext = {
      ...context,
      options: { ...currentOptions },
      onStatusChange: (ev) => {
        if (ev && ev.state === 'context-lost' && kind === 'three' && !disposed) {
          // 対局中の WebGL コンテキスト喪失を検知したら自動で CSS 2.5D へ退避
          mountKind('css25d', ev.reason || 'WebGL コンテキスト喪失（webglcontextlost）');
          return;
        }
        notifyStatus(ev);
      }
    };

    try {
      await instance.mount(container, wrappedContext);
      active = instance;
      activeKind = kind;
      if (lastFrame) active.render(lastFrame);
      notifyStatus({
        engine: kind,
        state: fallbackReason ? 'fallback' : 'ready',
        reason: fallbackReason || undefined
      });
    } catch (err) {
      try { instance.dispose(); } catch (_) {}
      if (kind === 'three') {
        const reason = (err && err.message) ? err.message : String(err);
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

    render(frame) {
      lastFrame = frame;
      if (active) active.render(frame);
    },

    renderSpectator(publicView, events = []) {
      const specFrame = {
        view: publicView,
        events,
        actions: [],
        result: publicView && publicView.result ? publicView.result : null,
        meta: { role: 'spectator' }
      };
      lastFrame = specFrame;
      if (active) active.render(specFrame);
    },

    resize(rect) {
      if (active) active.resize(rect);
    },

    async setOptions(partial = {}) {
      const needsThreeRecreate =
        activeKind === 'three' &&
        (
          (partial.preserveDrawingBuffer !== undefined && partial.preserveDrawingBuffer !== currentOptions.preserveDrawingBuffer) ||
          (partial.simulateWebGLUnavailable !== undefined && partial.simulateWebGLUnavailable !== currentOptions.simulateWebGLUnavailable)
        );

      currentOptions = { ...currentOptions, ...partial };

      if (needsThreeRecreate) {
        await mountKind('three');
      } else if (active) {
        active.setOptions(partial);
      }
    },

    async switchEngine(kind, overrideOptions = {}) {
      currentOptions = { ...currentOptions, ...overrideOptions };
      await mountKind(kind);
    },

    async simulateWebGLUnavailableFallback() {
      currentOptions = { ...currentOptions, simulateWebGLUnavailable: true };
      await mountKind('three');
      currentOptions.simulateWebGLUnavailable = false;
    },

    simulateContextLost() {
      if (active && typeof active.simulateContextLost === 'function') {
        active.simulateContextLost();
      }
    },

    captureSnapshot(mimeType = 'image/jpeg', quality = 0.6) {
      return active && typeof active.captureSnapshot === 'function'
        ? active.captureSnapshot(mimeType, quality)
        : null;
    },

    setVisible(visible) {
      if (active && typeof active.setVisible === 'function') active.setVisible(visible);
    },

    getMetrics() {
      return active ? active.getMetrics() : null;
    },

    dispose() {
      disposed = true;
      if (active) {
        active.dispose();
        active = null;
      }
    }
  };
}
