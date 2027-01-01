// オセロの画面。盤は 2D（view-dom.js）と 3D（view-3d.js）を差し替えて使い、点数などは hud.js が出す。
import { createView2d } from './view-dom.js';
import { createHud } from './hud.js';

const VIEW_KEY = 'othello-view';                // 選んだ表示を覚えておく名前
function saveView(name) { try { localStorage.setItem(VIEW_KEY, name); } catch (e) {} }
function loadView() { try { return localStorage.getItem(VIEW_KEY); } catch (e) { return null; } }

// onAction(action)：置けるマスがクリックされたときに呼ばれる
export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  const button = $('view-btn');
  const hud = createHud();
  const view2d = createView2d({ boardEl: $('board'), onAction });
  let view3d = null;            // 3D の盤は、最初に選ばれたときに作る
  let boardView = view2d;       // 今使っている盤
  let shown = null;             // 最後に見せた内容（切り替えたときに、同じ盤を出すため）

  function useView(next) {
    boardView.setVisible(false);
    boardView = next;
    boardView.setVisible(true);
    boardView.show({ ...shown, events: [] });     // 切り替えただけなので、動きはつけない
    button.textContent = boardView === view2d ? '3Dで表示' : '2Dで表示';
  }
  async function switchTo3d() {
    button.disabled = true;
    button.textContent = '読み込み中…';
    try {
      if (!view3d) {
        const { createView3d } = await import('./view-3d.js');
        view3d = createView3d({ container: $('board-3d'), onAction, onLost: () => fallBackTo2d() });
      }
      useView(view3d);
      saveView('3d');
    } catch (e) {
      console.error(e);
      fallBackTo2d();
    }
    button.disabled = false;
  }
  // 3D を使えないときは、2D のまま遊べるようにする
  function fallBackTo2d() {
    $('board-3d').textContent = '';
    view3d = null;
    useView(view2d);
    HubKit.toast('3Dを表示できないため、2Dで表示します', 4000);
  }

  button.addEventListener('click', () => {
    if (boardView === view2d) switchTo3d();
    else { useView(view2d); saveView('2d'); }
  });
  // 3D の部品を読み込んでいる間に、最初の盤が show で届く
  if (loadView() === '3d') switchTo3d();

  return {
    show(content) {
      shown = content;
      hud.show(content);
      boardView.show(content);
    },
    stop: hud.hidePass
  };
}
