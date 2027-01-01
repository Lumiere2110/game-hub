// =====================================================================
//  Three.js 耐障害ローダー（複数CDNフォールバック・タイムアウト・WebGL検知）
//  - CDN 遮断時や WebGL 非対応環境を確実に検出し、CSS 2.5D 代替描画へ橋渡しする。
// =====================================================================

export const DEFAULT_THREE_CDNS = Object.freeze([
  'https://unpkg.com/three@0.170.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'
]);

/** @type {Promise<*> | null} */
let cachedThree = null;

/**
 * ブラウザで WebGL が利用可能か事前確認する。
 * @returns {boolean}
 */
export function probeWebGLSupport() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * タイムアウト付き動的 import ヘルパー。
 * @param {string} url
 * @param {number} timeoutMs
 * @param {function(string): Promise<*>} [importer]
 * @returns {Promise<*>}
 */
function importWithTimeout(url, timeoutMs, importer) {
  const loader = importer || (u => import(u));
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`CDN タイムアウト (${timeoutMs}ms): ${url}`));
    }, timeoutMs);

    Promise.resolve(loader(url)).then(
      mod => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(mod);
      },
      err => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Three.js ES モジュールを読み込む。
 * @param {Object} [options]
 * @param {readonly string[]} [options.urls]
 * @param {number} [options.timeoutMs=5000]
 * @param {boolean} [options.simulateCdnBlocked=false]
 * @param {boolean} [options.bypassCache=false]
 * @param {function(string): Promise<*>} [options.importer]
 * @returns {Promise<*>}
 */
export async function loadThreeModule(options = {}) {
  const {
    urls = DEFAULT_THREE_CDNS,
    timeoutMs = 5000,
    simulateCdnBlocked = false,
    bypassCache = false,
    importer
  } = options;

  if (simulateCdnBlocked) {
    throw new Error('CDN 遮断シミュレーション（Three.js モジュール取得不可）');
  }

  if (!bypassCache && !importer && cachedThree) {
    return cachedThree;
  }

  const run = (async () => {
    let lastError = null;
    for (const url of urls) {
      try {
        return await importWithTimeout(url, timeoutMs, importer);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('Three.js CDN からの読み込みに失敗しました');
  })();

  if (!bypassCache && !importer) {
    cachedThree = run.catch(err => {
      cachedThree = null;
      throw err;
    });
    return cachedThree;
  }
  return run;
}

/** テスト用キャッシュクリア */
export function resetThreeLoaderCache() {
  cachedThree = null;
}
