// 画面の操作ボタン（落ちものパズル用）。キーボードのない端末で、キーの代わりに使う。
// 出すかどうかは falling-touch.css が決める（触って操作する端末だけ）。
//
// 置き方：上の段 … ホールド・回転・一気に落とす　下の段 … 左・下・右
const BUTTONS = [
  { action: 'hold', text: 'ホールド' },
  { action: 'rotate', text: '↻', label: '回転' },
  { action: 'hard', text: '一気に落とす' },
  { action: 'left', text: '←', label: '左へ', repeat: true },
  { action: 'soft', text: '↓', label: '下へ', repeat: true },
  { action: 'right', text: '→', label: '右へ', repeat: true }
];
// 押し続けたとき：少し待ってから、くり返し動かす
const REPEAT_WAIT_MS = 200, REPEAT_MS = 60;

// container … ボタンを入れる要素　actions … そのゲームにある操作（ホールドがないゲームもある）
// onAction(action) … 操作されたとき
export function createTouchPad({ container, actions, onAction }) {
  for (const { action, text, label = text, repeat } of BUTTONS) {
    if (!actions.includes(action)) continue;
    const button = document.createElement('button');
    button.textContent = text;
    button.dataset.action = action;
    button.setAttribute('aria-label', label);
    let timer = null, finger = null;
    const release = () => { clearTimeout(timer); finger = null; button.classList.remove('pressed'); };
    const again = () => { onAction(action); timer = setTimeout(again, REPEAT_MS); };
    // 指を離すのを待たずに、触れた瞬間に動かす
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      release();
      finger = e.pointerId;
      button.classList.add('pressed');
      onAction(action);
      if (repeat) timer = setTimeout(again, REPEAT_WAIT_MS);
    });
    button.addEventListener('pointerleave', release);
    // 押している間にボタンが消えても止まるよう、離したことは画面全体で受け取る
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, e => { if (e.pointerId === finger) release(); });
    }
    button.addEventListener('contextmenu', e => e.preventDefault());      // 長押しのメニューを出さない
    container.appendChild(button);
  }
}
