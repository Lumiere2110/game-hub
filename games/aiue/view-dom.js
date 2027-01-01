// あいうえバトルの画面（HTML の要素で描く）。渡された内容を見せて、押されたら操作を1つ渡す。
import { MAX_CHAIN } from './rules.js';
import { SLOTS, COLUMNS, normalizeWord } from './kana.js';
import { esc } from '../core/html.js';

export function createView({ onAction, onReplay, onExit, overlay }) {
  const $ = id => document.getElementById(id);
  let seen = {};                // もう見せた「開いたマス」（新しく開いたマスだけ動きをつける）
  let layer = null;             // 重ねて出している画面：'write'（言葉） | 'result'（結果） | 'peek'（結果を閉じて盤面を見ている）

  function closeLayer() { overlay.hide(); layer = null; }

  function drawBoards({ boards, alive, outOrder, phase, turn, me }, names) {
    const slotHtml = (slot, key) => {
      const isNew = slot.o && !seen[key];
      if (slot.o) seen[key] = true;
      if (slot.c) return `<div class="slot ${slot.b ? 'blank' : 'open'}${isNew ? ' new' : ''}">${esc(slot.c)}</div>`;
      return `<div class="slot">${slot.mine ? `<span class="mine">${esc(slot.mine)}</span>` : ''}</div>`;
    };
    $('boards').innerHTML = names.map((name, i) => {
      const attacking = phase === 'play' && i === turn;
      const status = !alive[i] ? `脱落（${outOrder.indexOf(i) + 1}番目）` : attacking ? '攻撃中' : '';
      return `<div class="board${attacking ? ' turn' : ''}${alive[i] ? '' : ' out'}"><div class="nm">${attacking ? '⚔️' : ''}${esc(name)}${i === me ? '（あなた）' : ''}<small>${status}</small></div><div class="slots">${boards[i].map((slot, k) => slotHtml(slot, `${i}-${k}`)).join('')}</div></div>`;
    }).join('');
  }
  function drawKeys({ called }, canAttack) {
    $('keys').innerHTML = [...COLUMNS.join('')].map(ch => {
      if (ch === ' ') return '<button class="key empty" disabled></button>';
      const used = ch in called;
      return `<button class="key${used ? (called[ch] ? ' hit' : ' used') : ''}" data-k="${ch}"${used || !canAttack ? ' disabled' : ''}>${ch}</button>`;
    }).join('');
    $('keys').querySelectorAll('[data-k]').forEach(key => key.addEventListener('click', () => onAction({ type: 'attack', ch: key.dataset.k })));
  }
  function messageFor({ turn, chain, me }, names, online) {
    const more = chain > 0 ? `<b>命中！続けて攻撃できます</b>（あと${MAX_CHAIN - chain}回）` : '';
    if (!online) return `<b>${esc(names[turn])}</b>さんの攻撃：五十音から1文字えらんでください ${more}`;
    if (me === turn) return `あなたの攻撃！五十音から1文字えらんでください ${more}`;
    return `${esc(names[turn])}さんが攻撃中… ${chain > 0 ? '（連続攻撃中）' : ''}`;
  }

  // ---------- 言葉を書く ----------
  function showWriting({ view, actions, names, online }) {
    for (const id of ['boards', 'keys', 'actions', 'log']) $(id).innerHTML = '';
    const waiting = names.filter((_, i) => !view.submitted[i]).join('、');
    $('msg').innerHTML = `言葉を書いています…（まだ：${esc(waiting)}）`;
    if (!online) passTo(actions[0].seat, view.theme, names);
    else if (!actions.length) {
      overlay.show('言葉を決めました', `ほかの人が書き終わるのを待っています（まだ：${waiting}）`, [{ label: 'モード選択に戻る', onClick: onExit }]);
      layer = 'write';
    } else if (!(layer === 'write' && $('word-input') && overlay.isOpen())) askWord('言葉を決めよう', view.theme);     // 書いている途中なら、そのままにする
  }
  // 1台で遊ぶとき：端末を次の人に渡してもらう
  function passTo(seat, theme, names) {
    layer = 'write';
    overlay.show('言葉を書く番', `端末を「${names[seat]}」さんに渡してください。ほかの人は画面を見ないでください`, [
      { label: '書く', primary: true, onClick: () => askWord(`${names[seat]}さんの言葉`, theme, seat) }
    ], `<div style="font-size:15px;color:#ffe066">お題：${esc(theme)}</div>`);
  }
  function askWord(heading, theme, seat) {
    layer = 'write';
    overlay.show(heading, `お題「${theme}」に合う言葉を2〜${SLOTS}文字のひらがなで書いてください。濁点・小さい字・「ー」は自動でそろえます`, [
      { label: '決定', primary: true, onClick: submit }
    ], '<input id="word-input" maxlength="14" autocomplete="off" placeholder="例：けしごむ"><div id="word-prev" class="preview">　</div>');
    const input = $('word-input'), preview = $('word-prev');
    const showPreview = (text, isError) => { preview.textContent = text; preview.className = 'preview' + (isError ? ' err' : ''); };
    input.focus();
    input.addEventListener('input', () => {
      if (!input.value.trim()) { showPreview('　'); return; }
      const { word, err } = normalizeWord(input.value);
      showPreview(err || `ゲームでは「${word}」（${word.length}文字）になります`, err);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    function submit() {
      const { err } = normalizeWord(input.value);
      if (err) { showPreview(err, true); input.focus(); return; }
      closeLayer();
      onAction({ type: 'word', seat, text: input.value });
    }
  }

  // ---------- 結果 ----------
  function showResult({ winners, outOrder, boards }, names, leader) {
    const ranking = [...winners, ...outOrder.filter(i => !winners.includes(i)).reverse()];
    const rows = ranking.map((i, k) => `<tr><td>${winners.includes(i) ? '👑' : `${k + 1}位`}</td><td>${esc(names[i])}</td><td>${esc(boards[i].filter(slot => !slot.b).map(slot => slot.c).join(''))}</td></tr>`).join('');
    layer = 'result';
    overlay.show(winners.length === 1 ? `${names[winners[0]]}さんの勝ち！` : '引き分け！', leader ? '' : 'ホストが次のゲームを始めるのを待っています', [
      ...(leader ? [{ label: 'もう一度', primary: true, onClick: onReplay }] : []),
      { label: '盤面を見る', onClick() {
        overlay.hide();
        layer = 'peek';
        const back = document.createElement('button');
        back.className = 'choice';
        back.textContent = '結果に戻る';
        back.addEventListener('click', () => showResult({ winners, outOrder, boards }, names, leader));
        $('actions').replaceChildren(back);
      } },
      { label: 'モード選択に戻る', onClick: onExit }
    ], `<table class="result-table">${rows}</table>`);
  }

  return {
    show(content) {
      const { view, actions, names, online, leader } = content;
      $('theme').textContent = `お題：${view.theme}`;
      if (view.phase === 'write') { showWriting(content); return; }
      if (layer && view.phase === 'play' || layer === 'write') closeLayer();
      drawBoards(view, names);
      drawKeys(view, actions.length > 0);
      $('log').innerHTML = view.log.slice().reverse().map(line => `<div class="${line.cls}">${esc(line.text)}</div>`).join('');
      if (layer !== 'peek') $('actions').innerHTML = '';
      $('msg').innerHTML = view.phase === 'play' ? messageFor(view, names, online) : '';
      if (view.phase === 'over' && layer !== 'peek') showResult(view, names, leader);
    },
    clear() {
      for (const id of ['theme', 'boards', 'msg', 'keys', 'actions', 'log']) $(id).innerHTML = '';
      seen = {};
      layer = null;
    }
  };
}
