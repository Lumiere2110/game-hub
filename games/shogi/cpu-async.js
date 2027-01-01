// 将棋の CPU に「別の場所で考えて」と頼む窓口。答えは Promise で返る。
// 別の場所を使えない環境では、その場で考える（答えは同じ）。
import { chooseAction } from './cpu.js';

let usable = typeof Worker === 'function';
let worker = null;
let nextId = 0;
const waiting = new Map();      // 頼んだ番号 → { view, resolve }

function start() {
  worker = new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: { id, action } }) => {
    const job = waiting.get(id);
    waiting.delete(id);
    if (job) job.resolve(action);
  };
  worker.onerror = () => {
    worker = null;
    usable = false;
    for (const job of waiting.values()) job.resolve(chooseAction(job.view));
    waiting.clear();
  };
}

export function chooseActionAsync(view) {
  if (usable && !worker) { try { start(); } catch { usable = false; } }
  if (!worker) return Promise.resolve(chooseAction(view));
  return new Promise(resolve => {
    const id = ++nextId;
    waiting.set(id, { view, resolve });
    worker.postMessage({ id, view });
  });
}
