// 画面の上に重ねるお知らせ（メニュー・結果・接続中など）。中身はゲームごとに渡す。
// ページには #overlay と、その中の #overlay-title / -text / -extra / -buttons が必要。
import { esc } from './html.js';

const $ = id => document.getElementById(id);
export const NAME_LENGTH = 8;            // 名前の長さの上限
const NAME_KEY = 'cardgame-name';        // 名前を覚えておく場所。どのゲームでも同じ名前を使う

export function createOverlay() {
  const overlay = {
    // buttons … { label, onClick, primary, disabled } の一覧　html … 文の下に足す部分
    show(title, text, buttons = [], html = '') {
      $('overlay-title').textContent = title;
      $('overlay-text').textContent = text;
      $('overlay-text').style.display = text ? '' : 'none';
      $('overlay-extra').innerHTML = html;
      $('overlay-buttons').replaceChildren(...buttons.map(b => {
        const button = document.createElement('button');
        button.className = 'choice' + (b.primary ? '' : ' secondary');
        button.textContent = b.label;
        button.disabled = !!b.disabled;
        button.addEventListener('click', b.onClick);
        return button;
      }));
      $('overlay').classList.add('show');
    },
    hide() { $('overlay').classList.remove('show'); },
    isOpen: () => $('overlay').classList.contains('show'),

    // 部屋のコードを入れてもらう画面
    askCode({ onCode, onBack }) {
      const submit = () => {
        const code = $('code-input').value.trim().toUpperCase();
        if (code) onCode(code);
      };
      overlay.show('部屋に入る', 'ホストから伝えられた1文字のコードを入力してください', [
        { label: '接続する', primary: true, onClick: submit },
        { label: '戻る', onClick: onBack }
      ], '<input id="code-input" maxlength="1" placeholder="例: A" autocomplete="off" />');
      $('code-input').focus();
      $('code-input').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    },

    // 名前を入れてもらい、部屋を作るか、コードを入れて入るかを選んでもらう画面（3人以上のゲーム用）
    askName({ title, text, onHost, onJoin, onBack }) {
      let saved = '';
      try { saved = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
      const withName = next => {
        const input = $('name-input'), name = input.value.trim();
        if (!name) { input.focus(); input.placeholder = '名前を入力してください'; return; }
        try { localStorage.setItem(NAME_KEY, name); } catch (e) {}
        next(name);
      };
      const join = () => withName(name => {
        const code = $('code-input').value.trim().toUpperCase();
        if (code) onJoin(name, code); else $('code-input').focus();
      });
      overlay.show(title, text, [
        { label: '部屋を作る（ホスト）', primary: true, onClick: () => withName(onHost) },
        { label: '戻る', onClick: onBack }
      ], `<input id="name-input" maxlength="${NAME_LENGTH}" placeholder="なまえ" autocomplete="off" value="${esc(saved)}" style="width:200px" />
        <div class="row"><input id="code-input" maxlength="1" placeholder="コード" autocomplete="off" />
        <button id="join-btn" class="choice">部屋に入る</button></div>`);
      $('join-btn').addEventListener('click', join);
      $('code-input').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
    }
  };
  return overlay;
}

// 部屋のコードと「コピー」ボタン。show の html に入れて、表示した後に listenCopy を呼ぶ
export const codeHtml = code => `<div id="room-code">${code}</div>
  <button id="copy-code-btn" class="choice secondary">コードをコピー</button>`;
export function listenCopy(code) {
  const button = $('copy-code-btn');
  button.addEventListener('click', () => navigator.clipboard.writeText(code).then(() => {
    button.textContent = 'コピーしました！';
    setTimeout(() => { button.textContent = 'コードをコピー'; }, 1500);
  }));
}
