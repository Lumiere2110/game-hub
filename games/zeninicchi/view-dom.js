// 全員一致ゲームの画面（HTML の要素で描く）。渡された内容を見せて、押されたら操作を1つ渡す。
import { ANSWER_LENGTH, TOPIC_LENGTH } from './rules.js';
import { esc } from '../core/html.js';

const GROUP_COLORS = ['#8fe3b0', '#6ee7ff', '#ffb86b', '#ff9fd6', '#c9a7ff', '#ffe066'];     // 同じ答えの人につける色

export function createView({ onAction, onReplay, onExit, overlay }) {
  const $ = id => document.getElementById(id);
  const input = $('answer-input');
  let lastBanner = null;          // 前に出した結果の番号（同じ結果で演出を繰り返さない）
  let resultShown = false;

  function addButton(text, onClick, secondary) {
    const button = document.createElement('button');
    button.className = 'choice' + (secondary ? ' secondary' : '');
    button.textContent = text;
    button.addEventListener('click', onClick);
    $('actions').appendChild(button);
  }
  function drawBanner({ phase, round, result }) {
    const banner = $('banner'), key = round + ':' + phase;
    if (phase === 'reveal' && key !== lastBanner) { banner.className = ''; void banner.offsetWidth; }
    lastBanner = key;
    banner.className = phase === 'reveal' ? (result.all ? 'ok' : 'ng') : '';
    banner.textContent = phase === 'reveal' ? (result.all ? '全員一致！🎉' : `一致は最大${result.groups[0].length}人…`) : '';
  }
  function drawAnswers({ phase, answers, points, result, me }, names) {
    const colorOf = {};
    if (result) result.groups.forEach((group, k) => { if (group.length > 1) group.forEach(seat => { colorOf[seat] = GROUP_COLORS[k % GROUP_COLORS.length]; }); });
    $('answers').innerHTML = names.map((name, i) => {
      const answer = answers[i], color = colorOf[i];
      let text = `<span class="tx">${answer === null ? '-' : esc(answer)}</span>`;
      if (phase === 'answer' && answer === null) text = '<span class="tx wait">考え中…</span>';
      else if (phase === 'answer' && i !== me) text = '<span class="tx done">回答済み ✓</span>';
      return `<div class="ans${color ? ' match' : ''}" style="${color ? `--gc:${color}` : ''}"><span class="nm">${esc(name)}${i === me ? '（あなた）' : ''}</span>${text}<span class="pt">${points[i]}pt${result && result.gained[i] ? ` (+${result.gained[i]})` : ''}</span></div>`;
    }).join('');
  }
  function drawHistory({ history, phase }) {
    $('history').innerHTML = history.slice().reverse().slice(phase === 'reveal' ? 1 : 0).map(h =>
      `<div>${esc(h.topic)} → ${h.all ? `<b>全員一致「${esc(h.top)}」</b>` : `${h.count}人一致「${esc(h.top)}」`}</div>`).join('');
  }

  // ---------- 重ねて出す画面 ----------
  // 1台で遊ぶとき：1人ずつ答えを入れてもらう
  function askAnswer(seat, name, topic) {
    const submit = () => {
      const text = $('local-ans').value.trim();
      if (!text) return;
      overlay.hide();
      onAction({ type: 'answer', seat, text });
    };
    overlay.show(`${name}さんの回答`, `お題：${topic}（ほかの人は見ないでください）`, [
      { label: '決定', primary: true, onClick: submit },
      { label: 'やめる', onClick: overlay.hide }
    ], `<input id="local-ans" class="wide" maxlength="${ANSWER_LENGTH}" autocomplete="off" placeholder="答え">`);
    $('local-ans').focus();
    $('local-ans').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) submit(); });
  }
  function askTopic() {
    overlay.show('次のお題を決める', '「〇〇といえば？」の形がおすすめです', [
      { label: '決定', primary: true, onClick() {
        const custom = $('custom-topic').value.trim();
        if (!custom) return;
        overlay.hide();
        onAction({ type: 'next', custom });
      } },
      { label: 'やめる', onClick: overlay.hide }
    ], `<input id="custom-topic" class="wide" maxlength="${TOPIC_LENGTH}" placeholder="例：遠足のおやつといえば？">`);
    $('custom-topic').focus();
  }
  function showResult({ points, success, total }, names, leader) {
    const order = names.map((_, i) => i).sort((a, b) => points[b] - points[a]);
    const rows = order.map(i => `<tr><td>${esc(names[i])}</td><td>${points[i]}pt</td></tr>`).join('');
    const rate = success / total;
    const comment = rate === 1 ? '完璧なチームワーク！' : rate >= 0.6 ? '息ぴったり！' : rate >= 0.3 ? 'なかなかの一致率' : 'みんな個性的…！';
    resultShown = true;
    overlay.show('結果発表', comment + (leader ? '' : '　ホストが次の試合を始めるのを待っています'), [
      ...(leader ? [{ label: 'もう一度', primary: true, onClick: onReplay }] : []),
      { label: 'モード選択に戻る', onClick: onExit }
    ], `<div>全員一致 <span class="big">${success}</span> / ${total} 回</div><p style="font-size:12px">ポイント（全員一致したお題1つにつき1点）</p><table class="result-table">${rows}</table>`);
  }

  function submit() {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    onAction({ type: 'answer', text });
  }
  $('submit-btn').addEventListener('click', submit);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) submit(); });

  return {
    show({ view, actions, names, online, leader }) {
      const { phase, result } = view, over = phase === 'over';
      const can = type => actions.some(action => action.type === type);
      $('status').innerHTML = over ? '' : `<span>お題 <b>${view.round}</b> / ${view.total}</span><span>全員一致 <b>${view.success}</b> 回</span>`;
      $('topic').textContent = over ? '' : view.topic;
      drawBanner(view);
      drawAnswers(view, names);
      drawHistory(view);

      let message = '';
      $('actions').innerHTML = '';
      if (phase === 'answer') {
        if (!online) {
          message = 'みんなと同じになりそうな答えを、ひとりずつこっそり入力しましょう';
          for (const { seat } of actions) addButton(`${names[seat]}が入力`, () => askAnswer(seat, names[seat], view.topic));
        } else message = can('answer') ? 'みんなと同じ答えになりそうなものを入力しよう（相談は禁止！）' : 'ほかの人の回答を待っています…';
      } else if (phase === 'reveal') {
        message = result.all ? '' : '表記ゆれなどで同じ答えなのに分かれてしまったら「全員一致とみなす」を押してください';
        if (!leader) message += (message ? '　' : '') + 'ホストが次に進めるのを待っています';
        if (can('force')) addButton('全員一致とみなす', () => onAction({ type: 'force' }), true);
        if (can('next')) {
          const last = view.round >= view.total;
          addButton(last ? '結果を見る' : '次のお題へ', () => onAction({ type: 'next' }));
          if (!last) addButton('お題を自分で決める', askTopic, true);
        }
      }
      $('msg').textContent = message;
      $('input-row').style.display = online && can('answer') ? 'flex' : 'none';
      if (over) showResult(view, names, leader);
      else if (resultShown) { resultShown = false; overlay.hide(); }      // 一手戻って、結果の前に戻ったとき
    },
    clear() {
      for (const id of ['status', 'topic', 'banner', 'answers', 'msg', 'actions', 'history']) $(id).innerHTML = '';
      $('input-row').style.display = 'none';
      lastBanner = null;
      resultShown = false;
    }
  };
}
