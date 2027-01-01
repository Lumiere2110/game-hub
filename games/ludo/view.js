// ルドーの画面。ルールが返した出来事を順に再生し、終わったら結果の状態を描く。
// ルールは先に進んでいるので、ここで時間がかかってもゲームの結果は変わらない。
// 盤だけは別の部品で、2D（view-dom.js）と 3D（view-3d.js）を差し替えて使う。
import { START, goalCount } from './rules.js';
import { COLORS, PIPS } from './board.js';
import { createBoard2d } from './view-dom.js';

const SEATS = [0, 1, 2, 3], TOKENS = [0, 1, 2, 3];

// 演出の時間（ミリ秒）
const SPIN_MS = 550;
const READ_MS = { choose: 0, none: 1500, 'third-six': 1600 };     // さいころの結果を読む時間
const STEP_MS = 230, LAND_MS = 170, AFTER_MOVE_MS = 250, WIN_MS = 1100;

// 出来事を全部見せるのにかかる時間。CPU はこの分だけ待ってから動く
export function animationTime(events, state) {
  const [first] = events;
  if (!first) return 0;
  if (first.type === 'roll') return SPIN_MS + READ_MS[first.next];
  return (first.steps.length - 1) * STEP_MS + LAND_MS + (state.phase === 'over' ? WIN_MS : AFTER_MOVE_MS);
}

const $ = id => document.getElementById(id);
const pause = ms => new Promise(done => setTimeout(done, ms));
function add(parent, className) {
  const el = document.createElement('div');
  el.className = className;
  parent.appendChild(el);
  return el;
}

// isBlocked … メニューなどが重なっていて、キー操作を受け付けないとき true を返す関数
export function createView({ onAction, isBlocked }) {
  const diceEl = $('dice'), rollButton = $('roll-btn');
  let shown = null;            // 今画面に出している状態
  let info = { labels: null, actions: [], playing: false };
  let waiting = [];            // まだ見せていない内容
  let run = 0;                 // 再生の番号。取り消したら増やす
  let busy = false;            // 再生中は操作できない
  let moving = null;           // 今進んでいるコマ { seat, token }
  let dice = 6;                // 今見せているさいころの目
  let rolling = false;
  let bannerTimer = null;

  // ---------- 動かない部分を作る ----------
  const cards = COLORS.map(color => {
    const card = add($('hud'), 'player-card');
    card.style.setProperty('--pc', color.hex);
    card.innerHTML = `<div class="swatch" style="background:${color.hex}"></div>
      <div class="player-info"><span class="player-name"></span><span class="player-score"></span></div>`;
    return card;
  });
  const pips = Array.from({ length: 9 }, () => add(diceEl, 'pip'));

  // ---------- 描く ----------
  const showDice = value => pips.forEach((pip, i) => pip.classList.toggle('on', PIPS[value].includes(i)));
  const canDo = (type, token) => !busy && info.playing && info.actions.some(a => a.type === type && a.token === token);
  const turnSeat = () => info.playing && shown.phase !== 'over' ? shown.turn : -1;

  // 盤を今の内容に合わせる。instant … 動きをつけない（表示を切り替えたとき）
  function drawBoard(instant = false) {
    if (!shown) return;
    board.draw({
      state: shown, turn: turnSeat(), moving, dice, rolling, instant,
      movable: TOKENS.filter(token => canDo('move', token)), canRoll: canDo('roll')
    });
  }
  // 名前・点数・さいころ・手番
  function drawHud() {
    const { labels, playing } = info, turn = turnSeat();
    for (const seat of SEATS) {
      const on = shown.active.includes(seat), card = cards[seat];
      card.classList.toggle('off', !on);
      card.classList.toggle('active', turn === seat);
      card.querySelector('.player-name').textContent = on ? labels[seat] : COLORS[seat].name + '（なし）';
      card.querySelector('.player-score').textContent = on ? `ゴール ${goalCount(shown, seat)}/4` : '-';
    }
    rollButton.disabled = !canDo('roll');
    diceEl.classList.toggle('clickable', canDo('roll'));
    diceEl.classList.toggle('idle', shown.phase === 'roll' && !busy);
    $('turn-swatch').style.background = playing ? COLORS[shown.turn].hex : 'transparent';
    if (playing) diceEl.style.borderColor = COLORS[shown.turn].hex;
    $('turn-text').textContent = playing ? labels[shown.turn] + 'の番' : '-';
  }
  function log(text) { $('log').textContent = text; }
  function showBanner(text, ms = 1200) {
    $('banner').textContent = text;
    $('banner').classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => $('banner').classList.remove('show'), ms);
  }

  // ---------- 出来事の再生 ----------
  const setToken = (seat, token, at) => {
    const tokens = shown.tokens.map(list => [...list]);
    tokens[seat][token] = at;
    shown = { ...shown, tokens };
  };
  const PLAY = {
    async roll({ seat, value, next }) {
      const name = info.labels[seat], mine = run;
      rolling = true;
      diceEl.classList.add('rolling');
      board.roll(value, SPIN_MS);
      const spin = setInterval(() => { if (mine === run) showDice(1 + Math.floor(Math.random() * 6)); }, 70);
      await pause(SPIN_MS);
      clearInterval(spin);
      if (mine !== run) return;
      rolling = false;
      dice = value;
      diceEl.classList.remove('rolling');
      showDice(value);
      drawBoard();
      if (next === 'choose') log(`${name}：${value}　動かすコマを選んでください`);
      if (next === 'none') log(`${name}：${value}　動かせるコマがありません`);
      if (next === 'third-six') { log(`${name}：6が3回続いたので手番終了`); showBanner('6が3回連続！手番終了'); }
      await pause(READ_MS[next]);
    },
    async move({ seat, token, steps }) {
      const mine = run;
      moving = { seat, token };
      for (let i = 0; i < steps.length; i++) {
        setToken(seat, token, steps[i]);
        drawBoard();
        drawHud();
        await pause(i < steps.length - 1 ? STEP_MS : LAND_MS);
        if (mine !== run) return;
      }
      moving = null;
      drawBoard();
    },
    capture({ seat, victims }) {
      const victim = COLORS[victims[0][0]].name;
      for (const [other, token] of victims) setToken(other, token, START);
      showBanner(`${COLORS[seat].name}が${victim}のコマを取った！`);
      log(`${info.labels[seat]}が${victim}のコマを振り出しに戻しました`);
      drawBoard();
    },
    goal({ seat }) {
      showBanner(`${COLORS[seat].name}のコマがゴール！`);
      log(`${info.labels[seat]}のコマがゴールしました`);
    },
    again({ seat, six }) {
      log(six ? `${info.labels[seat]}：6が出たのでもう一度振れます` : $('log').textContent + '　もう一度振れます');
    }
  };
  async function playNext() {
    const job = waiting.shift();
    if (!job) return;
    const mine = ++run;
    info = { ...job, playing: true };        // 勝負がついた手も、再生が終わるまでは対戦中として見せる
    busy = true;
    drawBoard();
    drawHud();
    for (const event of job.events) {
      await PLAY[event.type](event);
      if (mine !== run) return;              // 途中で取り消された
    }
    if (job.events[0].type === 'move') await pause(job.view.phase === 'over' ? WIN_MS : AFTER_MOVE_MS);
    if (mine === run) { finish(job); playNext(); }
  }
  function finish(job) {
    busy = false;
    shown = job.view;
    info = job;
    moving = null;
    rolling = false;
    dice = shown.dice || 6;
    diceEl.classList.remove('rolling');
    showDice(dice);
    drawBoard();
    drawHud();
    if (job.onShown) job.onShown();
  }

  // ---------- 操作 ----------
  function act(type, token, seat = shown.turn) {
    if (seat !== shown.turn || !canDo(type, token)) return;
    onAction(type === 'roll' ? { type } : { type, token });
  }
  rollButton.addEventListener('click', () => act('roll'));
  diceEl.addEventListener('click', () => act('roll'));
  window.addEventListener('keydown', e => {
    if (!info.playing || isBlocked() || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    act('roll');
  });

  // ---------- 2D と 3D の切り替え ----------
  const VIEW_KEY = 'ludo-view';          // 選んだ表示を覚えておく名前
  const viewButton = $('view-btn');
  const onToken = (seat, token) => act('move', token, seat);
  const board2d = createBoard2d({ container: $('board'), onToken });
  let board3d = null;                    // 3D の盤は、最初に選ばれたときに作る
  let board = board2d;                   // 今使っている盤

  function useBoard(next) {
    board.setVisible(false);
    board = next;
    board.setVisible(true);
    drawBoard(true);
    viewButton.textContent = board === board2d ? '3Dで表示' : '2Dで表示';
  }
  function saveChoice(name) { try { localStorage.setItem(VIEW_KEY, name); } catch (e) {} }
  function loadChoice() { try { return localStorage.getItem(VIEW_KEY); } catch (e) { return null; } }

  async function switchTo3d() {
    viewButton.disabled = true;
    viewButton.textContent = '読み込み中…';
    try {
      if (!board3d) {
        const { createBoard3d } = await import('./view-3d.js');
        board3d = createBoard3d({ container: $('board-3d'), onToken, onDice: () => act('roll'), onLost: fallBackTo2d });
      }
      useBoard(board3d);
      saveChoice('3d');
    } catch (e) {
      console.error(e);
      fallBackTo2d();
    }
    viewButton.disabled = false;
  }
  // 3D を使えないときは、2D のまま遊べるようにする
  function fallBackTo2d() {
    useBoard(board2d);
    $('board-3d').textContent = '';
    board3d = null;
    HubKit.toast('3Dを表示できないため、2Dで表示します', 4000);
  }
  viewButton.addEventListener('click', () => {
    if (board === board2d) switchTo3d();
    else { useBoard(board2d); saveChoice('2d'); }
  });
  if (loadChoice() === '3d') switchTo3d();

  const view = {
    // job … { view, events, actions, labels（席の順の名前）, playing, onShown（見せ終わったら呼ぶ） }
    // 出来事があれば順番に再生する。なければ再生中のものも取り消して、すぐにその状態を描く
    show(job) {
      if (job.events.length) {
        waiting.push(job);
        if (!busy) playNext();
        return;
      }
      waiting = [];
      run++;
      finish(job);
    },
    clear() {
      log('');
      view.show({
        view: { active: SEATS, tokens: SEATS.map(() => TOKENS.map(() => START)), turn: 0, phase: 'roll', dice: null },
        events: [], actions: [], labels: COLORS.map(color => color.name), playing: false
      });
    },
    log, showBanner
  };
  return view;
}
