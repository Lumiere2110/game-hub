// UNO の画面（HTML の要素で描く）。渡された内容を見せて、押されたら操作を1つ渡す。
import { COLORS, COLOR_NAME, nextSeat, topCard } from './rules.js';
import { esc } from '../core/html.js';

const SYMBOL = { S: '⊘', R: '⇄', D2: '+2', W: '★', W4: '+4' };
const COLOR_CODE = { R: '#e5484d', Y: '#f2c200', G: '#2fb36d', B: '#3e7bfa' };
const countOf = hand => Array.isArray(hand) ? hand.length : hand;

// card を省くと裏向き
function cardEl(card, big) {
  const el = document.createElement('div');
  el.className = `uc ${card ? card.c : 'back'}${big ? ' big' : ''}`;
  const label = card && (SYMBOL[card.v] || card.v);
  el.innerHTML = card ? `<span class="corner">${label}</span><b>${label}</b>` : '<b>UNO</b>';
  return el;
}

export function createView({ onAction }) {
  const $ = id => document.getElementById(id);
  const pileLabel = $('discard').nextElementSibling;

  function drawPlayers(view, names, online) {
    const { me, turn } = view, over = view.phase === 'over', next = nextSeat(view, turn);
    // 手番の流れ（今の人から進む向きに並べる）
    $('order').innerHTML = over ? '' : '順番：' + names.map((_, k) => {
      const seat = nextSeat(view, turn, k);
      return `<span class="o${k === 0 ? ' cur' : ''}${seat === me ? ' me' : ''}">${k === 0 ? '▶ ' : ''}${esc(seat === me ? 'あなた' : names[seat])}</span>`;
    }).join('<span class="arrow">→</span>');
    $('players').innerHTML = view.hands.map((hand, i) => {
      const count = countOf(hand), active = !over && turn === i;
      return `<div class="pchip${i === me ? ' me' : ''}${active ? ' active' : ''}">
        <div class="nm">${active ? '▶ ' : ''}${esc(names[i])}${i === me && online ? '（あなた）' : ''}${!over && i === next && view.n > 2 ? '<span class="next-badge">次</span>' : ''}</div>
        <div class="sub"><span>${view.scores[i]}点</span>${count === 1 ? '<span class="uno-badge">UNO</span>' : ''}<span class="cnt">${count}枚</span></div></div>`;
    }).join('');
    const mine = !over && turn === me;
    $('turn-banner').className = mine ? (view.pending > 0 ? 'danger' : 'mine') : '';
    $('turn-banner').textContent = over ? '' : mine
      ? (view.pending > 0 ? `あなたの番！ +${view.pending} が来ています` : 'あなたの番です！')
      : `${names[turn]}の番${next === me ? '（次はあなた）' : ''}`;
  }

  function drawTable(view, canDraw) {
    $('discard').replaceChildren(cardEl(topCard(view), true));
    const pile = cardEl(null, true);
    pile.classList.add('pile');
    if (canDraw) {
      pile.classList.add('glow');
      pile.addEventListener('click', () => onAction({ type: 'draw' }));
    }
    $('draw-pile').replaceChildren(pile);
    $('draw-count').textContent = `山札 ${view.deck}枚`;
    const waiting = view.pending > 0 && view.phase !== 'over';
    pileLabel.textContent = waiting ? `+${view.pending} たまっています` : '場';
    pileLabel.style.color = waiting ? '#ffb0b0' : '';
    $('dir').textContent = view.dir === 1 ? '↻ 時計回り' : '↺ 反時計回り';
    $('color-ind').innerHTML = `${COLOR_NAME[view.color]} <span style="background:${COLOR_CODE[view.color]}"></span>`;
  }

  function drawHand(hand, playable, myTurn) {
    $('hand').classList.toggle('mine-turn', myTurn);
    $('hand').replaceChildren(...hand.map(card => {
      const el = cardEl(card);
      if (playable.includes(card.id)) {
        el.classList.add('playable');
        el.addEventListener('click', () => onAction({ type: 'play', id: card.id }));
      }
      return el;
    }));
  }

  function addButton(text, action, className) {
    const btn = document.createElement('button');
    btn.className = className;
    btn.textContent = text;
    btn.addEventListener('click', () => onAction(action));
    $('actions').appendChild(btn);
    return btn;
  }
  // 手番の案内と、押せるボタン
  function drawActions(view, names, hand, can, playable) {
    const msg = $('msg');
    $('actions').innerHTML = '';
    if (can('color')) {
      msg.textContent = '次の色を選んでください';
      for (const color of COLORS) addButton('', { type: 'color', color }, 'color-btn ' + color).title = COLOR_NAME[color];
    } else if (can('draw') && view.pending > 0) {
      msg.textContent = playable.length
        ? `ドロー2（+2）を出せば次の人に返せます（合計+${view.pending + 2}）。返さないなら${view.pending}枚引いておやすみ`
        : `返せるドロー2がありません。${view.pending}枚引いておやすみです`;
      addButton(`${view.pending}枚引く`, { type: 'draw' }, 'choice secondary');
    } else if (can('draw') || can('pass')) {
      if (can('pass')) {
        msg.textContent = '引いたカードが出せます。出すかパスを選んでください';
        addButton('パス', { type: 'pass' }, 'choice secondary');
      } else {
        msg.textContent = playable.length ? '光っているカードを出すか、山札から1枚引いてください' : '出せるカードがありません。山札から1枚引いてください';
        addButton('山札から引く', { type: 'draw' }, 'choice secondary');
      }
      if (can('uno')) addButton('UNO!', { type: 'uno' }, 'choice uno');
      else if (hand.length === 2) msg.textContent = 'UNO宣言済み！最後の1枚を残してカードを出しましょう';
    } else if (view.phase === 'color') msg.textContent = `${names[view.turn]}が色を選んでいます…`;
    else if (view.phase === 'play' && view.turn !== view.me && hand.length === 2) {
      msg.textContent = '手札が2枚です。自分の番になったら、出す前に「UNO!」を押しましょう';
    } else msg.textContent = '';
  }

  return {
    show({ view, actions, names, online }) {
      const hand = Array.isArray(view.hands[view.me]) ? view.hands[view.me] : [];
      const can = type => actions.some(a => a.type === type);
      const playable = actions.filter(a => a.type === 'play').map(a => a.id);
      drawPlayers(view, names, online);
      $('log').innerHTML = view.logs.map(line => `<div>${esc(line)}</div>`).join('');
      drawTable(view, can('draw'));
      drawHand(hand, playable, can('draw') || can('pass'));
      drawActions(view, names, hand, can, playable);
    },
    clear() {
      for (const id of ['order', 'players', 'log', 'hand', 'actions', 'color-ind']) $(id).innerHTML = '';
      for (const id of ['draw-count', 'dir', 'turn-banner', 'msg']) $(id).textContent = '';
      $('turn-banner').className = '';
      $('discard').replaceChildren(cardEl({ c: 'W', v: 'W' }, true));
      $('draw-pile').replaceChildren(cardEl(null, true));
    }
  };
}

// 結果の説明
export function describe({ view, names }) {
  const text = `ほかの人の残りカードから ${view.gained}点 を獲得`;
  const rows = view.hands.map((hand, i) =>
    `<tr><td>${esc(names[i])}</td><td>残り${countOf(hand)}枚</td><td>合計 ${view.scores[i]}点</td></tr>`);
  return {
    title: view.winner === view.me ? 'あなたの勝ち！' : `${names[view.winner]}の勝ち`,
    text,
    waiting: text + '。ホストが次のゲームを始めるのを待っています',
    table: `<table class="result-table">${rows.join('')}</table>`
  };
}

// 観戦用の情報（uno-public.js）から、画面に渡す内容を作る
export const fromPublic = shown => ({
  hands: shown.handCounts, scores: shown.scores, deck: shown.deckCount, discard: [shown.discard],
  turn: shown.turn, dir: shown.direction, phase: shown.phase, color: shown.color, pending: shown.pending,
  winner: shown.winner, gained: shown.gained, logs: [], drawn: null
});
