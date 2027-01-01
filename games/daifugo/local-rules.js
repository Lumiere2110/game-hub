// 大富豪のローカルルール：名前と説明の一覧、選ぶ画面、選んだものの保存。
// key は、ルール（rules.js・cards.js）の中で R.key として使われる。
import { esc } from '../core/html.js';

const RULE_DEFS = [
  { key: 'kaidan',      name: '階段',             desc: '場に出ているカードの「次の数字（＋1）」しか出せません（革命中・Jバック中は−1）' },
  { key: 'seqRev',      name: '階段革命',         desc: '同じマークの連番（階段）を4枚以上で出すと革命になります' },
  { key: 'numLock',     name: '数字縛り',         desc: '数字が＋1ずつ続けて出されると、場が流れるまで＋1の数字しか出せなくなります' },
  { key: 'parity',      name: '奇数・偶数縛り',   desc: '奇数（偶数）が続けて出されると、場が流れるまで奇数（偶数）しか出せなくなります（例：3→5→7→9）' },
  { key: 'suitLock',    name: 'マーク縛り',       desc: '同じマークが続けて出されると、場が流れるまで同じマークしか出せなくなります' },
  { key: 'jokerFinish', name: 'ジョーカー上がり禁止', desc: '最後の1枚（上がりの手）にジョーカーを使うと反則上がりで最下位になります' },
  { key: 'threeFinish', name: '3上がり禁止',       desc: '革命中に3で上がると反則上がりで最下位になります' },
  { key: 'seven',       name: '7渡し',            desc: '7を出したら、出した7の枚数だけ好きな人に要らないカードを渡せます' },
  { key: 'nineRev',     name: '9革命',            desc: '9を3枚出すと革命になります' },
  { key: 'ten',         name: '10捨て',           desc: '10を出したら、出した10の枚数まで要らないカードを捨てられます' },
  { key: 'jback',       name: 'ジャックリ（Jバック）', desc: 'Jを出すと、場が流れるまで強さの順が逆になります（3→4→5→6 が 6→5→4→3 に）' },
  { key: 'spade3',      name: 'スペ3',            desc: 'ジョーカー1枚出しに対してだけ、♠3を1枚出して勝てます（場が流れます）' }
];

const STORAGE_KEY = 'daifugo-local-rules';
let chosen = {};
try { chosen = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) {}
function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(chosen)); } catch (e) {} }

export const getLocalRules = () => ({ ...chosen });

// 最初のメニューに足すボタンと、選んでいるルールの一覧
export function menuExtra({ showOverlay, back }) {
  const active = RULE_DEFS.filter(rule => chosen[rule.key]).map(rule => esc(rule.name));
  return {
    buttons: [{ label: 'ローカルルール' + (active.length ? `（${active.length}）` : ''), onClick: () => showChooser(showOverlay, back) }],
    html: active.length ? `<div class="lr-on">ローカルルール：${active.join('・')}</div>` : ''
  };
}

// 選ぶ画面（オンラインではホストの設定が使われる）
function showChooser(showOverlay, back) {
  const items = RULE_DEFS.map(rule => `
    <label class="lr-item${chosen[rule.key] ? ' on' : ''}">
      <input type="checkbox" data-key="${rule.key}"${chosen[rule.key] ? ' checked' : ''}>
      <span class="lr-text"><b>${esc(rule.name)}</b><small>${esc(rule.desc)}</small></span>
    </label>`).join('');
  showOverlay('ローカルルール', '遊びたいルールにチェックを入れてください。オンライン対戦ではホストの設定が使われます', [
    { label: '決定', primary: true, onClick: () => { save(); back(); } },
    { label: 'すべて外す', onClick: () => { chosen = {}; showChooser(showOverlay, back); } }
  ], `<div class="lr-list">${items}</div>`);
  document.querySelectorAll('input[data-key]').forEach(box => box.addEventListener('change', () => {
    chosen[box.dataset.key] = box.checked;
    box.closest('.lr-item').classList.toggle('on', box.checked);
  }));
}

// ルール説明に付ける一覧。ゲーム中なら、そのゲームで有効なものに印を付ける
export function localRulesHtml(view) {
  const active = view ? view.rules : chosen;
  return `<h3>ローカルルール</h3>
    <p>タイトル画面の「ローカルルール」で追加できます。${view ? '今のゲーム' : '今の設定'}で有効なものに ✔ が付いています。</p>
    <ul class="rules">${RULE_DEFS.map(rule => `<li>${active[rule.key] ? '✔ ' : ''}<b>${esc(rule.name)}</b>：${esc(rule.desc)}</li>`).join('')}</ul>`;
}
