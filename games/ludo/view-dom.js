// ルドーの画面（2D）。ルールが返した出来事を順に再生し、終わったら結果の状態を描く。
// ルールは先に進んでいるので、ここで時間がかかってもゲームの結果は変わらない。
import { START, FINISH, trackCell, goalCount } from './rules.js';
import { SIZE, TRACK, HOME_COLUMN, BASE_ORIGIN, baseSpot, tokenSpot } from './board.js';

export const COLORS = [
  { name: '赤', hex: '#e5484d', light: '#f7b3b5' },
  { name: '緑', hex: '#2fb36d', light: '#a6e3c2' },
  { name: '黄', hex: '#eab300', light: '#f7e08a' },
  { name: '青', hex: '#3e7bfa', light: '#b0c8fd' }
];
// さいころの目（3×3のどこに点を打つか）
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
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
const percent = v => v / SIZE * 100 + '%';
const pause = ms => new Promise(done => setTimeout(done, ms));
function add(parent, className, style = {}) {
  const el = document.createElement('div');
  el.className = className;
  Object.assign(el.style, style);
  parent.appendChild(el);
  return el;
}
const area = (r, c, h, w) => ({ top: percent(r), left: percent(c), height: percent(h), width: percent(w) });

// isBlocked … メニューなどが重なっていて、キー操作を受け付けないとき true を返す関数
export function createView({ onAction, isBlocked }) {
  const diceEl = $('dice'), rollButton = $('roll-btn');
  let shown = null;            // 今画面に出している状態
  let info = { labels: null, actions: [], playing: false };
  let waiting = [];            // まだ見せていない内容
  let run = 0;                 // 再生の番号。取り消したら増やす
  let busy = false;            // 再生中は操作できない
  let bannerTimer = null;

  // ---------- 動かない部分を作る ----------
  const cards = COLORS.map(color => {
    const card = add($('hud'), 'player-card');
    card.style.setProperty('--pc', color.hex);
    card.innerHTML = `<div class="swatch" style="background:${color.hex}"></div>
      <div class="player-info"><span class="player-name"></span><span class="player-score"></span></div>`;
    return card;
  });
  const board = $('board');
  const starts = SEATS.map(seat => trackCell(seat, 0)), stars = SEATS.map(seat => trackCell(seat, 8));
  TRACK.forEach(([r, c], cell) => {
    const square = add(board, 'sq', area(r, c, 1, 1)), seat = starts.indexOf(cell);
    if (seat >= 0) {              // スタートのマスには進む向きの矢印
      square.style.background = COLORS[seat].hex;
      square.style.color = 'rgba(255,255,255,0.9)';
      square.innerHTML = `<span style="display:inline-block;transform:rotate(${seat * 90}deg)">➜</span>`;
    } else if (stars.includes(cell)) square.textContent = '★';
  });
  HOME_COLUMN.forEach((cells, seat) => cells.forEach(([r, c]) => add(board, 'sq', { ...area(r, c, 1, 1), background: COLORS[seat].hex })));
  const bases = BASE_ORIGIN.map(([r, c], seat) => {
    const base = add(board, 'base', { ...area(r, c, 6, 6), background: COLORS[seat].hex });
    add(board, 'base-inner', area(r + 1, c + 1, 4, 4));
    for (const token of TOKENS) {
      const [sr, sc] = baseSpot(seat, token);
      add(board, 'spot', { ...area(sr, sc, 1.3, 1.3), background: COLORS[seat].hex });
    }
    return base;
  });
  const [red, green, yellow, blue] = COLORS.map(color => color.hex);
  add(board, '', {
    ...area(6, 6, 3, 3),
    background: `conic-gradient(from -45deg, ${green} 0 90deg, ${yellow} 90deg 180deg, ${blue} 180deg 270deg, ${red} 270deg 360deg)`
  }).id = 'center';
  const tokenEls = COLORS.map((color, seat) => TOKENS.map(token => {
    const el = add(board, 'token', { background: `radial-gradient(circle at 35% 30%, ${color.light}, ${color.hex} 60%)` });
    el.addEventListener('click', () => act('move', token, seat));
    return el;
  }));
  const pips = Array.from({ length: 9 }, () => add(diceEl, 'pip'));

  // ---------- 描く ----------
  const showDice = value => pips.forEach((pip, i) => pip.classList.toggle('on', PIPS[value].includes(i)));

  // 同じ場所に重なったコマは、小さくして少しずらす
  function drawTokens() {
    const places = new Map();
    for (const seat of SEATS) for (const token of TOKENS) {
      const el = tokenEls[seat][token], on = shown.active.includes(seat);
      el.style.display = on ? '' : 'none';
      if (!on) continue;
      const spot = tokenSpot(seat, token, shown.tokens[seat][token]), key = String(spot);
      if (!places.has(key)) places.set(key, { spot, list: [] });
      places.get(key).list.push(el);
    }
    for (const { spot: [r, c], list } of places.values()) list.forEach((el, i) => {
      const n = list.length;
      let dr = 0, dc = 0, scale = 1;
      if (n === 2) { dc = i ? 0.2 : -0.2; scale = 0.78; }
      else if (n > 2) {
        const angle = -Math.PI / 2 + i * 2 * Math.PI / n;
        dr = Math.sin(angle) * 0.24; dc = Math.cos(angle) * 0.24; scale = 0.62;
      }
      el.style.top = percent(r + dr);
      el.style.left = percent(c + dc);
      el.style.setProperty('--s', scale);
    });
  }
  const canDo = (type, token) => !busy && info.playing && info.actions.some(a => a.type === type && a.token === token);
  function drawState() {
    const { labels, playing } = info, turn = playing && shown.phase !== 'over' ? shown.turn : -1;
    for (const seat of SEATS) {
      const on = shown.active.includes(seat), card = cards[seat];
      card.classList.toggle('off', !on);
      card.classList.toggle('active', turn === seat);
      card.querySelector('.player-name').textContent = on ? labels[seat] : COLORS[seat].name + '（なし）';
      card.querySelector('.player-score').textContent = on ? `ゴール ${goalCount(shown, seat)}/4` : '-';
      bases[seat].classList.toggle('active', turn === seat);
      tokenEls[seat].forEach((el, token) => el.classList.toggle('movable', seat === shown.turn && canDo('move', token)));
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
      diceEl.classList.add('rolling');
      const spin = setInterval(() => { if (mine === run) showDice(1 + Math.floor(Math.random() * 6)); }, 70);
      await pause(SPIN_MS);
      clearInterval(spin);
      if (mine !== run) return;
      diceEl.classList.remove('rolling');
      showDice(value);
      if (next === 'choose') log(`${name}：${value}　動かすコマを選んでください`);
      if (next === 'none') log(`${name}：${value}　動かせるコマがありません`);
      if (next === 'third-six') { log(`${name}：6が3回続いたので手番終了`); showBanner('6が3回連続！手番終了'); }
      await pause(READ_MS[next]);
    },
    async move({ seat, token, steps }) {
      const el = tokenEls[seat][token], mine = run;
      el.classList.add('moving');
      for (let i = 0; i < steps.length; i++) {
        setToken(seat, token, steps[i]);
        drawTokens();
        drawState();
        await pause(i < steps.length - 1 ? STEP_MS : LAND_MS);
        if (mine !== run) break;
      }
      el.classList.remove('moving');
    },
    capture({ seat, victims }) {
      const victim = COLORS[victims[0][0]].name;
      for (const [other, token] of victims) setToken(other, token, START);
      showBanner(`${COLORS[seat].name}が${victim}のコマを取った！`);
      log(`${info.labels[seat]}が${victim}のコマを振り出しに戻しました`);
      drawTokens();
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
    drawState();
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
    diceEl.classList.remove('rolling');
    drawTokens();
    showDice(shown.dice || 6);
    drawState();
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
