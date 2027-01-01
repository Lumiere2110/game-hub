// 大富豪の画面（HTML の要素で描く）。カードを選ぶ → ボタンを押す → 操作を1つ渡す、までを受け持つ。
import { JOKER, SUIT_MARK, analyze, bindText, canBeat, cardText, foulOf, isReversed, legalPlay, rankLabel, rankOf, suitOf } from './cards.js';
import { TITLES, isActive } from './rules.js';
import { esc } from '../core/html.js';

const countOf = hand => Array.isArray(hand) ? hand.length : hand;

function cardEl(card) {
  const el = document.createElement('div');
  if (card === JOKER) {
    el.className = 'pc joker';
    el.innerHTML = '<span class="rk">JOKER</span><span class="big">🃏</span>';
    return el;
  }
  const suit = suitOf(card), mark = SUIT_MARK[suit];
  el.className = 'pc' + (suit === 'H' || suit === 'D' ? ' red' : '');
  el.innerHTML = `<span class="rk">${rankLabel(rankOf(card))}</span><span class="st1">${mark}</span><span class="big">${mark}</span>`;
  return el;
}

export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  const selected = new Set();    // 選んでいるカード
  let shown = null;              // 最後に渡された内容

  function drawPlayers({ view, names, online }) {
    $('players').innerHTML = view.hands.map((hand, i) => {
      const place = view.order.indexOf(i);
      const title = view.phase === 'roundEnd' ? view.titles[i] : view.prevTitles[i];
      const status = place >= 0 ? `${place + 1}位` : view.fouls.includes(i) ? '反則' : view.passed[i] ? 'パス' : '';
      return `<div class="pchip${i === view.me ? ' me' : ''}${view.phase === 'play' && view.turn === i ? ' active' : ''}${place >= 0 ? ' done' : ''}">
        <div class="nm">${esc(names[i])}${i === view.me && online ? '（あなた）' : ''}</div>
        <div class="sub"><span class="title">${title ? TITLES[title] : ''}</span><span class="st">${status}</span><span class="cnt">${countOf(hand)}枚</span></div></div>`;
    }).join('');
  }
  function drawField({ view, names }) {
    const badges = [...(view.rev ? ['革命中'] : []), ...(view.jback ? ['Jバック中'] : []), ...bindText(view)];
    $('badges').innerHTML = badges.map(text => `<span class="badge">${esc(text)}</span>`).join('');
    if (view.field) $('field').replaceChildren(...view.field.play.cards.map(cardEl));
    else $('field').innerHTML = '<span id="field-empty">場にカードはありません</span>';
    $('field-info').textContent = view.field ? `${names[view.field.by]}が出しました${view.flash ? `　${view.flash}` : ''}` : view.flash || '';
  }
  function drawHand(hand, canSelect) {
    $('hand').classList.toggle('locked', !canSelect);
    $('hand').replaceChildren(...hand.map(card => {
      const el = cardEl(card);
      if (selected.has(card)) el.classList.add('sel');
      el.addEventListener('click', () => {
        if (!canSelect) return;
        if (selected.has(card)) selected.delete(card); else selected.add(card);
        draw();
      });
      return el;
    }));
  }

  // ---------- 案内とボタン ----------
  function addButton(text, action, { secondary, disabled } = {}) {
    const btn = document.createElement('button');
    btn.className = 'choice' + (secondary ? ' secondary' : '');
    btn.textContent = text;
    btn.disabled = !!disabled;
    btn.addEventListener('click', () => { selected.clear(); onAction(action); });
    $('actions').appendChild(btn);
  }
  // 自分の番のとき：選んだカードを出せるかどうかを知らせる
  function drawPlay(view, hand, cards) {
    const play = analyze(cards), ok = play && legalPlay(play, view);
    const field = view.field && view.field.play;
    const binds = [...bindText(view), ...(view.rules.kaidan && field ? ['階段（＋1）'] : [])].join('・');
    let text = field ? '場より強いカードを、同じ枚数・同じ形で出してください' + (binds ? `（${binds}）` : '') : 'あなたが親です。好きなカードを出してください';
    if (cards.length && !play) text = 'その組み合わせは出せません';
    else if (cards.length && !ok) text = canBeat(play, field, isReversed(view)) ? `縛りのため出せません（${binds}）` : '場のカードより強くありません';
    else if (ok && play.n === hand.length && foulOf(play, view)) text = `注意：${foulOf(play, view)}は反則上がり（最下位）になります`;
    $('msg').textContent = text;
    addButton('出す', { type: 'play', cards }, { disabled: !ok });
    addButton('パス', { type: 'pass' }, { secondary: true, disabled: !field });
  }
  function drawSeven(view, names, hand, cards) {
    const count = Math.min(view.pending.steps[0].k, hand.length);
    $('msg').textContent = `7渡し：渡すカードを${count}枚選んで、渡す相手を押してください`;
    names.forEach((name, to) => {
      if (to !== view.me && isActive(view, to)) addButton(`${name}に渡す`, { type: 'seven', cards, to }, { disabled: cards.length !== count });
    });
  }
  function drawTen(view, cards) {
    const max = view.pending.steps[0].k;
    $('msg').textContent = `10捨て：捨てるカードを${max}枚まで選んでください（捨てなくてもOK）`;
    addButton(cards.length ? `${cards.length}枚捨てる` : '捨てない', { type: 'ten', cards }, { disabled: cards.length > max, secondary: !cards.length });
  }
  function drawGive(view, names, cards) {
    const { to, k, got } = view.gives.find(g => g.from === view.me);
    $('msg').textContent = `${names[to]}から${got.map(cardText).join(' ')}を受け取りました。お返しに${k}枚選んで渡してください`;
    addButton(`${k}枚渡す`, { type: 'give', cards }, { disabled: cards.length !== k });
  }
  // 自分が何もできないときの案内
  function waitingText(view, names) {
    if (view.phase === 'exchange') return 'カード交換中…';
    if (view.phase !== 'play') return '';
    if (view.pending && view.pending.p !== view.me) {
      return `${names[view.pending.p]}が${view.pending.steps[0].type === 'seven' ? '7渡し' : '10捨て'}のカードを選んでいます…`;
    }
    if (view.fouls.includes(view.me)) return '反則上がりのため最下位です。ほかの人の勝負を見守りましょう';
    if (view.order.includes(view.me)) return `あなたは${view.order.indexOf(view.me) + 1}位で上がりました。ほかの人の勝負を見守りましょう`;
    return `${names[view.turn]}の番です`;
  }

  function draw() {
    const { view, actions, names } = shown;
    const hand = Array.isArray(view.hands[view.me]) ? view.hands[view.me] : [];
    for (const card of [...selected]) if (!hand.includes(card)) selected.delete(card);
    const cards = [...selected], can = type => actions.some(a => a.type === type);
    drawPlayers(shown);
    drawField(shown);
    drawHand(hand, actions.length > 0);
    $('actions').innerHTML = '';
    if (can('play')) drawPlay(view, hand, cards);
    else if (can('seven')) drawSeven(view, names, hand, cards);
    else if (can('ten')) drawTen(view, cards);
    else if (can('give')) drawGive(view, names, cards);
    else $('msg').textContent = waitingText(view, names);
  }

  return {
    show(content) { shown = content; draw(); },
    clear() {
      selected.clear();
      for (const id of ['players', 'badges', 'field', 'field-info', 'hand', 'actions', 'msg']) $(id).innerHTML = '';
    }
  };
}

// 結果の説明
export function describe({ view, names }) {
  const rows = view.order.map((seat, place) =>
    `<tr><td>${place + 1}位</td><td class="t">${TITLES[view.titles[seat]]}</td><td>${esc(names[seat])}</td><td>計 ${view.points[seat]}点</td></tr>`);
  return {
    title: `第${view.round}ラウンド終了`,
    text: '次のラウンドでは大貧民⇔大富豪で2枚、貧民⇔富豪で1枚カードを交換します',
    waiting: 'ホストが次のラウンドを始めるのを待っています',
    table: `<table class="result-table">${rows.join('')}</table>`
  };
}

// 観戦用の情報（classic-card-public.js）から、画面に渡す内容を作る
export const fromPublic = shown => ({
  hands: shown.handCounts, turn: shown.turn, phase: shown.phase, round: shown.round, points: shown.points,
  prevTitles: shown.prevTitles, titles: shown.titles, passed: shown.passed, order: shown.order, fouls: shown.fouls,
  rev: shown.rev, jback: shown.jback, bind: shown.bind,
  field: shown.field && { by: shown.field.by, play: { cards: shown.field.cards } },
  gives: [], pending: null, flash: null, rules: {}
});
