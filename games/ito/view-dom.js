// ito の画面（HTML の要素で描く）。渡された内容を見せて、押されたら操作を1つ渡す。
import { START_LIVES, cardsPerPlayer } from './rules.js';
import { esc } from '../core/html.js';

const numberCard = n => `<div class="num-card"><small>あなたの数字</small>${n}</div>`;

export function createView({ onAction, onReplay, overlay, peek }) {
  const $ = id => document.getElementById(id);
  const select = $('expr-card'), input = $('expr-input');

  function makeButton(text, className, onClick) {
    const button = document.createElement('button');
    button.className = className;
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
  }
  function drawTable({ level, goal, lives, theme, line }, names) {
    $('status').innerHTML = `<span>レベル <b>${level}</b> / ${goal}</span><span>ライフ <span id="lives">${'♥'.repeat(lives)}<span style="opacity:.25">${'♥'.repeat(START_LIVES - lives)}</span></span></span><span>1人 <b>${cardsPerPlayer(level, names.length)}</b> 枚</span>`;
    $('theme').innerHTML = `<div class="t">${esc(theme[0])}</div><div class="scale"><span>1：${esc(theme[1])}</span><span>100：${esc(theme[2])}</span></div>`;
    $('line').innerHTML = line.map(c => `<div class="played ${c.kind === 'ok' ? '' : c.kind}"><div class="c">${c.n}</div><span class="who">${esc(names[c.seat])}</span></div>`).join('')
      || '<span class="line-empty">小さい数字だと思う人から順にカードを出そう</span>';
  }
  function drawPlayers({ hands, exprs, me }, actions, names, online) {
    $('players').replaceChildren(...names.map((name, i) => {
      const row = document.createElement('div');
      row.className = 'pl' + (i === me ? ' me' : '');
      const words = exprs[i].map(e => e ? `<span class="expr">${esc(e)}</span>` : '<span class="expr none">（未表現）</span>').join('');
      row.innerHTML = `<span class="nm">${esc(name)}${i === me ? '（あなた）' : ''}</span><span class="left">残り${i === me ? hands[i].length : hands[i]}枚</span><span class="exprs">${words}</span>`;
      const play = actions.find(a => a.type === 'play' && (online ? i === me : a.seat === i));
      if (play) row.appendChild(makeButton(online ? '出す' : 'カードを出す', 'choice small', () => onAction(play)));
      if (play && !online) row.appendChild(makeButton('数字を見る', 'choice small secondary', () => showNumbers(i, name)));
      return row;
    }));
  }
  // オンラインだけ：自分の数字と、言葉で表す入力欄（1台で遊ぶときは口で伝える）
  function drawMine({ hands, me }, canExpress, online) {
    const mine = online ? hands[me] : [];
    $('my-cards').innerHTML = mine.map(numberCard).join('');
    $('expr-row').style.display = canExpress ? 'flex' : 'none';
    if (!canExpress) return;
    const chosen = select.value;
    select.innerHTML = mine.map((n, k) => `<option value="${k}">${n}</option>`).join('');
    select.style.display = mine.length > 1 ? '' : 'none';
    if (chosen && +chosen < mine.length) select.value = chosen;
  }
  function messageFor({ phase, level, lives }, names, online) {
    if (phase === 'clear') return `レベル${level}クリア！ 次は1人${cardsPerPlayer(level + 1, names.length)}枚です`;
    if (phase === 'win') return `🎉 全レベルクリア！ ライフ${lives}つを残して目標達成！`;
    if (phase === 'fail') return `ライフがなくなりました…（レベル${level}で終了）`;
    return online
      ? 'テーマに沿って自分の数字を表現しよう（数字は言わない）。みんなの表現を見て、小さいと思う人から「出す」'
      : '自分の数字の大きさを、テーマに沿った言葉で口に出して表現しよう。数字そのものを言うのは禁止！小さいと思う人から「カードを出す」';
  }

  // ---------- 1台で遊ぶとき：その人だけに数字を見せる ----------
  const numbersHtml = seat => `<div class="row">${peek(seat).hands[seat].map(numberCard).join('')}</div>`;
  function showNumbers(seat, name) {
    overlay.show(`${name}さんの数字`, 'ほかの人は見ないでください', [{ label: '閉じる', primary: true, onClick: overlay.hide }], numbersHtml(seat));
  }
  // 配られたら、端末を順に回して数字を確かめる
  function passAround(seat, { level, theme }, names) {
    if (seat >= names.length) { overlay.hide(); return; }
    const view = { level, theme };
    overlay.show(`レベル${level}：数字の確認`, `端末を「${names[seat]}」さんに渡してください`, [
      { label: '数字を見る', primary: true, onClick() {
        overlay.show(`${names[seat]}さんの数字`, `テーマ「${theme[0]}」（1：${theme[1]} 〜 100：${theme[2]}）`, [
          { label: '覚えた（次の人へ）', primary: true, onClick: () => passAround(seat + 1, view, names) }
        ], numbersHtml(seat));
      } }
    ]);
  }

  function express() {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    onAction({ type: 'expr', idx: +select.value || 0, text });
  }
  $('expr-btn').addEventListener('click', express);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) express(); });

  return {
    show({ view, events, actions, names, online, leader, started }) {
      const can = type => actions.some(action => action.type === type);
      const over = view.phase === 'win' || view.phase === 'fail';
      drawTable(view, names);
      drawPlayers(view, actions, names, online);
      drawMine(view, online && can('expr'), online);
      $('msg').textContent = messageFor(view, names, online) + (leader || view.phase === 'play' ? '' : '　ホストが次に進めるのを待っています');

      $('actions').innerHTML = '';
      const addButton = (text, onClick, secondary) => $('actions').appendChild(makeButton(text, 'choice' + (secondary ? ' secondary' : ''), onClick));
      if (can('reroll')) addButton('テーマを変える', () => onAction({ type: 'reroll' }), true);
      if (can('next')) addButton('次のレベルへ', () => onAction({ type: 'next' }));
      if (over && leader) addButton('もう一度', onReplay);
      if (!online && (started || events.some(e => e.type === 'next'))) passAround(0, view, names);
    },
    clear() {
      for (const id of ['status', 'theme', 'my-cards', 'line', 'msg', 'players', 'actions']) $(id).innerHTML = '';
      $('expr-row').style.display = 'none';
    }
  };
}
