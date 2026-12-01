// =====================================================================
//  ゲームハブ共通部品（全ゲームで読み込む）
//   - HubKit.onRules(fn)   : 「ルール説明」ボタン（上のバー）を出し、押したら fn を呼ぶ
//   - HubKit.openRules(html, title) : ルール説明のウィンドウを開く（ゲーム中でも開ける）
//   - HubKit.moveGrid(opts) : 駒の動ける場所の図（HTML文字列）を作る
// =====================================================================
(() => {
  if (window.HubKit) return;
  const css = `
  .hk-btn { background: transparent; border: 1px solid #3a4278; color: #b9c2f0; padding: 6px 14px; border-radius: 999px;
    font-size: 12px; cursor: pointer; white-space: nowrap; font-family: inherit; }
  .hk-btn:hover { border-color: #6ea8ff; color: #eef0ff; }
  .hk-btn.hk-float { position: fixed; top: 10px; right: 10px; z-index: 900; background: rgba(10,12,26,0.85); }
  #hk-rules { position: fixed; inset: 0; z-index: 1000; display: none; align-items: flex-start; justify-content: center;
    background: rgba(5,7,15,0.82); padding: 24px 12px; overflow-y: auto; }
  #hk-rules.show { display: flex; animation: hk-fade 0.22s ease-out; }
  #hk-rules .hk-box { position: relative; width: 640px; max-width: 100%; margin: auto 0; background: #121733; border: 1px solid #3a4278;
    border-radius: 16px; padding: 22px 20px 18px; color: #dfe4ff; box-shadow: 0 20px 60px rgba(0,0,0,0.6);
    font-family: "Segoe UI", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif; animation: hk-rise 0.28s cubic-bezier(.2,.9,.3,1.2); }
  #hk-rules h2 { margin: 0 0 12px; font-size: 22px; color: #ffe066; text-align: center; }
  #hk-rules h3 { margin: 16px 0 6px; font-size: 16px; color: #9fe3ff; }
  #hk-rules p, #hk-rules li { font-size: 14px; line-height: 1.75; color: #c9d0f5; }
  #hk-rules p { margin: 0 0 8px; }
  #hk-rules ul, #hk-rules ol { margin: 0 0 8px; padding-left: 22px; text-align: left; }
  #hk-rules b { color: #ffe066; }
  #hk-rules .hk-body { text-align: left; }
  #hk-rules .hk-close { position: absolute; top: 10px; right: 12px; background: transparent; border: none; color: #9aa3d6; font-size: 24px; cursor: pointer; line-height: 1; }
  #hk-rules .hk-close:hover { color: #fff; }
  #hk-rules .hk-ok { display: block; margin: 16px auto 0; background: linear-gradient(180deg, #5a6bff, #3444c4); color: #fff; border: none;
    padding: 9px 28px; font-size: 14px; border-radius: 999px; cursor: pointer; }
  .hk-pieces { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin: 8px 0; }
  .hk-piece { background: rgba(255,255,255,0.04); border: 1px solid #2a3160; border-radius: 12px; padding: 8px; text-align: center; }
  .hk-piece .hk-name { font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 6px; }
  .hk-piece .hk-note { font-size: 12px; color: #9aa3d6; line-height: 1.5; margin-top: 6px; }
  .hk-grid { display: inline-grid; gap: 2px; background: #2a3160; padding: 2px; border-radius: 6px; }
  .hk-grid span { width: 18px; height: 18px; background: #0d1128; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #fff; border-radius: 2px; }
  .hk-grid span.c { background: #ffe066; color: #3a2a00; font-weight: 800; }
  .hk-grid span.s { background: #4cc985; }
  .hk-grid span.l { background: #2f7f57; }
  .hk-grid span.j { background: #ff9f43; }
  .hk-legend { font-size: 12px; color: #9aa3d6; display: flex; gap: 12px; flex-wrap: wrap; margin: 4px 0 8px; }
  .hk-legend i { display: inline-block; width: 12px; height: 12px; border-radius: 2px; vertical-align: -1px; margin-right: 4px; }
  @keyframes hk-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes hk-rise { from { opacity: 0; transform: translateY(18px) scale(0.97); } to { opacity: 1; transform: none; } }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  let rulesFn = null, modal = null, btn = null;
  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'hk-rules';
    modal.innerHTML = '<div class="hk-box"><button class="hk-close" aria-label="閉じる">×</button><h2></h2><div class="hk-body"></div><button class="hk-ok">閉じる</button></div>';
    modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('.hk-close, .hk-ok')) HubKit.closeRules(); });
    document.body.appendChild(modal);
    return modal;
  }
  function ensureButton() {
    if (btn || !rulesFn || !document.body) return;
    btn = document.createElement('button');
    btn.className = 'hk-btn';
    btn.id = 'hk-rules-btn';
    btn.textContent = 'ルール説明';
    btn.addEventListener('click', e => { e.stopPropagation(); rulesFn(); });
    const bar = document.getElementById('topbar-right');
    if (bar) bar.insertBefore(btn, bar.firstChild);
    else { btn.classList.add('hk-float'); document.body.appendChild(btn); }
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal && modal.classList.contains('show')) HubKit.closeRules(); }, true);

  const HubKit = window.HubKit = {
    onRules(fn) {
      rulesFn = fn;
      if (document.body) ensureButton(); else document.addEventListener('DOMContentLoaded', ensureButton);
    },
    showRules() { if (rulesFn) rulesFn(); },
    openRules(html, title) {
      if (!title) { const h = document.querySelector('h1'); title = h && h.textContent.trim() ? h.textContent.trim() + 'のルール' : 'ルール説明'; }
      const m = ensureModal();
      m.querySelector('h2').textContent = title;
      m.querySelector('.hk-body').innerHTML = html;
      m.classList.add('show');
      m.scrollTop = 0;
    },
    closeRules() { if (modal) modal.classList.remove('show'); },
    // 駒の動き図。前（相手側）が上。steps=1マス、slides=何マスでも、jumps=飛び越えて行ける
    moveGrid({ size = 5, steps = [], slides = [], jumps = [] }) {
      const h = Math.floor(size / 2);
      const mark = {};
      for (const [dr, dc] of slides) for (let k = 1; k <= h; k++) { const r = h + dr * k, c = h + dc * k; if (r >= 0 && c >= 0 && r < size && c < size) mark[r + ',' + c] = 'l'; }
      for (const [dr, dc] of steps) mark[(h + dr) + ',' + (h + dc)] = 's';
      for (const [dr, dc] of jumps) mark[(h + dr) + ',' + (h + dc)] = 'j';
      let cells = '';
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
        const k = r + ',' + c;
        cells += r === h && c === h ? '<span class="c">駒</span>' : `<span class="${mark[k] || ''}"></span>`;
      }
      return `<div class="hk-grid" style="grid-template-columns:repeat(${size},18px)">${cells}</div>`;
    },
    legend(withJump = true) {
      return `<div class="hk-legend"><span><i style="background:#4cc985"></i>1マス動ける</span><span><i style="background:#2f7f57"></i>その方向へ何マスでも（駒を飛び越えられない）</span>${withJump ? '<span><i style="background:#ff9f43"></i>そのマスへ飛んで行ける</span>' : ''}<span>上が前（相手側）</span></div>`;
    },
    pieces(list) {
      return `<div class="hk-pieces">${list.map(p => `<div class="hk-piece"><div class="hk-name">${p.name}</div>${HubKit.moveGrid(p)}${p.note ? `<div class="hk-note">${p.note}</div>` : ''}</div>`).join('')}</div>`;
    }
  };
})();
