// スピードの画面（2D）。届いた内容を描き、タップ・ドラッグ・キーの操作を onPlay(slot, pile) で知らせる。
import { rankOf, suitOf, playablePiles } from './rules.js';

const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const SLOT_KEYS = { 1: 0, 2: 1, 3: 2, 4: 3, a: 0, s: 1, d: 2, f: 3 };
const PILE_KEYS = { ArrowLeft: 0, ArrowRight: 1 };
const DRAG_START = 8;       // これだけ動かしたらドラッグとみなす（px）
const DROP_MARGIN = 18;     // 少し外れていても台札に入ったことにする（px）
const DECK_SIZE = 22;       // 最初の山札の枚数
const $ = id => document.getElementById(id);

function cardEl(card) {
  const el = document.createElement('div');
  if (!card) { el.className = 'pc empty'; return el; }
  const suit = suitOf(card), mark = SUIT_MARK[suit], rank = rankOf(card);
  el.className = 'pc' + (suit === 'H' || suit === 'D' ? ' red' : '');
  el.innerHTML = `<span class="rk">${RANK_LABEL[rank] || rank}</span><span class="st1">${mark}</span><span class="big">${mark}</span>`;
  return el;
}
function backEl() {
  const el = document.createElement('div');
  el.className = 'pc back';
  return el;
}

// isBlocked … メニューなどが重なっていて、キー操作を受け付けないとき true を返す関数
export function createView({ onPlay, isBlocked }) {
  let view = null, otherName = '相手';
  let selected = -1;              // 台札を選ぶのを待っている場札
  let drag = null;                // ドラッグ中 { slot, el, x0, y0, id, ghost, ox, oy }
  let ignoreClick = false;        // ドラッグを離した直後のクリックを無視する
  let lastTops = [null, null];
  let callTimer = null;

  const piles = slot => view && slot >= 0 ? playablePiles(view, slot) : [];

  // ---------- 描く ----------
  function render() {
    if (!view) return;
    const dragSlot = drag && drag.ghost ? drag.slot : -1;
    $('opp-field').replaceChildren(...view.otherField.map(cardEl));
    $('my-field').replaceChildren(...view.field.map((card, slot) => {
      const el = cardEl(card);
      el.classList.add('mine');
      el.classList.toggle('sel', slot === selected);
      el.classList.toggle('dragging', slot === dragSlot);
      el.addEventListener('pointerdown', e => startDrag(e, slot, el));
      el.addEventListener('click', () => { if (!ignoreClick) chooseCard(slot); });
      return el;
    }));
    $('opp-deck').textContent = view.otherDeck;
    $('my-deck').textContent = view.deck;
    const targets = piles(dragSlot >= 0 ? dragSlot : selected);
    view.piles.forEach(({ top, count }, p) => {
      const el = top ? cardEl(top) : backEl();
      if (targets.includes(p)) el.classList.add('target');
      if (top && top !== lastTops[p]) el.classList.add('bump');      // 新しいカードが出たら弾ませる
      lastTops[p] = top;
      el.addEventListener('click', () => choosePile(p));
      $('pile-' + p).replaceChildren(el);
      $('pile-count-' + p).textContent = count ? `${count}枚` : '';
    });
    $('opp-name').textContent = otherName;
    $('my-name').textContent = 'あなた';
    if (view.phase === 'ready') $('msg').textContent = '';
    if (view.phase === 'play') {
      $('msg').textContent = selected >= 0
        ? '出す台札をタップしてください（←→キーでも選べます）'
        : '台札と数字が1つ違うカードを台札へドラッグ、またはタップ（キーボードは1〜4）';
    }
  }
  function shake(slot) {
    const el = $('my-field').children[slot];
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;            // アニメーションを最初からやり直すため
    el.classList.add('shake');
  }

  // ---------- タップとキー ----------
  function chooseCard(slot) {
    if (!view || view.phase !== 'play' || !view.field[slot]) return;
    const targets = piles(slot);
    if (targets.length === 1) { selected = -1; onPlay(slot, targets[0]); return; }
    selected = targets.length && selected !== slot ? slot : -1;
    render();
    if (!targets.length) shake(slot);
  }
  function choosePile(pile) {
    if (selected < 0) return;
    const slot = selected;
    selected = -1;
    if (piles(slot).includes(pile)) onPlay(slot, pile);
    else { render(); shake(slot); }
  }
  window.addEventListener('keydown', e => {
    if (!view || isBlocked()) return;
    const slot = SLOT_KEYS[e.key.toLowerCase()];
    if (slot !== undefined) chooseCard(slot);
    else if (selected >= 0 && e.key in PILE_KEYS) choosePile(PILE_KEYS[e.key]);
  });

  // ---------- ドラッグ：場札を押したまま動かすとついてきて、台札の上で離すと出す ----------
  function pileAt(x, y) {
    return [0, 1].find(p => {
      const r = $('pile-' + p).getBoundingClientRect();
      return x >= r.left - DROP_MARGIN && x <= r.right + DROP_MARGIN && y >= r.top - DROP_MARGIN && y <= r.bottom + DROP_MARGIN;
    }) ?? -1;
  }
  function markTargets(hover) {
    const targets = piles(drag.slot);
    for (const p of [0, 1]) {
      const el = $('pile-' + p).firstChild;
      if (!el) continue;
      el.classList.toggle('target', targets.includes(p));
      el.classList.toggle('drop-hover', p === hover && targets.includes(p));
    }
  }
  function startDrag(e, slot, el) {
    if (view.phase !== 'play' || !view.field[slot] || e.button > 0) return;
    drag = { slot, el, x0: e.clientX, y0: e.clientY, id: e.pointerId, ghost: null };
  }
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_START) return;
      const r = drag.el.getBoundingClientRect(), ghost = drag.el.cloneNode(true);
      ghost.classList.remove('sel', 'shake');
      ghost.classList.add('drag-ghost');
      ghost.style.width = r.width + 'px';
      ghost.style.height = r.height + 'px';
      document.body.appendChild(ghost);
      Object.assign(drag, { ghost, ox: drag.x0 - r.left, oy: drag.y0 - r.top });
      selected = -1;
      drag.el.classList.add('dragging');
    }
    drag.ghost.style.left = e.clientX - drag.ox + 'px';
    drag.ghost.style.top = e.clientY - drag.oy + 'px';
    markTargets(pileAt(e.clientX, e.clientY));
    e.preventDefault();
  }, { passive: false });
  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    const { slot, el, ghost } = drag;
    drag = null;
    if (!ghost) return;                       // 動かしていなければ、ふつうのタップ
    ignoreClick = true;
    setTimeout(() => { ignoreClick = false; }, 0);
    const pile = cancelled ? -1 : pileAt(e.clientX, e.clientY);
    if (piles(slot).includes(pile)) {
      ghost.remove();
      onPlay(slot, pile);
      render();
      return;
    }
    const home = el.isConnected ? el : $('my-field').children[slot] || el;
    const r = home.getBoundingClientRect();    // 元の場所へすっと戻す
    ghost.classList.add('back-home');
    ghost.style.left = r.left + 'px';
    ghost.style.top = r.top + 'px';
    setTimeout(() => ghost.remove(), 200);
    render();
    if (pile >= 0) shake(slot);
  }
  window.addEventListener('pointerup', e => endDrag(e, false));
  window.addEventListener('pointercancel', e => endDrag(e, true));

  return {
    show(next, name) {
      if (next.phase === 'ready') { selected = -1; lastTops = [null, null]; }
      view = next;
      otherName = name;
      if (!piles(selected).length) selected = -1;       // 先に台札が変わって出せなくなった
      render();
    },
    // 中央の合図。ms が 0 なら、次の合図まで出したまま
    call(text, ms) {
      $('call').textContent = text;
      $('call').classList.add('show');
      clearTimeout(callTimer);
      if (ms) callTimer = setTimeout(() => $('call').classList.remove('show'), ms);
    },
    clear() {
      view = null;
      selected = -1;
      clearTimeout(callTimer);
      $('call').classList.remove('show');
      $('msg').textContent = '';
      for (const id of ['opp-field', 'my-field']) $(id).replaceChildren(...[0, 1, 2, 3].map(() => cardEl(null)));
      for (const p of [0, 1]) { $('pile-' + p).replaceChildren(cardEl(null)); $('pile-count-' + p).textContent = ''; }
      $('opp-deck').textContent = $('my-deck').textContent = DECK_SIZE;
    }
  };
}
