// 七並べの画面（HTML の要素で描く）。渡された内容を見せて、押されたら操作を1つ渡す。
import { SUITS, SUIT_MARK, rankLabel, rankOf, suitOf } from './rules.js';
import { esc } from '../core/html.js';

const RANKS = Array.from({ length: 13 }, (_, i) => i + 1);
const redClass = suit => suit === 'H' || suit === 'D' ? ' red' : '';
const countOf = hand => Array.isArray(hand) ? hand.length : hand;

function cardEl(card) {
  const suit = suitOf(card), mark = SUIT_MARK[suit];
  const el = document.createElement('div');
  el.className = 'pc' + redClass(suit);
  el.innerHTML = `<span class="rk">${rankLabel(rankOf(card))}</span><span class="st1">${mark}</span><span class="big">${mark}</span>`;
  return el;
}

export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  let lastShown = null;          // 前に見せたときの「最後に出たカード」（新しく出たカードだけを目立たせる）

  function drawPlayers(view, names, online) {
    $('players').innerHTML = view.hands.map((hand, i) => {
      const place = view.finished.indexOf(i), out = view.out.includes(i);
      const active = view.phase === 'play' && view.turn === i;
      return `<div class="pchip${i === view.me ? ' me' : ''}${active ? ' active' : ''}${place >= 0 || out ? ' done' : ''}">
        <div class="nm">${esc(names[i])}${i === view.me && online ? '（あなた）' : ''}</div>
        <div class="sub"><span class="pass">パス${view.passes[i]}</span><span class="st">${place >= 0 ? `${place + 1}位` : out ? '脱落' : ''}</span><span class="cnt">${countOf(hand)}枚</span></div></div>`;
    }).join('');
  }
  function drawTable({ placed, burst, last }, playable) {
    const fresh = last !== lastShown ? last : null;
    lastShown = last;
    $('table').innerHTML = SUITS.flatMap(suit => RANKS.map(rank => {
      const card = suit + rank;
      if (!placed.includes(card)) return `<div class="slot${playable.includes(card) ? ' next' : ''}"><span>${rankLabel(rank)}</span></div>`;
      return `<div class="slot on${redClass(suit)}${burst.includes(card) ? ' burst' : ''}${card === fresh ? ' fresh' : ''}"><span>${rankLabel(rank)}</span><span>${SUIT_MARK[suit]}</span></div>`;
    })).join('');
  }

  return {
    show({ view, actions, names, online }) {
      const hand = Array.isArray(view.hands[view.me]) ? view.hands[view.me] : [];
      const playable = actions.filter(a => a.type === 'play').map(a => a.card);
      const myTurn = actions.length > 0;
      drawPlayers(view, names, online);
      drawTable(view, playable);

      $('hand').classList.toggle('dim', myTurn);
      $('hand').replaceChildren(...hand.map(card => {
        const el = cardEl(card);
        if (playable.includes(card)) {
          el.classList.add('playable');
          el.addEventListener('click', () => onAction({ type: 'play', card }));
        }
        return el;
      }));

      $('actions').innerHTML = '';
      if (!myTurn) {
        $('msg').textContent = view.phase === 'play' ? `${view.log ? view.log + '　／　' : ''}${names[view.turn]}の番です` : view.log || '';
        return;
      }
      $('msg').textContent = playable.length ? '光っているカードを出せます。出さずにパスもできます' : '出せるカードがありません。パスしてください';
      const left = view.passes[view.me];
      const pass = document.createElement('button');
      pass.className = 'choice secondary';
      pass.textContent = left > 0 ? `パス（残り${left}回）` : 'パス（脱落になります）';
      pass.addEventListener('click', () => {
        if (left <= 0 && !confirm('パスの残りがありません。パスすると脱落します。よろしいですか？')) return;
        onAction({ type: 'pass' });
      });
      $('actions').appendChild(pass);
    },
    clear() {
      for (const id of ['players', 'hand', 'actions', 'msg']) $(id).innerHTML = '';
      lastShown = null;
      drawTable({ placed: SUITS.map(suit => suit + 7), burst: [], last: null }, []);
    }
  };
}

// 結果の説明
export function describe({ view, names }) {
  const order = [...view.finished, ...view.out.slice().reverse()];
  const rows = order.map((seat, k) =>
    `<tr><td>${k + 1}位</td><td>${esc(names[seat])}</td><td class="t">${view.out.includes(seat) ? '脱落' : ''}</td></tr>`);
  return {
    title: order[0] === view.me ? 'あなたの勝ち！' : `${names[order[0]]}の勝ち`,
    text: '',
    waiting: 'ホストが再戦を選ぶと始まります',
    table: `<table class="result-table">${rows.join('')}</table>`
  };
}

// 観戦用の情報（classic-card-public.js）から、画面に渡す内容を作る
export const fromPublic = shown => ({
  hands: shown.handCounts, turn: shown.turn, phase: shown.phase, placed: shown.placed, passes: shown.passes,
  finished: shown.finished, out: shown.out, last: shown.last, burst: [], log: ''
});
