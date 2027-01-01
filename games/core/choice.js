// 始める前に選ぶ設定を1つ（「お題の数 5問 10問 15問」のようなボタンの列）。選んだ値はこの部品が覚えておく。
//   html()        … 画面に入れる HTML
//   listen(again) … ボタンを押せるようにする。選び直したら again を呼んで、画面を描き直してもらう
export function createChoice({ label, values, first, unit = '' }) {
  let value = first;
  return {
    get value() { return value; },
    html: () => `<div class="row" style="font-size:13px;color:#9aa3d6">${label} <div class="seg">${values.map((v, i) =>
      `<button data-choice="${label}" data-index="${i}" class="${v === value ? 'on' : ''}">${v}${unit}</button>`).join('')}</div></div>`,
    listen(again) {
      document.querySelectorAll(`[data-choice="${label}"]`).forEach(button => button.addEventListener('click', () => {
        value = values[button.dataset.index];
        again();
      }));
    }
  };
}
