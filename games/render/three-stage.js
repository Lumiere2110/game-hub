// =====================================================================
//  共通 Three.js ステージ基盤（ThreeStage + ResourceTracker）
//  - 固定カメラ自動フレーミング・照明・影・品質プリセット（high/medium/low）
//  - オンデマンド描画スケジューラ（静止時 0 renders/s）
//  - ResourceTracker によるジオメトリ/マテリアル/テクスチャ/コンテキスト完全解放
//  - WebGL コンテキスト喪失検知（webglcontextlost）
// =====================================================================

import { loadThreeModule, probeWebGLSupport } from './three-loader.js';
import { resolveQualityConfig, computeEffectiveDpr } from './quality.js';
import { computeFixedCameraPose } from './camera.js';
import { AnimationQueue } from './animator.js';

/**
 * GPU リソース（Geometry / Material / Texture）のライフサイクルを一元追跡・解放する。
 */
export class ResourceTracker {
  constructor() {
    /** @type {Set<{ dispose: function(): void }>} */
    this.resources = new Set();
  }

  /**
   * 単一または配列、あるいは Object3D ツリーを追跡対象へ登録する。
   * @template T
   * @param {T} resource
   * @returns {T}
   */
  track(resource) {
    if (!resource) return resource;
    if (Array.isArray(resource)) {
      for (const r of resource) this.track(r);
      return resource;
    }
    if (typeof resource.dispose === 'function') {
      this.resources.add(resource);
    }
    if (resource.geometry) this.track(resource.geometry);
    if (resource.material) {
      if (Array.isArray(resource.material)) {
        for (const m of resource.material) this._trackMaterial(m);
      } else {
        this._trackMaterial(resource.material);
      }
    }
    if (resource.children && resource.children.length) {
      for (const ch of resource.children) this.track(ch);
    }
    return resource;
  }

  _trackMaterial(mat) {
    if (!mat) return;
    if (typeof mat.dispose === 'function') this.resources.add(mat);
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap']) {
      if (mat[key] && typeof mat[key].dispose === 'function') {
        this.resources.add(mat[key]);
      }
    }
  }

  /** @param {*} resource */
  untrackAndDispose(resource) {
    if (!resource) return;
    if (typeof resource.dispose === 'function') {
      try { resource.dispose(); } catch (_) {}
      this.resources.delete(resource);
    }
  }

  get size() {
    return this.resources.size;
  }

  disposeAll() {
    for (const r of this.resources) {
      try { r.dispose(); } catch (_) {}
    }
    this.resources.clear();
  }
}

/**
 * 全 Three.js レンダラーで共有する 3D ステージ管理クラス。
 */
export class ThreeStage {
  /**
   * @param {{ bounds: import('./camera.js').SceneBounds }} config
   */
  constructor(config) {
    this.bounds = config.bounds;
    this.THREE = null;
    this.container = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.lights = {};

    this.tracker = new ResourceTracker();
    this.animations = new AnimationQueue();
    this.continuousCallbacks = new Set();

    this.cameraPreset = 'standard';
    this.qualityConfig = resolveQualityConfig('medium');
    this.renderMode = 'ondemand';
    this.preserveDrawingBuffer = false; // 公開情報ベースの観戦を基本方針とするため既定 false
    this.visible = true;
    this.disposed = false;

    this.rafId = null;
    this.needsRender = false;
    this.lastFrameTs = 0;
    this.frameTimes = [];
    this.renderTimestamps = [];
    this.totalRenders = 0;
    this.fps = 0;
    this.avgFrameMs = 0;
    this.p95FrameMs = 0;
    this.clockStart = performance.now();
    this._onContextLostCb = null;
  }

  /**
   * ステージを初期化する。WebGL 非対応・CDN 遮断時は例外を投げ、上位マネージャが CSS 2.5D へ切り替える。
   * @param {HTMLElement} container
   * @param {import('./types.js').RenderOptions & { onContextLost?: function(string): void }} [options]
   */
  async mount(container, options = {}) {
    this.container = container;
    this.cameraPreset = options.cameraPreset || 'standard';
    this.qualityConfig = resolveQualityConfig(options.quality || 'medium');
    this.renderMode = options.renderMode === 'continuous' ? 'continuous' : 'ondemand';
    this.preserveDrawingBuffer = !!options.preserveDrawingBuffer;
    this._onContextLostCb = options.onContextLost || null;

    this.animations.setSpeed(options.animationSpeed ?? 1);
    const sysReduced = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
    this.animations.setReducedMotion(options.reducedMotion ?? sysReduced);

    if (options.simulateWebGLUnavailable) {
      throw new Error('WebGL 非対応シミュレーション');
    }
    if (!probeWebGLSupport()) {
      throw new Error('このブラウザ環境では WebGL が利用できません');
    }

    const THREE = await loadThreeModule({
      timeoutMs: options.cdnTimeoutMs ?? 5000,
      simulateCdnBlocked: !!options.simulateCdnBlocked
    });
    if (this.disposed) return;
    this.THREE = THREE;

    container.innerHTML = '';
    const rect = container.getBoundingClientRect();
    const width = Math.max(240, rect.width || 600);
    const height = Math.max(240, rect.height || 460);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.qualityConfig.antialias,
      alpha: true,
      powerPreference: this.qualityConfig.key === 'low' ? 'low-power' : 'high-performance',
      preserveDrawingBuffer: this.preserveDrawingBuffer
    });
    this._applyQualityToRenderer(width, height);

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.2, 160);

    this._setupLights();
    this.fitCamera(width, height);

    this._boundContextLost = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      if (!this.disposed && this._onContextLostCb) {
        this._onContextLostCb('WebGL コンテキストが喪失しました（webglcontextlost）');
      }
    };
    canvas.addEventListener('webglcontextlost', this._boundContextLost, false);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this.requestRender();
  }

  _applyQualityToRenderer(width, height) {
    if (!this.renderer || !this.THREE) return;
    const { THREE } = this;
    const dpr = computeEffectiveDpr(this.qualityConfig, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = this.qualityConfig.shadows;
    if (this.qualityConfig.shadows) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
  }

  _setupLights() {
    const { THREE, scene, qualityConfig } = this;
    const hemi = new THREE.HemisphereLight(0xe4ecff, 0x26203a, 0.92);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff5e4, 1.5);
    key.position.set(8.5, 19.5, 10.5);
    const s = Math.max(this.bounds.halfX, this.bounds.halfZ) * 1.45;
    key.shadow.camera.left = -s;
    key.shadow.camera.right = s;
    key.shadow.camera.top = s;
    key.shadow.camera.bottom = -s;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 48;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    key.castShadow = qualityConfig.shadows;
    if (qualityConfig.shadows && qualityConfig.shadowMapSize > 0) {
      key.shadow.mapSize.set(qualityConfig.shadowMapSize, qualityConfig.shadowMapSize);
    }
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x8bb2ff, qualityConfig.rimLight ? 0.48 : 0);
    rim.position.set(-10, 9, -12);
    scene.add(rim);

    this.lights = { hemi, key, rim };
  }

  /** @param {import('./camera.js').SceneBounds} bounds */
  setBounds(bounds) {
    this.bounds = bounds;
    this.resize();
  }

  fitCamera(width, height) {
    if (!this.camera) return;
    const pose = computeFixedCameraPose(this.bounds, width / Math.max(1, height), this.cameraPreset);
    this.camera.fov = pose.fov;
    this.camera.aspect = Math.max(0.35, width / Math.max(1, height));
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    this.camera.updateProjectionMatrix();
  }

  resize(explicitRect) {
    if (!this.container || !this.renderer || this.disposed) return;
    const rect = explicitRect || this.container.getBoundingClientRect();
    const width = Math.max(240, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    this._applyQualityToRenderer(width, height);
    this.fitCamera(width, height);
    this.requestRender();
  }

  /** @param {'high' | 'medium' | 'low'} preset */
  setQuality(preset) {
    this.qualityConfig = resolveQualityConfig(preset);
    if (this.lights.key) {
      this.lights.key.castShadow = this.qualityConfig.shadows;
      if (this.qualityConfig.shadows && this.qualityConfig.shadowMapSize > 0) {
        if (this.lights.key.shadow.map) {
          this.lights.key.shadow.map.dispose();
          this.lights.key.shadow.map = null;
        }
        this.lights.key.shadow.mapSize.set(this.qualityConfig.shadowMapSize, this.qualityConfig.shadowMapSize);
      }
    }
    if (this.lights.rim) {
      this.lights.rim.intensity = this.qualityConfig.rimLight ? 0.48 : 0;
    }
    if (this.renderer) {
      this.renderer.shadowMap.enabled = this.qualityConfig.shadows;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.resize();
  }

  /** @param {'standard' | 'low' | 'high'} preset */
  setCameraPreset(preset) {
    this.cameraPreset = preset;
    this.resize();
  }

  /** @param {'ondemand' | 'continuous'} mode */
  setRenderMode(mode) {
    this.renderMode = mode === 'continuous' ? 'continuous' : 'ondemand';
    this.requestRender();
  }

  /** @param {number} speed */
  setAnimationSpeed(speed) {
    this.animations.setSpeed(speed);
  }

  /** @param {boolean} reduced */
  setReducedMotion(reduced) {
    this.animations.setReducedMotion(reduced);
    this.requestRender();
  }

  /** @param {boolean} visible */
  setVisible(visible) {
    this.visible = !!visible;
    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.style.display = this.visible ? 'block' : 'none';
    }
    if (this.visible) this.requestRender();
  }

  /**
   * 勝利リング鼓動など、終了条件付きの継続フレームコールバックを登録。
   * コールバックが false を返したら継続不要。
   * @param {function(number, number): boolean} fn
   */
  addTickCallback(fn) {
    this.continuousCallbacks.add(fn);
    this.requestRender();
  }

  /** @param {function(number, number): boolean} fn */
  removeTickCallback(fn) {
    this.continuousCallbacks.delete(fn);
  }

  /** オンデマンド描画を1フレーム予約 */
  requestRender() {
    if (this.disposed || !this.renderer || !this.visible) return;
    this.needsRender = true;
    if (this.rafId !== null) return;
    this.lastFrameTs = performance.now();
    this.rafId = requestAnimationFrame(this._tick);
  }

  _tick = (now) => {
    this.rafId = null;
    if (this.disposed || !this.renderer || !this.visible) return;

    const rawMs = now - this.lastFrameTs;
    const dtMs = Math.min(50, Math.max(0, rawMs));
    this.lastFrameTs = now;

    const animActive = this.animations.step(dtMs);
    let cbActive = false;
    const elapsedSec = (now - this.clockStart) / 1000;
    for (const cb of this.continuousCallbacks) {
      if (cb(dtMs / 1000, elapsedSec)) cbActive = true;
    }

    if (this.renderMode === 'continuous' || this.needsRender || animActive || cbActive) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
      this._recordRender(now, rawMs);
    }

    if (this.renderMode === 'continuous' || this.needsRender || this.animations.activeCount > 0 || cbActive) {
      this.rafId = requestAnimationFrame(this._tick);
    }
  };

  _recordRender(now, rawMs) {
    this.totalRenders++;
    this.renderTimestamps.push(now);
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }
    if (rawMs > 0 && rawMs < 200) {
      this.frameTimes.push(rawMs);
      if (this.frameTimes.length > 60) this.frameTimes.shift();
      const sum = this.frameTimes.reduce((a, b) => a + b, 0);
      this.avgFrameMs = sum / this.frameTimes.length;
      this.fps = Math.min(120, 1000 / Math.max(1, this.avgFrameMs));
      const sorted = this.frameTimes.slice().sort((a, b) => a - b);
      this.p95FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    }
  }

  simulateContextLost() {
    if (!this.renderer || !this.renderer.domElement) return;
    const gl = this.renderer.getContext();
    const ext = gl && gl.getExtension ? gl.getExtension('WEBGL_lose_context') : null;
    if (ext) ext.loseContext();
    else this.renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  }

  /** @returns {import('./types.js').RendererMetrics} */
  getMetrics(engineLabel = 'Three.js (WebGL 3D)') {
    const now = performance.now();
    const cutoff = now - 1000;
    while (this.renderTimestamps.length && this.renderTimestamps[0] < cutoff) {
      this.renderTimestamps.shift();
    }
    const info = this.renderer ? this.renderer.info : null;
    const rect = this.container ? this.container.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      engine: engineLabel,
      engineKind: 'three',
      quality: this.qualityConfig.key,
      renderMode: this.renderMode,
      animationSpeed: this.animations.speed,
      fps: this.renderTimestamps.length > 0 ? Math.round(this.fps) : 0,
      rendersPerSec: this.renderTimestamps.length,
      totalRenders: this.totalRenders,
      avgFrameMs: Number(this.avgFrameMs.toFixed(2)),
      p95FrameMs: Number(this.p95FrameMs.toFixed(2)),
      drawCalls: info ? info.render.calls : 0,
      triangles: info ? info.render.triangles : 0,
      domNodes: this.container ? this.container.querySelectorAll('*').length : 0,
      trackedResources: this.tracker.size,
      dpr: this.renderer ? Number(this.renderer.getPixelRatio().toFixed(2)) : 1,
      viewport: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
      preserveDrawingBuffer: this.preserveDrawingBuffer
    };
  }

  /**
   * 繰り返し起動・終了でも GPU リソース・WebGL コンテキストを 100% 解放する。
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.animations.clear();
    this.continuousCallbacks.clear();

    if (this.renderer && this.renderer.domElement && this._boundContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this._boundContextLost);
    }
    if (this.scene) {
      this.tracker.track(this.scene);
    }
    this.tracker.disposeAll();

    if (this.lights.key && this.lights.key.shadow && this.lights.key.shadow.map) {
      try { this.lights.key.shadow.map.dispose(); } catch (_) {}
    }
    if (this.renderer) {
      try { this.renderer.dispose(); } catch (_) {}
      try { this.renderer.forceContextLoss(); } catch (_) {}
      this.renderer = null;
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.scene = null;
    this.camera = null;
  }
}
