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
  /* ---- 演出（メニュー切り替え・得点・ダメージ・クリア） ---- */
  #overlay.hk-in { animation: hk-fade 0.25s ease-out; }
  #overlay.hk-in > *, #overlay.hk-in #overlay-box > * { animation: hk-rise 0.38s cubic-bezier(.2,.9,.3,1.2) both; }
  #overlay.hk-in > :nth-child(2), #overlay.hk-in #overlay-box > :nth-child(2) { animation-delay: 0.05s; }
  #overlay.hk-in > :nth-child(3), #overlay.hk-in #overlay-box > :nth-child(3) { animation-delay: 0.1s; }
  #overlay.hk-in > :nth-child(n+4), #overlay.hk-in #overlay-box > :nth-child(n+4) { animation-delay: 0.15s; }
  #overlay.hk-in #overlay-buttons > * { animation: hk-pop 0.35s cubic-bezier(.2,.9,.3,1.4) both; }
  #overlay.hk-in #overlay-buttons > :nth-child(2) { animation-delay: 0.22s; }
  #overlay.hk-in #overlay-buttons > :nth-child(3) { animation-delay: 0.27s; }
  #overlay.hk-in #overlay-buttons > :nth-child(4) { animation-delay: 0.32s; }
  #overlay.hk-in #overlay-buttons > :nth-child(n+5) { animation-delay: 0.37s; }
  #overlay.hk-win #overlay-title { animation: hk-win 1.2s ease-out both !important; }
  #overlay.hk-lose #overlay-title { animation: hk-shake 0.5s ease both !important; }
  .hk-bump { animation: hk-bump 0.45s cubic-bezier(.2,.9,.3,1.4); }
  .hk-down { animation: hk-down 0.5s ease; }
  .hk-ib { display: inline-block; }
  .hk-shake { animation: hk-shake 0.45s ease; }
  #hk-flash { position: fixed; inset: 0; pointer-events: none; z-index: 950; opacity: 0; }
  #hk-flash.go { animation: hk-flash 0.5s ease-out; }
  .hk-confetti { position: fixed; top: -12px; width: 9px; height: 14px; border-radius: 2px; pointer-events: none; z-index: 960;
    animation: hk-fall linear forwards; }
  .hk-float { position: fixed; pointer-events: none; z-index: 960; font-weight: 800; font-size: 20px; color: #ffe066;
    text-shadow: 0 2px 8px rgba(0,0,0,0.7); animation: hk-floatup 1s ease-out forwards; }
  @keyframes hk-pop { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }
  @keyframes hk-bump { 0% { transform: scale(1); } 40% { transform: scale(1.35); color: #ffe066; } 100% { transform: scale(1); } }
  @keyframes hk-down { 0% { transform: none; } 30% { transform: scale(1.3); color: #ff6b81; } 100% { transform: none; } }
  @keyframes hk-shake { 0%,100% { transform: none; } 20% { transform: translateX(-8px); } 40% { transform: translateX(7px); } 60% { transform: translateX(-5px); } 80% { transform: translateX(3px); } }
  @keyframes hk-flash { 0% { opacity: 0.45; } 100% { opacity: 0; } }
  @keyframes hk-win { 0% { transform: scale(0.3); opacity: 0; } 50% { transform: scale(1.25); opacity: 1; } 70% { transform: scale(0.95); } 100% { transform: scale(1); text-shadow: 0 0 24px rgba(255,224,102,0.9); } }
  @keyframes hk-fall { to { transform: translate(var(--dx), 110vh) rotate(var(--rot)); } }
  @keyframes hk-floatup { 0% { opacity: 0; transform: translate(-50%, 0) scale(0.7); } 20% { opacity: 1; transform: translate(-50%, -10px) scale(1.1); } 100% { opacity: 0; transform: translate(-50%, -60px) scale(1); } }
  @media (prefers-reduced-motion: reduce) { #overlay.hk-in, #overlay.hk-in *, .hk-bump, .hk-down, .hk-shake, .hk-confetti { animation: none !important; } }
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

  // ===================================================================
  //  演出。ゲーム側から HubKit.fx.○○ を呼んでも使える
  // ===================================================================
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function replay(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;            // アニメーションを最初からやり直す
    el.classList.add(cls);
  }
  const fx = HubKit.fx = {
    bump(el, down) {
      if (!el) return;
      if (getComputedStyle(el).display === 'inline') el.classList.add('hk-ib');
      el.classList.remove('hk-bump', 'hk-down');
      replay(el, down ? 'hk-down' : 'hk-bump');
    },
    shake(el) { replay(el || document.getElementById('wrap') || document.body.firstElementChild, 'hk-shake'); },
    flash(color = '#ff3b5c') {
      let f = document.getElementById('hk-flash');
      if (!f) { f = document.createElement('div'); f.id = 'hk-flash'; document.body.appendChild(f); }
      f.style.background = color;
      replay(f, 'go');
    },
    damage(el) { fx.flash('#ff3b5c'); fx.shake(el); },
    confetti(n = 90) {
      if (reduced()) return;
      const colors = ['#ffe066', '#6ee7a8', '#6ea8ff', '#ff6b81', '#c39bff', '#ff9f43'];
      for (let i = 0; i < n; i++) {
        const c = document.createElement('div');
        c.className = 'hk-confetti';
        c.style.left = Math.random() * 100 + 'vw';
        c.style.background = colors[i % colors.length];
        c.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
        c.style.setProperty('--rot', (Math.random() * 900 - 450) + 'deg');
        c.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
        c.style.animationDelay = Math.random() * 0.5 + 's';
        document.body.appendChild(c);
        setTimeout(() => c.remove(), 4000);
      }
    },
    // 画面上の要素の上に「+10」などの文字を浮かべる
    floatText(el, text, color) {
      if (!el || reduced()) return;
      const r = el.getBoundingClientRect();
      const t = document.createElement('div');
      t.className = 'hk-float';
      t.textContent = text;
      if (color) t.style.color = color;
      t.style.left = (r.left + r.width / 2) + 'px';
      t.style.top = (r.top + 4) + 'px';
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 1100);
    }
  };

  // ---- 自動でつく演出 ----
  const LOSE = /負け|ゲームオーバー|GAME OVER|失敗|敗北|CPUの勝ち|相手の勝ち|残念/;
  const WIN = /勝ち|勝利|クリア|成功|優勝|正解|WIN|おめでとう/;
  // 得点・残機などの数字（変わったら弾ませる）
  const SCORE_SEL = '[id*="score"],[class*="score"],[id*="caps"],[id*="lives"],[class*="lives"],[id*="pile-count"],[id*="chip"],[class*="chip"],[id*="point"],[class*="point"],[class*="pts"],[id="level"],[id="lines"]';
  const LIFE_SEL = '[id*="lives"],[class*="lives"],[id*="life"],[class*="life"]';
  // 画面を描き直すと要素が作り直されるので、id（なければクラス名＋順番）で前の値を覚えておく
  const lastNum = new Map();
  const keyOf = el => el.id ? '#' + el.id : el.className + '@' + [...document.getElementsByClassName(el.classList[0] || '')].indexOf(el);
  const numOf = el => { const m = (el.textContent || '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };

  function setupOverlay() {
    const ov = document.getElementById('overlay');
    if (!ov) return;
    const title = document.getElementById('overlay-title');
    let lastTitle = '';
    // 注意：classList.remove は、そのクラスがなくても「変更」として通知される。
    // 自分で変えたクラスの通知まで拾うと無限ループになる（ゲームが固まる）ので、
    // ないクラスは消さない＋自分の変更の通知は takeRecords() で捨てる。
    const drop = (...cls) => { for (const c of cls) if (ov.classList.contains(c)) ov.classList.remove(c); };
    const play = () => {
      if (!ov.classList.contains('show') && getComputedStyle(ov).display === 'none') { drop('hk-in', 'hk-win', 'hk-lose'); lastTitle = ''; return; }
      const t = title ? title.textContent.trim() : '';
      if (t === lastTitle && ov.classList.contains('hk-in')) return;
      lastTitle = t;
      drop('hk-win', 'hk-lose');
      replay(ov, 'hk-in');
      if (LOSE.test(t)) { ov.classList.add('hk-lose'); fx.shake(); }
      else if (WIN.test(t) && !/引き分け/.test(t)) { ov.classList.add('hk-win'); fx.confetti(); }
    };
    const mo = new MutationObserver(() => { play(); mo.takeRecords(); });
    mo.observe(ov, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true, characterData: true });
    play();
  }
  function setupScores() {
    const check = el => {
      const v = numOf(el);
      if (v == null) return;
      const k = keyOf(el);
      const prev = lastNum.get(k);
      lastNum.set(k, v);
      if (prev == null || prev === v) return;
      // 一番内側の数字の要素だけ動かす
      if (el.querySelector && [...el.querySelectorAll(SCORE_SEL)].some(c => numOf(c) != null)) return;
      if (el.matches(LIFE_SEL) && v < prev) { fx.bump(el, true); fx.damage(); return; }
      fx.bump(el, v < prev);
    };
    const scan = root => { (root.matches && root.matches(SCORE_SEL) ? [root] : []).concat(root.querySelectorAll ? [...root.querySelectorAll(SCORE_SEL)] : []).forEach(el => { if (!el.closest('#hk-rules, #overlay')) check(el); }); };
    // 画面の書き換えが多いゲームでも重くならないよう、変更はまとめて1フレームに1回だけ調べる
    let pending = new Set(), queued = false;
    const flush = () => { queued = false; const t = pending; pending = new Set(); t.forEach(el => { if (el.isConnected) scan(el); }); };
    new MutationObserver(muts => {
      for (const m of muts) {
        const n = m.target.nodeType === 3 ? m.target.parentElement : m.target;
        if (!n || !n.closest || n.closest('.hk-confetti, .hk-float, #hk-flash, #hk-rules')) continue;
        const s = n.closest(SCORE_SEL);
        if (s) pending.add(s);
        m.addedNodes.forEach(a => { if (a.nodeType === 1 && !a.classList.contains('hk-confetti') && !a.classList.contains('hk-float')) pending.add(a); });
      }
      if (pending.size && !queued) { queued = true; setTimeout(flush, 100); }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    scan(document.body);
  }
  function setupFx() { setupOverlay(); setupScores(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupFx); else setTimeout(setupFx, 0);
})();
