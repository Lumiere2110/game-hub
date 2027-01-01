// 分離する前のゲームを、何もしない「偽の画面」の上で動かすための道具。
// 旧版は画面と一体なので、document などの代わりを渡して本体をそのまま実行する。
import fs from 'node:fs';
import vm from 'node:vm';

export function fakeElement() {
  return {
    style: { setProperty() {} }, parentElement: { appendChild() {} }, dataset: {}, nextElementSibling: { style: {} }, textContent: '', innerHTML: '', className: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}, remove() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => []
  };
}

// name の例：'othello'（othello-old.js を読む）
// extra … ゲームによって足りないもの（時計など）を足す
export function loadOld(name, extra = {}) {
  let code = fs.readFileSync(new URL(`./${name}-old.js`, import.meta.url), 'utf8');
  // 中の変数や関数をテストから使えるように、最後に「のぞき窓」を1行だけ足す
  const end = code.lastIndexOf('})();');
  code = code.slice(0, end) + 'globalThis.peek = text => eval(text);\n' + code.slice(end);

  const timers = [];   // setTimeout で予約された処理（テストが好きなときに動かす）
  const context = {
    document: { getElementById: fakeElement, createElement: fakeElement },
    addEventListener() {}, requestAnimationFrame() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); },
    HubUndo: { setup() {}, push() {}, reset() {}, before() {}, after() {} }, HubParty: { register() {} }, HubKit: { onRules() {} }, ...extra
  };
  context.window = context;
  vm.runInNewContext(code, context);
  return { run: text => context.peek(text), timers };
}
export const loadOldOthello = () => loadOld('othello');
