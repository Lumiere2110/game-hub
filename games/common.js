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
  /* ---- 一手戻る：確認ダイアログとお知らせ ---- */
  #hk-dialog { position: fixed; inset: 0; z-index: 1100; display: none; align-items: center; justify-content: center; background: rgba(5,7,15,0.7); padding: 16px; }
  #hk-dialog.show { display: flex; animation: hk-fade 0.2s ease-out; }
  #hk-dialog .hk-dbox { width: 380px; max-width: 100%; background: #121733; border: 1px solid #3a4278; border-radius: 16px; padding: 20px; text-align: center;
    color: #dfe4ff; font-family: "Segoe UI", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif; box-shadow: 0 20px 60px rgba(0,0,0,0.6); animation: hk-rise 0.25s ease-out; }
  #hk-dialog h3 { margin: 0 0 8px; font-size: 18px; color: #ffe066; }
  #hk-dialog p { margin: 0 0 14px; font-size: 14px; line-height: 1.7; color: #c9d0f5; }
  #hk-dialog .hk-dbtns { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  #hk-dialog button { border: 1px solid #6ea8ff; background: transparent; color: #eef0ff; padding: 8px 18px; border-radius: 999px; font-size: 14px; cursor: pointer; }
  #hk-dialog button.p { background: linear-gradient(180deg, #5a6bff, #3444c4); border-color: transparent; }
  #hk-toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 1200; background: rgba(18,23,51,0.95); color: #eef0ff;
    border: 1px solid #3a4278; padding: 10px 18px; border-radius: 999px; font-size: 14px; pointer-events: none; opacity: 0; transition: opacity 0.25s; max-width: 92vw; text-align: center;
    font-family: "Segoe UI", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif; }
  #hk-toast.show { opacity: 1; }
  .hk-btn:disabled { opacity: 0.4; cursor: default; }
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

  // ===================================================================
  //  ダイアログとお知らせ（一手戻るの同意などで使う）
  // ===================================================================
  let dlg = null, toastEl = null, toastTimer = null;
  HubKit.dialog = (title, text, buttons) => {
    if (!dlg) { dlg = document.createElement('div'); dlg.id = 'hk-dialog'; document.body.appendChild(dlg); }
    dlg.innerHTML = '<div class="hk-dbox"><h3></h3><p></p><div class="hk-dbtns"></div></div>';
    dlg.querySelector('h3').textContent = title;
    dlg.querySelector('p').textContent = text;
    const box = dlg.querySelector('.hk-dbtns');
    for (const b of buttons) {
      const e = document.createElement('button');
      e.textContent = b.label;
      if (b.primary) e.className = 'p';
      e.addEventListener('click', () => { HubKit.closeDialog(); if (b.onClick) b.onClick(); });
      box.appendChild(e);
    }
    dlg.classList.add('show');
  };
  HubKit.closeDialog = () => { if (dlg) dlg.classList.remove('show'); };
  HubKit.toast = (text, ms = 2600) => {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'hk-toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  };

  // ===================================================================
  //  一手戻る
  //   ゲーム側は HubUndo.setup(adapter) を呼び、手を進める関数の前後で
  //   HubUndo.before(手を打った人のid) / HubUndo.after(成功したか) を呼ぶ。
  //   戻すには「押した本人を除く人間のプレイヤー」の過半数の同意がいる。CPU は数えない
  //   （CPU と1対1なら、同意する人がいないのでそのまま戻る＝CPU は必ず同意）。
  //   adapter: get() / set(state) / refresh() / mode() / isHost() / myId()
  //            people() → [{id,name,cpu}] / sendToHost(msg) / sendTo(id,msg)
  //            peer: true なら2人が対等につながるゲーム（盤ゲーム）。sendPeer(msg) を使う
  //            active() → 今戻せる状態か（省略時は結果画面などが出ていないとき）
  // ===================================================================
  const HubUndo = window.HubUndo = (() => {
    let A = null, hist = [], pend = null, depth = 0, vote = null, gameTag = null, ubtn = null;
    const MAX = 80;
    const isLocal = () => A.mode() !== 'online';
    const authority = () => !A.peer && (isLocal() || A.isHost());
    const person = id => A.people().find(p => p.id === id);
    const nameOf = id => { const p = person(id); return p ? p.name : '？'; };
    const humans = () => A.people().filter(p => !p.cpu);
    const overlayOpen = () => { const o = document.getElementById('overlay'); return o && (o.classList.contains('show') || getComputedStyle(o).display !== 'none'); };
    const active = () => A && (A.active ? A.active() : !overlayOpen());

    function ensureBtn() {
      if (ubtn || !document.body) return;
      ubtn = document.createElement('button');
      ubtn.className = 'hk-btn';
      ubtn.id = 'hk-undo-btn';
      ubtn.textContent = '↶ 一手戻る';
      ubtn.addEventListener('click', e => { e.stopPropagation(); request(); });
      const bar = document.getElementById('topbar-right');
      if (bar) bar.insertBefore(ubtn, bar.firstChild);
      else { ubtn.classList.add('hk-float'); ubtn.style.right = '110px'; document.body.appendChild(ubtn); }
    }
    // ---- 記録（手を進める側だけが持つ） ----
    function before(actorId) {
      if (!A || depth++ > 0) return;
      const g = A.get();
      if (!g || (!authority() && !A.peer)) { pend = null; return; }
      if (A.tag) { const t = A.tag(); if (t !== gameTag) { gameTag = t; hist = []; } }
      else if (!g.__hk) { g.__hk = Math.random().toString(36).slice(2, 8); hist = []; }
      pend = { s: JSON.stringify(g), actor: actorId };
    }
    function after(ok) {
      if (!A || --depth > 0) return;
      depth = 0;
      const p = pend; pend = null;
      if (!p || ok === false || (ok && ok.ok === false)) return;
      const g = A.get();
      if (!g || JSON.stringify(g) === p.s) return;
      const who = person(p.actor);
      hist.push({ s: p.s, actor: p.actor, human: !(who && who.cpu) });
      if (hist.length > MAX) hist.shift();
      if (vote) { finish(false, '投票中に手が進んだので、一手戻るは取り消されました'); }
    }
    function target() { for (let i = hist.length - 1; i >= 0; i--) if (hist[i].human) return i; return -1; }
    function applyUndo() {
      const i = target();
      if (i < 0) return false;
      const s = hist[i].s;
      hist.length = i;
      A.set(JSON.parse(s));
      A.refresh();
      return true;
    }
    // ---- 頼む ----
    function request() {
      if (!A) return;
      if (!active()) { HubKit.toast('ゲームのプレイ中だけ使えます'); return; }
      if (A.peer) {
        if (target() < 0) { HubKit.toast('戻せる手がありません'); return; }
        if (A.mode() === 'online') { A.sendPeer({ type: 'hk-undo', op: 'ask', name: 'あいて' }); HubKit.toast('相手の同意を待っています…', 8000); return; }
        return localVote();
      }
      if (isLocal()) return localVote();
      if (A.isHost()) startVote(A.myId());
      else { A.sendToHost({ type: 'hk-undo', op: 'req' }); HubKit.toast('ほかのプレイヤーの同意を待っています…', 8000); }
    }
    // 同じ画面で遊んでいるとき：押した人を選んでもらい、ほかの人に順に聞く
    function localVote() {
      if (target() < 0) { HubKit.toast('戻せる手がありません'); return; }
      const hs = humans();
      if (hs.length <= 1) { applyUndo(); HubKit.toast('一手戻しました'); return; }
      HubKit.dialog('一手戻る', '戻したい人はだれですか？', hs.map(h => ({ label: h.name, primary: true, onClick: () => askEach(h.id) })).concat([{ label: 'やめる' }]));
    }
    function askEach(reqId) {
      const voters = humans().filter(h => h.id !== reqId);
      const need = Math.floor(voters.length / 2) + 1;
      let yes = 0, no = 0, i = 0;
      const next = () => {
        if (yes >= need) { applyUndo(); HubKit.toast(`賛成 ${yes} 人で一手戻しました`); return; }
        if (no > voters.length - need) { HubKit.toast(`反対が多かったので戻しませんでした（賛成 ${yes} ／ 反対 ${no}）`); return; }
        const v = voters[i++];
        HubKit.dialog(`${v.name}さんに確認`, `${nameOf(reqId)}さんが「一手戻る」を希望しています。賛成しますか？（${need}人の賛成で戻ります）`, [
          { label: '賛成', primary: true, onClick: () => { yes++; next(); } },
          { label: '反対', onClick: () => { no++; next(); } }
        ]);
      };
      next();
    }
    // オンライン（ホストが集計する）
    function startVote(reqId) {
      const tell = (id, text) => { if (id === A.myId()) HubKit.toast(text); else A.sendTo(id, { type: 'hk-undo', op: 'info', text }); };
      if (vote) { tell(reqId, 'いまは別の「一手戻る」の投票中です'); return; }
      if (target() < 0) { tell(reqId, '戻せる手がありません'); return; }
      const voters = humans().filter(h => h.id !== reqId);
      if (!voters.length) { applyUndo(); broadcast('一手戻しました'); return; }
      vote = { id: Math.random().toString(36).slice(2, 8), req: reqId, voters: voters.map(v => v.id), need: Math.floor(voters.length / 2) + 1, yes: new Set(), no: new Set() };
      const text = `${nameOf(reqId)}さんが「一手戻る」を希望しています。賛成しますか？（${vote.need}人の賛成で戻ります）`;
      for (const id of vote.voters) {
        if (id === A.myId()) showAsk(vote.id, text, yes => castVote(vote && vote.id, A.myId(), yes));
        else A.sendTo(id, { type: 'hk-undo', op: 'ask', vid: vote.id, text });
      }
      tell(reqId, 'ほかのプレイヤーの同意を待っています…');
    }
    function showAsk(vid, text, answer) {
      HubKit.dialog('一手戻る？', text, [
        { label: '賛成', primary: true, onClick: () => answer(true) },
        { label: '反対', onClick: () => answer(false) }
      ]);
    }
    function castVote(vid, voterId, yes) {
      if (!vote || vote.id !== vid || !vote.voters.includes(voterId)) return;
      (yes ? vote.yes : vote.no).add(voterId);
      (yes ? vote.no : vote.yes).delete(voterId);
      const y = vote.yes.size, n = vote.no.size, total = vote.voters.length;
      if (y >= vote.need) finish(true, `賛成 ${y} 人で一手戻しました`);
      else if (n > total - vote.need) finish(false, `反対が多かったので戻しませんでした（賛成 ${y} ／ 反対 ${n}）`);
    }
    function finish(ok, text) {
      vote = null;
      if (ok) applyUndo();
      broadcast(text, true);
    }
    function broadcast(text, close) {
      HubKit.toast(text);
      if (close) HubKit.closeDialog();
      for (const p of A.people()) if (!p.cpu && p.id !== A.myId()) A.sendTo(p.id, { type: 'hk-undo', op: 'result', text });
    }
    // ---- 受信 ----
    function handle(data, fromId) {
      if (!A || !data || data.type !== 'hk-undo') return false;
      const op = data.op;
      if (A.peer) {
        if (op === 'ask') HubKit.dialog('一手戻る？', '相手が「一手戻る」を希望しています。賛成しますか？', [
          { label: '賛成', primary: true, onClick: () => { A.sendPeer({ type: 'hk-undo', op: 'answer', yes: true }); applyUndo(); HubKit.toast('一手戻しました'); } },
          { label: '反対', onClick: () => A.sendPeer({ type: 'hk-undo', op: 'answer', yes: false }) }
        ]);
        else if (op === 'answer') { if (data.yes) { applyUndo(); HubKit.toast('相手が賛成したので一手戻しました'); } else HubKit.toast('相手が反対したので戻しませんでした'); }
        return true;
      }
      if (A.isHost()) {
        if (op === 'req') startVote(fromId);
        else if (op === 'vote') castVote(data.vid, fromId, !!data.yes);
      } else {
        if (op === 'ask') showAsk(data.vid, data.text, yes => A.sendToHost({ type: 'hk-undo', op: 'vote', vid: data.vid, yes }));
        else if (op === 'result') { HubKit.closeDialog(); HubKit.toast(data.text); }
        else if (op === 'info') HubKit.toast(data.text);
      }
      return true;
    }
    return {
      setup(adapter) { A = adapter; hist = []; if (document.body) ensureBtn(); else document.addEventListener('DOMContentLoaded', ensureBtn); },
      before, after, handle, request,
      // 盤ゲーム用：手を打つ前に今の状態を記録する（before/after の代わり）
      push(actorId, auto) {
        if (!A) return;
        const g = A.get();
        if (!g) return;
        if (A.tag) { const t = A.tag(); if (t !== gameTag) { gameTag = t; hist = []; } }
        const who = person(actorId);
        hist.push({ s: JSON.stringify(g), actor: actorId, human: !auto && !(who && who.cpu) });
        if (hist.length > MAX) hist.shift();
      },
      reset() { hist = []; vote = null; },
      get size() { return hist.length; }
    };
  })();

  // ===================================================================
  // パーティ（ハブの「パーティを作成」から遊ぶとき）
  //   ハブがこのゲームを iframe で開き、postMessage で役割を教えてくれる。
  //   ゲーム側は HubParty.register({ host(name), join(name, code) }) で
  //   「部屋を作る」「部屋に入る」の方法を教える。部屋のコードはハブが全員に配る。
  //   観戦する人には、ゲームを作った人（ゲームホスト）の画面を映して送る。
  // ===================================================================
  const HubParty = window.HubParty = (() => {
    const inParty = window.parent !== window && /[?&]party=1\b/.test(location.search);
    let A = null, info = null, started = false, mirrorTimer = null, lastSent = '', headSent = false;
    const post = m => { try { window.parent.postMessage(Object.assign({ __gh: true }, m), '*'); } catch (e) {} };

    // ゲームが部屋を作ったら（Peer の id が「〜-room-コード」）そのコードをハブに知らせる
    if (inParty && window.Peer) {
      const Orig = window.Peer;
      const Wrapped = function (...args) {
        const p = new Orig(...args);
        const id = typeof args[0] === 'string' ? args[0] : '';
        if (/-room-/.test(id)) p.on('open', () => post({ type: 'room', id }));
        return p;
      };
      Wrapped.prototype = Orig.prototype;
      window.Peer = Wrapped;
    }

    function tryStart() {
      if (!A || !info || started) return;
      if (info.gameHost) { started = true; A.host(info.name); }
      else if (info.code) { started = true; A.join(info.name, info.code); }
    }

    // ---- 観戦用に画面を写す ----
    function headHtml() {
      return [...document.querySelectorAll('style, link[rel="stylesheet"]')].map(el =>
        el.tagName === 'STYLE' ? `<style>${el.textContent}</style>` : `<link rel="stylesheet" href="${el.href}">`).join('');
    }
    function bodyHtml() {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('script, #hk-undo-btn').forEach(el => el.remove());
      // canvas は画像にして送る
      const src = document.body.querySelectorAll('canvas');
      clone.querySelectorAll('canvas').forEach((c, i) => {
        const img = document.createElement('img');
        try { img.src = src[i].toDataURL('image/jpeg', 0.6); } catch (e) {}
        img.className = c.className; if (c.id) img.id = c.id;
        img.setAttribute('style', (c.getAttribute('style') || '') + `;width:${src[i].clientWidth}px;height:${src[i].clientHeight}px`);
        c.replaceWith(img);
      });
      // 入力欄の中身も見えるように
      const ins = document.body.querySelectorAll('input, textarea');
      clone.querySelectorAll('input, textarea').forEach((el, i) => { if (ins[i]) el.setAttribute('value', ins[i].value); });
      return clone.innerHTML;
    }
    function sendFrame() {
      const html = bodyHtml();
      if (html === lastSent && headSent) return;
      lastSent = html;
      const m = { type: 'frame', html, bodyClass: document.body.className, htmlClass: document.documentElement.className, title: document.title };
      if (!headSent) { m.head = headHtml(); headSent = true; }
      post(m);
    }
    function setMirror(on) {
      clearInterval(mirrorTimer); mirrorTimer = null;
      if (on) { headSent = false; sendFrame(); mirrorTimer = setInterval(sendFrame, 500); }
    }

    if (inParty) {
      window.addEventListener('message', e => {
        if (e.source !== window.parent) return;
        const d = e.data;
        if (!d || !d.__gh) return;
        if (d.type === 'init') { info = d; tryStart(); if (d.mirror && d.gameHost) setMirror(true); }
        else if (d.type === 'room') { if (info) { info.code = d.code; tryStart(); } }
        else if (d.type === 'mirror') setMirror(!!d.on);
        else if (d.type === 'resend') headSent = false;
      });
      // ゲーム内の「← ハブへ」は、iframe の中でハブを開かずにパーティ画面へ戻る
      document.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[href$="index.html"]');
        if (a) { e.preventDefault(); post({ type: 'exit' }); }
      }, true);
      document.documentElement.classList.add('hk-party');
    }
    return {
      inParty,
      register(adapter) { A = adapter; if (inParty) post({ type: 'hello' }); tryStart(); },
      get info() { return info; }
    };
  })();
  // パーティでないとき・ゲームが register しないときは何もしない
  if (HubParty.inParty) document.addEventListener('DOMContentLoaded', () => setTimeout(() => { if (!HubParty.info) window.parent.postMessage({ __gh: true, type: 'hello' }, '*'); }, 300));
})();
