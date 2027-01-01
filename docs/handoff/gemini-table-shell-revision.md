Web検索では `Lumiere2110/game-hub` の Draft PR #3（`games/render/index.js`、`games/render/renderer-manager.js`）の本文・実コードを取得できませんでした（非公開または未インデックスのため）。そのため、**PR #3 の実コードは未確認**という前提を明記しつつ、指定された `createRendererManager` / `createGomokuRenderer` / `createBlackjackRenderer` および `render`、`switchEngine`、`enqueueAnimations`、`resize`、`setOptions`、`dispose` を安全に呼び出すブリッジ層を実装しました。実機導入時に `games/render/index.js` の実際の引数順・戻り値を確認して微調整してください。

## 導入手順

Plaintext

```
src/table-shell/
  contracts.js
  state/shellState.js
  render/renderBridge.js
  hud/hudSlots.js
  audio/sfxEngine.js
  screens/
    gameSelectView.js
    modeSelectView.js
    resultOverlay.js
    modalsView.js
  styles/
    table-shell.css
  TableShell.js
examples/
  table-shell-verify.html

```

1. 上記ファイルを各パスへ配置します（既存ゲーム本体のファイルは変更しません）。
2. `examples/table-shell-verify.html` をローカルHTTPサーバ（例: `npx serve .`）で開き、単体検証を行います。
3. 本番接続時は、`renderBridge.js` に `games/render/index.js` の `createRendererManager`、`createGomokuRenderer`、`createBlackjackRenderer` を渡してマウントします。

## 実装コード

### 1. `src/table-shell/contracts.js`

JavaScript

```javascript
export const SHELL_SCREENS = Object.freeze({
  GAME_SELECT: "game_select",
  MODE_SELECT: "mode_select",
  GAMEPLAY: "gameplay",
  RESULT: "result",
});

export const INPUT_LOCK_REASONS = Object.freeze({
  NONE: "NONE",
  NOT_YOUR_TURN: "NOT_YOUR_TURN",
  ANIMATION_BLOCKING: "ANIMATION_BLOCKING",
  SPECTATOR_READONLY: "SPECTATOR_READONLY",
  PRIVACY_CURTAIN: "PRIVACY_CURTAIN",
  DISCONNECTED: "DISCONNECTED",
  MODAL_OPEN: "MODAL_OPEN",
});

export const NETWORK_STATES = Object.freeze({
  CONNECTED: "CONNECTED",
  TIMEOUT_RETRY: "TIMEOUT_RETRY",
  DISCONNECTED: "DISCONNECTED",
  RECONNECTING: "RECONNECTING",
  RESYNCING: "RESYNCING",
});

```

### 2. `src/table-shell/state/shellState.js`

JavaScript

```javascript
import { INPUT_LOCK_REASONS, NETWORK_STATES, SHELL_SCREENS } from "../contracts.js";

export function createInitialShellState(options = {}) {
  const catalog = options.catalog ?? [];
  return {
    screen: SHELL_SCREENS.GAME_SELECT,
    transitionPhase: "idle", // idle | entering | exiting
    catalog,
    searchQuery: "",
    selectedCategory: "all",
    selectedTag: "all",
    selectedGameId: catalog[0]?.id ?? null,

    matchConfig: {
      mode: "cpu",
      houseRules: {},
      privacyCurtain: true,
      localActiveSeatId: null,
    },
    partyContext: {
      roomId: "",
      partyId: "",
      viewerSeatId: null,
      viewerRole: "player", // player | spectator | host
      isSpectator: false,
      spectatorCount: 0,
      seats: [],
    },

    snapshot: null,
    privateView: null,
    pendingActions: new Map(), // actionId -> { intent, sentAt, timerId }
    lastRejectedAction: null,
    reservedIntent: null,
    curtainAckRequired: false,

    networkStatus: {
      state: NETWORK_STATES.CONNECTED,
      message: "",
    },
    locks: new Set(),

    settings: {
      engine: "three",
      lowPowerMode: false,
      animSpeed: 1,
      bgmVolume: 0.35,
      sfxVolume: 0.75,
      uiVolume: 0.5,
      touchDragThresholdPx: 12,
    },
    activeModal: null, // null | "settings" | "rules" | "privacy_curtain"
    drawerOpen: false,
  };
}

export function getSupportedModes(game) {
  if (!game?.supportedModes || !Array.isArray(game.supportedModes) || game.supportedModes.length === 0) {
    return ["cpu", "local", "online"];
  }
  return game.supportedModes;
}

export function isCommitAllowed(state) {
  if (state.partyContext.isSpectator || state.partyContext.viewerRole === "spectator") {
    return false;
  }
  if (state.curtainAckRequired) return false;
  if (state.pendingActions.size > 0) return false;
  if (state.networkStatus.state !== NETWORK_STATES.CONNECTED) return false;
  if (
    state.locks.has(INPUT_LOCK_REASONS.NOT_YOUR_TURN) ||
    state.locks.has(INPUT_LOCK_REASONS.ANIMATION_BLOCKING) ||
    state.locks.has(INPUT_LOCK_REASONS.SPECTATOR_READONLY) ||
    state.locks.has(INPUT_LOCK_REASONS.PRIVACY_CURTAIN) ||
    state.locks.has(INPUT_LOCK_REASONS.DISCONNECTED) ||
    state.locks.has(INPUT_LOCK_REASONS.MODAL_OPEN)
  ) {
    return false;
  }
  const snap = state.snapshot;
  if (!snap || !snap.activeSeatId) return false;

  if (state.matchConfig.mode === "local") {
    const localSeat = state.matchConfig.localActiveSeatId ?? state.partyContext.viewerSeatId;
    return localSeat === snap.activeSeatId;
  }
  if (!state.partyContext.viewerSeatId) return false;
  return snap.activeSeatId === state.partyContext.viewerSeatId;
}

export function evaluateReservedIntent(state, intent) {
  if (!intent || !state.snapshot) return { valid: false, reason: "NO_SNAPSHOT" };
  if (intent.matchId !== state.snapshot.matchId) return { valid: false, reason: "MATCH_MISMATCH" };
  if (intent.expectedStateVersion !== state.snapshot.stateVersion) {
    return { valid: false, reason: "STALE_VERSION" };
  }
  if (!isCommitAllowed(state)) return { valid: false, reason: "LOCKED_OR_NOT_TURN" };
  return { valid: true };
}

```

### 3. `src/table-shell/render/renderBridge.js`

JavaScript

```javascript
/**
 * PR #3 (games/render/index.js, games/render/renderer-manager.js) 接続ブリッジ。
 * 実コード未確認のため、存在確認ガードとフォールバックを設けている。
 */
export class RenderBridge {
  constructor(renderModule = {}) {
    this.createRendererManager = renderModule.createRendererManager ?? null;
    this.createGomokuRenderer = renderModule.createGomokuRenderer ?? null;
    this.createBlackjackRenderer = renderModule.createBlackjackRenderer ?? null;

    this.manager = null;
    this.gameRenderer = null;
    this.currentGameId = null;
    this.container = null;
    this.options = {
      engine: "three",
      lowPowerMode: false,
      animSpeed: 1,
    };
  }

  async mount(container, gameId, options = {}) {
    this.container = container;
    this.currentGameId = gameId;
    this.options = { ...this.options, ...options };

    if (!this.manager && typeof this.createRendererManager === "function") {
      this.manager = await this.createRendererManager(container, {
        engine: this.options.engine,
        lowPowerMode: this.options.lowPowerMode,
      });
    }

    this._disposeGameRenderer();
    if (gameId === "gomoku" && typeof this.createGomokuRenderer === "function") {
      this.gameRenderer = await this.createGomokuRenderer(container, this.manager);
    } else if (gameId === "blackjack" && typeof this.createBlackjackRenderer === "function") {
      this.gameRenderer = await this.createBlackjackRenderer(container, this.manager);
    } else if (typeof this.manager?.createGameRenderer === "function") {
      this.gameRenderer = await this.manager.createGameRenderer(gameId, container);
    }

    await this.setOptions(this.options);
    this.resize();
  }

  async switchEngine(engine) {
    this.options.engine = engine;
    const target = this.manager ?? this.gameRenderer;
    if (typeof target?.switchEngine === "function") {
      await target.switchEngine(engine);
    }
    this.resize();
  }

  async setOptions(nextOptions = {}) {
    this.options = { ...this.options, ...nextOptions };
    const targets = [this.manager, this.gameRenderer].filter(Boolean);
    for (const t of targets) {
      if (typeof t.setOptions === "function") {
        await t.setOptions(this.options);
      }
    }
  }

  render(payload) {
    const target = this.gameRenderer ?? this.manager;
    if (typeof target?.render === "function") {
      target.render(payload);
    }
  }

  async enqueueAnimations(batch) {
    const target = this.gameRenderer ?? this.manager;
    if (typeof target?.enqueueAnimations === "function") {
      await target.enqueueAnimations(batch);
    }
  }

  resize() {
    const targets = [this.manager, this.gameRenderer].filter(Boolean);
    for (const t of targets) {
      if (typeof t.resize === "function") {
        t.resize();
      }
    }
  }

  clearPrivateVisuals() {
    const target = this.gameRenderer ?? this.manager;
    if (typeof target?.clearPrivateView === "function") {
      target.clearPrivateView();
    } else if (typeof target?.render === "function" && this.lastPublicSnapshot) {
      target.render({
        snapshot: this.lastPublicSnapshot,
        privateView: null,
        isSpectator: true,
      });
    }
  }

  setLastPublicSnapshot(snapshot) {
    this.lastPublicSnapshot = snapshot;
  }

  _disposeGameRenderer() {
    if (this.gameRenderer && typeof this.gameRenderer.dispose === "function") {
      this.gameRenderer.dispose();
    }
    this.gameRenderer = null;
  }

  dispose() {
    this._disposeGameRenderer();
    if (this.manager && typeof this.manager.dispose === "function") {
      this.manager.dispose();
    }
    this.manager = null;
    this.currentGameId = null;
    this.container = null;
  }
}

```

### 4. `src/table-shell/hud/hudSlots.js`

JavaScript

```javascript
const SLOT_IDS = ["top_phase", "bottom_dock", "side_drawer", "seat_badge"];

export class HudSlotRegistry {
  constructor() {
    this.slots = new Map();
    this.cleanups = new Map();
  }

  register(registration) {
    if (!registration || !SLOT_IDS.includes(registration.slotId)) {
      throw new Error(`Invalid HUD slot: ${registration?.slotId}`);
    }
    this.unregister(registration.slotId);
    this.slots.set(registration.slotId, registration);
  }

  unregister(slotId) {
    const cleanup = this.cleanups.get(slotId);
    if (typeof cleanup === "function") cleanup();
    this.cleanups.delete(slotId);
    this.slots.delete(slotId);
  }

  clearAll() {
    for (const slotId of SLOT_IDS) this.unregister(slotId);
  }

  /**
   * 既定の表示を削除せず、登録済みスロットのみ専用コンテナへマウントする。
   */
  mountRegistered(containerMap, bridgeApi) {
    for (const slotId of SLOT_IDS) {
      const reg = this.slots.get(slotId);
      const customEl = containerMap.get(`${slotId}_custom`);
      if (!reg || !customEl) continue;

      const prevCleanup = this.cleanups.get(slotId);
      if (typeof prevCleanup === "function") prevCleanup();
      customEl.replaceChildren();

      const cleanup = reg.render(customEl, bridgeApi);
      if (typeof cleanup === "function") {
        this.cleanups.set(slotId, cleanup);
      }
    }
  }
}

```

### 5. `src/table-shell/audio/sfxEngine.js`

JavaScript

```javascript
export class SfxEngine {
  constructor() {
    this.ctx = null;
    this.volumes = { bgm: 0.35, sfx: 0.75, ui: 0.5 };
  }

  setVolumes(vols = {}) {
    this.volumes = { ...this.volumes, ...vols };
  }

  playTone(channel, freq = 520, durationSec = 0.06) {
    const vol = this.volumes[channel] ?? 0;
    if (vol <= 0 || typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = channel === "ui" ? "sine" : "triangle";
      osc.frequency.value = freq;
      gain.gain.value = Math.min(0.15, vol * 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + durationSec);
    } catch {
      // 自動再生制限等は無視
    }
  }
}

```

### 6. `src/table-shell/screens/gameSelectView.js`

JavaScript

```javascript
export function createGameSelectController(root, handlers) {
  let refs = null;

  function ensureStructure() {
    if (refs) return;
    root.replaceChildren();

    const section = document.createElement("section");
    section.className = "ts-select";

    const filterBar = document.createElement("div");
    filterBar.className = "ts-filter-bar";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "ts-search";
    searchInput.placeholder = "ゲームを検索...";
    searchInput.addEventListener("input", (e) => handlers.onSearch(e.target.value));

    const catGroup = document.createElement("div");
    catGroup.className = "ts-chips";

    const tagGroup = document.createElement("div");
    tagGroup.className = "ts-chips";

    filterBar.append(searchInput, catGroup, tagGroup);

    const body = document.createElement("div");
    body.className = "ts-select-body";

    const showcase = document.createElement("div");
    showcase.className = "ts-showcase";

    const detail = document.createElement("aside");
    detail.className = "ts-detail-panel";

    body.append(showcase, detail);
    section.append(filterBar, body);
    root.append(section);

    refs = { searchInput, catGroup, tagGroup, showcase, detail };
  }

  function update(state) {
    ensureStructure();
    const { catalog, searchQuery, selectedCategory, selectedTag, selectedGameId } = state;

    if (refs.searchInput.value !== searchQuery) {
      refs.searchInput.value = searchQuery;
    }

    const categories = [
      ["all", "すべて"],
      ["board", "ボード"],
      ["card", "カード"],
    ];
    refs.catGroup.replaceChildren(
      ...categories.map(([val, label]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ts-chip ${selectedCategory === val ? "is-active" : ""}`;
        btn.textContent = label;
        btn.addEventListener("click", () => handlers.onCategory(val));
        return btn;
      })
    );

    const tags = ["all", ...Array.from(new Set(catalog.flatMap((g) => g.tags ?? [])))];
    refs.tagGroup.replaceChildren(
      ...tags.map((tag) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ts-chip ${selectedTag === tag ? "is-active" : ""}`;
        btn.textContent = tag === "all" ? "#all" : `#${tag}`;
        btn.addEventListener("click", () => handlers.onTag(tag));
        return btn;
      })
    );

    const q = searchQuery.trim().toLowerCase();
    const filtered = catalog.filter((g) => {
      const catOk = selectedCategory === "all" || g.category === selectedCategory;
      const tagOk = selectedTag === "all" || (g.tags ?? []).includes(selectedTag);
      const textOk =
        !q ||
        g.title.toLowerCase().includes(q) ||
        (g.summary ?? "").toLowerCase().includes(q) ||
        (g.tags ?? []).some((t) => t.toLowerCase().includes(q));
      return catOk && tagOk && textOk;
    });

    const active = filtered.find((g) => g.id === selectedGameId) ?? filtered[0] ?? null;

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.className = "ts-empty";
      empty.textContent = "条件に一致するゲームがありません。";
      refs.showcase.replaceChildren(empty);
    } else {
      refs.showcase.replaceChildren(
        ...filtered.map((g) => {
          const card = document.createElement("button");
          card.type = "button";
          card.className = `ts-table-card ${active?.id === g.id ? "is-selected" : ""}`;

          const badge = document.createElement("span");
          badge.className = "ts-badge";
          badge.textContent = g.category === "board" ? "ボード" : "カード";

          const title = document.createElement("strong");
          title.textContent = g.title;

          const meta = document.createElement("small");
          meta.textContent = `${g.playersLabel} / ${g.durationLabel}`;

          card.append(badge, title, meta);
          card.addEventListener("click", () => handlers.onSelectGame(g.id));
          return card;
        })
      );
    }

    refs.detail.replaceChildren();
    if (!active) {
      const p = document.createElement("p");
      p.textContent = "ゲームを選択してください。";
      refs.detail.append(p);
      return;
    }

    const h2 = document.createElement("h2");
    h2.textContent = active.title;
    const meta = document.createElement("p");
    meta.className = "ts-meta";
    meta.textContent = `${active.playersLabel} ・ ${active.durationLabel}`;
    const summary = document.createElement("p");
    summary.textContent = active.summary ?? "";

    const actions = document.createElement("div");
    actions.className = "ts-detail-actions";

    const rulesBtn = document.createElement("button");
    rulesBtn.type = "button";
    rulesBtn.className = "ts-btn ts-btn-ghost";
    rulesBtn.textContent = "ルール説明";
    rulesBtn.addEventListener("click", handlers.onOpenRules);

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "ts-btn ts-btn-primary";
    nextBtn.textContent = "対戦モード選択へ";
    nextBtn.addEventListener("click", () => handlers.onProceedMode(active.id));

    actions.append(rulesBtn, nextBtn);
    refs.detail.append(h2, meta, summary, actions);
  }

  return { update };
}

```

### 7. `src/table-shell/screens/modeSelectView.js`

JavaScript

```javascript
import { getSupportedModes } from "../state/shellState.js";

const MODE_LABELS = {
  cpu: "CPU対戦",
  local: "ローカル対戦",
  online: "オンライン対戦",
};

export function renderModeSelectView(root, state, handlers) {
  const game = state.catalog.find((g) => g.id === state.selectedGameId);
  const supported = getSupportedModes(game);
  const currentMode = supported.includes(state.matchConfig.mode) ? state.matchConfig.mode : supported[0];

  root.replaceChildren();
  const section = document.createElement("section");
  section.className = "ts-mode";

  const header = document.createElement("header");
  header.className = "ts-mode-header";
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "ts-btn ts-btn-ghost";
  backBtn.textContent = "← ゲーム選択";
  backBtn.addEventListener("click", handlers.onBack);

  const titleWrap = document.createElement("div");
  const h2 = document.createElement("h2");
  h2.textContent = game?.title ?? "対戦設定";
  const meta = document.createElement("p");
  meta.className = "ts-meta";
  meta.textContent = `ルーム: ${state.partyContext.roomId || "ローカル"} ・ 観戦: ${state.partyContext.spectatorCount}名`;
  titleWrap.append(h2, meta);
  header.append(backBtn, titleWrap);

  const grid = document.createElement("div");
  grid.className = "ts-mode-grid";

  const modePanel = document.createElement("div");
  modePanel.className = "ts-panel";
  const mTitle = document.createElement("h3");
  mTitle.textContent = "対戦モード";
  const seg = document.createElement("div");
  seg.className = "ts-seg";

  for (const modeKey of ["cpu", "local", "online"]) {
    const enabled = supported.includes(modeKey);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ts-chip ${currentMode === modeKey ? "is-active" : ""}`;
    btn.textContent = MODE_LABELS[modeKey];
    btn.disabled = !enabled;
    btn.setAttribute("aria-disabled", String(!enabled));
    if (enabled) {
      btn.addEventListener("click", () => handlers.onChangeMode(modeKey));
    }
    seg.append(btn);
  }

  const curtainLabel = document.createElement("label");
  curtainLabel.className = "ts-toggle";
  const curtainInput = document.createElement("input");
  curtainInput.type = "checkbox";
  curtainInput.checked = Boolean(state.matchConfig.privacyCurtain);
  curtainInput.addEventListener("change", (e) => handlers.onChangePrivacyCurtain(e.target.checked));
  const curtainSpan = document.createElement("span");
  curtainSpan.textContent = "交代時プライバシーカーテン（ローカル対戦）";
  curtainLabel.append(curtainInput, curtainSpan);

  modePanel.append(mTitle, seg, curtainLabel);

  const rulesPanel = document.createElement("div");
  rulesPanel.className = "ts-panel";
  const rTitle = document.createElement("h3");
  rTitle.textContent = "ハウスルール";
  rulesPanel.append(rTitle);

  const schema = game?.houseRulesSchema ?? [];
  if (schema.length === 0) {
    const p = document.createElement("p");
    p.className = "ts-meta";
    p.textContent = "このタイトルの追加設定はありません（既存ルール準拠）。";
    rulesPanel.append(p);
  } else {
    for (const item of schema) {
      const val = state.matchConfig.houseRules[item.key] ?? item.defaultValue;
      if (item.type === "boolean") {
        const lbl = document.createElement("label");
        lbl.className = "ts-toggle";
        const inp = document.createElement("input");
        inp.type = "checkbox";
        inp.checked = Boolean(val);
        inp.addEventListener("change", (e) => handlers.onChangeHouseRule(item.key, e.target.checked));
        const sp = document.createElement("span");
        sp.textContent = item.label;
        lbl.append(inp, sp);
        rulesPanel.append(lbl);
      } else {
        const lbl = document.createElement("label");
        lbl.className = "ts-field";
        const sp = document.createElement("span");
        sp.textContent = item.label;
        const sel = document.createElement("select");
        for (const opt of item.options ?? []) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          o.selected = val === opt;
          sel.append(o);
        }
        sel.addEventListener("change", (e) => handlers.onChangeHouseRule(item.key, e.target.value));
        lbl.append(sp, sel);
        rulesPanel.append(lbl);
      }
    }
  }

  grid.append(modePanel, rulesPanel);

  const footer = document.createElement("footer");
  footer.className = "ts-mode-footer";
  const startBtn = document.createElement("button");
  startBtn.type = "button";
  startBtn.className = "ts-btn ts-btn-primary";
  startBtn.textContent = currentMode === "online" ? "オンライン対局へ" : "対局を開始";
  startBtn.addEventListener("click", () => handlers.onStartMatch(currentMode));
  footer.append(startBtn);

  section.append(header, grid, footer);
  root.append(section);
}

```

### 8. `src/table-shell/screens/resultOverlay.js`

JavaScript

```javascript
export function renderResultOverlay(root, state, handlers) {
  const result = state.snapshot?.result;
  if (!result) {
    root.replaceChildren();
    return;
  }

  const backdrop = document.createElement("div");
  backdrop.className = "ts-result-backdrop ts-anim-enter";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");

  const card = document.createElement("div");
  card.className = "ts-result-card";

  const kicker = document.createElement("p");
  kicker.className = "ts-kicker";
  kicker.textContent = "MATCH RESULT";

  const h2 = document.createElement("h2");
  h2.textContent = result.title ?? "対局終了";

  const dl = document.createElement("dl");
  dl.className = "ts-breakdown";
  for (const row of result.breakdown ?? []) {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = row.label;
    const dd = document.createElement("dd");
    dd.textContent = row.value;
    wrap.append(dt, dd);
    dl.append(wrap);
  }

  const actions = document.createElement("div");
  actions.className = "ts-result-actions";

  if (!state.partyContext.isSpectator) {
    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "ts-btn ts-btn-primary";
    rematchBtn.textContent = "再戦";
    rematchBtn.addEventListener("click", handlers.onRematch);
    actions.append(rematchBtn);
  }

  const modeBtn = document.createElement("button");
  modeBtn.type = "button";
  modeBtn.className = "ts-btn ts-btn-ghost";
  modeBtn.textContent = "モード変更";
  modeBtn.addEventListener("click", handlers.onChangeMode);

  const hubBtn = document.createElement("button");
  hubBtn.type = "button";
  hubBtn.className = "ts-btn ts-btn-ghost";
  hubBtn.textContent = "ゲーム選択へ";
  hubBtn.addEventListener("click", handlers.onBackHub);

  actions.append(modeBtn, hubBtn);
  card.append(kicker, h2, dl, actions);
  backdrop.append(card);
  root.replaceChildren(backdrop);
}

```

### 9. `src/table-shell/screens/modalsView.js`

JavaScript

```javascript
export function renderModal(root, state, handlers) {
  const { activeModal, settings, selectedGameId, catalog, matchConfig, snapshot } = state;
  if (!activeModal) {
    root.replaceChildren();
    return;
  }

  const backdrop = document.createElement("div");
  backdrop.className = "ts-modal-backdrop";

  const modal = document.createElement("div");
  modal.className = "ts-modal";

  if (activeModal === "privacy_curtain") {
    const h3 = document.createElement("h3");
    h3.textContent = "画面を伏せています（非公開情報保護）";
    const p = document.createElement("p");
    const activeSeat = snapshot?.seats?.find((s) => s.seatId === matchConfig.localActiveSeatId);
    p.textContent = `${activeSeat?.name ?? "次のプレイヤー"} へ端末を渡し、タップして表示してください。`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ts-btn ts-btn-primary";
    btn.textContent = "手番を表示";
    btn.addEventListener("click", handlers.onAckCurtain);
    modal.append(h3, p, btn);
  } else if (activeModal === "rules") {
    const game = catalog.find((g) => g.id === selectedGameId);
    const h3 = document.createElement("h3");
    h3.textContent = game?.title ?? "ルール説明";
    const p = document.createElement("p");
    p.className = "ts-rules-text";
    p.textContent = game?.rulesText ?? "ルール情報は未登録です。";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ts-btn ts-btn-primary";
    btn.textContent = "閉じる";
    btn.addEventListener("click", handlers.onClose);
    modal.append(h3, p, btn);
  } else {
    const h3 = document.createElement("h3");
    h3.textContent = "設定";

    const addSelect = (labelText, value, entries, onChange) => {
      const lbl = document.createElement("label");
      lbl.className = "ts-field";
      const sp = document.createElement("span");
      sp.textContent = labelText;
      const sel = document.createElement("select");
      for (const [val, txt] of entries) {
        const opt = document.createElement("option");
        opt.value = String(val);
        opt.textContent = txt;
        opt.selected = String(value) === String(val);
        sel.append(opt);
      }
      sel.addEventListener("change", (e) => onChange(e.target.value));
      lbl.append(sp, sel);
      modal.append(lbl);
    };

    addSelect(
      "描画エンジン",
      settings.engine,
      [
        ["three", "Three.js（標準）"],
        ["css25d", "CSS 2.5D（代替）"],
      ],
      (v) => handlers.onChangeSetting("engine", v)
    );

    const lowLbl = document.createElement("label");
    lowLbl.className = "ts-toggle";
    const lowInp = document.createElement("input");
    lowInp.type = "checkbox";
    lowInp.checked = Boolean(settings.lowPowerMode);
    lowInp.addEventListener("change", (e) => handlers.onChangeSetting("lowPowerMode", e.target.checked));
    const lowSp = document.createElement("span");
    lowSp.textContent = "低負荷モード（影・エフェクト軽減）";
    lowLbl.append(lowInp, lowSp);
    modal.append(lowLbl);

    addSelect(
      "アニメーション速度",
      settings.animSpeed,
      [
        [1, "1x"],
        [1.5, "1.5x"],
        [2, "2x"],
      ],
      (v) => handlers.onChangeSetting("animSpeed", Number(v))
    );

    const addRange = (labelText, key, val) => {
      const lbl = document.createElement("label");
      lbl.className = "ts-field";
      const sp = document.createElement("span");
      sp.textContent = `${labelText} (${Math.round(val * 100)}%)`;
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = "0";
      inp.max = "1";
      inp.step = "0.05";
      inp.value = String(val);
      inp.addEventListener("input", (e) => {
        const num = Number(e.target.value);
        sp.textContent = `${labelText} (${Math.round(num * 100)}%)`;
        handlers.onChangeSetting(key, num);
      });
      lbl.append(sp, inp);
      modal.append(lbl);
    };

    addRange("BGM音量", "bgmVolume", settings.bgmVolume);
    addRange("効果音（SE）音量", "sfxVolume", settings.sfxVolume);
    addRange("UI音量", "uiVolume", settings.uiVolume);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ts-btn ts-btn-primary";
    closeBtn.textContent = "完了";
    closeBtn.addEventListener("click", handlers.onClose);
    modal.append(closeBtn);
  }

  backdrop.append(modal);
  root.replaceChildren(backdrop);
}

```

### 10. `src/table-shell/TableShell.js`

JavaScript

```javascript
import { INPUT_LOCK_REASONS, NETWORK_STATES, SHELL_SCREENS } from "./contracts.js";
import { createInitialShellState, evaluateReservedIntent, getSupportedModes, isCommitAllowed } from "./state/shellState.js";
import { RenderBridge } from "./render/renderBridge.js";
import { HudSlotRegistry } from "./hud/hudSlots.js";
import { SfxEngine } from "./audio/sfxEngine.js";
import { createGameSelectController } from "./screens/gameSelectView.js";
import { renderModeSelectView } from "./screens/modeSelectView.js";
import { renderResultOverlay } from "./screens/resultOverlay.js";
import { renderModal } from "./screens/modalsView.js";

export class TableShell {
  constructor(options = {}) {
    this.state = createInitialShellState(options);
    this.renderBridge = new RenderBridge(options.renderModule ?? {});
    this.hudSlots = new HudSlotRegistry();
    this.sfx = new SfxEngine();
    this.commitListeners = new Set();
    this.eventListeners = new Map();
    this.actionTimeoutMs = options.actionTimeoutMs ?? 8000;

    this.dom = null;
    this.gameSelectController = null;
    this._boundResize = () => this.renderBridge.resize();
  }

  on(eventName, cb) {
    if (!this.eventListeners.has(eventName)) this.eventListeners.set(eventName, new Set());
    this.eventListeners.get(eventName).add(cb);
    return () => this.eventListeners.get(eventName)?.delete(cb);
  }

  onCommitIntent(cb) {
    this.commitListeners.add(cb);
    return () => this.commitListeners.delete(cb);
  }

  emit(eventName, payload) {
    this.eventListeners.get(eventName)?.forEach((cb) => cb(payload));
  }

  registerHudSlot(registration) {
    this.hudSlots.register(registration);
    if (this.state.screen === SHELL_SCREENS.GAMEPLAY && this.dom) {
      this._mountCustomHudSlots();
    }
  }

  /**
   * 初期マウント時のみ共通画面枠を生成する。
   */
  async mount(container, partyContext = {}) {
    this._buildSkeleton(container);
    this.setPartyContext(partyContext);
    this._syncAudioVolumes();
    this._updateScreenVisibility();
    this._updateTopBar();
    this._updateNetworkBanner();
    this._updateSelectView();
    window.addEventListener("resize", this._boundResize);
  }

  _buildSkeleton(container) {
    container.replaceChildren();
    const shell = document.createElement("div");
    shell.className = "ts-shell";

    const topbar = document.createElement("header");
    topbar.className = "ts-topbar";

    const topLeft = document.createElement("div");
    topLeft.className = "ts-topbar-left";
    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "ts-icon-btn";
    homeBtn.textContent = "Hub";
    homeBtn.addEventListener("click", () => this.returnToHub());

    const brand = document.createElement("span");
    brand.className = "ts-brand";
    brand.textContent = "game-hub";

    const netPill = document.createElement("span");
    netPill.className = "ts-net-pill";
    netPill.hidden = true;

    const specPill = document.createElement("span");
    specPill.className = "ts-spec-pill";
    specPill.textContent = "観戦中";
    specPill.hidden = true;

    topLeft.append(homeBtn, brand, netPill, specPill);

    const topRight = document.createElement("div");
    topRight.className = "ts-topbar-right";
    const rulesBtn = document.createElement("button");
    rulesBtn.type = "button";
    rulesBtn.className = "ts-icon-btn";
    rulesBtn.textContent = "ルール";
    rulesBtn.addEventListener("click", () => this.openModal("rules"));

    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className = "ts-icon-btn";
    settingsBtn.textContent = "設定";
    settingsBtn.addEventListener("click", () => this.openModal("settings"));
    topRight.append(rulesBtn, settingsBtn);
    topbar.append(topLeft, topRight);

    const netBanner = document.createElement("div");
    netBanner.className = "ts-net-banner";
    netBanner.hidden = true;

    const main = document.createElement("main");
    main.className = "ts-main";

    const selectLayer = document.createElement("div");
    selectLayer.className = "ts-layer";

    const modeLayer = document.createElement("div");
    modeLayer.className = "ts-layer";

    const gameplayLayer = document.createElement("div");
    gameplayLayer.className = "ts-layer ts-gameplay";

    const phaseBar = document.createElement("div");
    phaseBar.className = "ts-phase-bar";
    const phaseText = document.createElement("span");
    const turnText = document.createElement("span");
    const phaseCustom = document.createElement("div");
    phaseCustom.className = "ts-slot-custom";
    phaseBar.append(phaseText, turnText, phaseCustom);

    const seatsStrip = document.createElement("div");
    seatsStrip.className = "ts-seats-strip";
    const seatsList = document.createElement("div");
    seatsList.className = "ts-seats-list";
    const seatsCustom = document.createElement("div");
    seatsCustom.className = "ts-slot-custom";
    seatsStrip.append(seatsList, seatsCustom);

    const stageWrap = document.createElement("div");
    stageWrap.className = "ts-stage-wrap";
    const stageCanvas = document.createElement("div");
    stageCanvas.className = "ts-stage-canvas";

    const drawer = document.createElement("aside");
    drawer.className = "ts-drawer";
    const drawerToggle = document.createElement("button");
    drawerToggle.type = "button";
    drawerToggle.className = "ts-drawer-toggle";
    drawerToggle.textContent = "ログ";
    drawerToggle.addEventListener("click", () => {
      this.state.drawerOpen = !this.state.drawerOpen;
      drawer.classList.toggle("is-open", this.state.drawerOpen);
    });
    const logList = document.createElement("ul");
    logList.className = "ts-log-list";
    const drawerCustom = document.createElement("div");
    drawerCustom.className = "ts-slot-custom";
    drawer.append(drawerToggle, logList, drawerCustom);

    stageWrap.append(stageCanvas, drawer);

    const guideBar = document.createElement("div");
    guideBar.className = "ts-guide-bar";

    const bottomDock = document.createElement("div");
    bottomDock.className = "ts-bottom-dock";
    const spectatorNotice = document.createElement("div");
    spectatorNotice.className = "ts-spectator-hud";
    spectatorNotice.textContent = "観戦専用HUD：操作はロックされています（公開情報のみ表示）。";
    spectatorNotice.hidden = true;
    const dockCustom = document.createElement("div");
    dockCustom.className = "ts-slot-custom";
    bottomDock.append(spectatorNotice, dockCustom);

    gameplayLayer.append(phaseBar, seatsStrip, stageWrap, guideBar, bottomDock);
    main.append(selectLayer, modeLayer, gameplayLayer);

    const resultRoot = document.createElement("div");
    const modalRoot = document.createElement("div");

    shell.append(topbar, netBanner, main, resultRoot, modalRoot);
    container.append(shell);

    this.dom = {
      container,
      shell,
      netPill,
      specPill,
      netBanner,
      selectLayer,
      modeLayer,
      gameplayLayer,
      phaseText,
      turnText,
      phaseCustom,
      seatsList,
      seatsCustom,
      stageCanvas,
      drawer,
      logList,
      drawerCustom,
      guideBar,
      spectatorNotice,
      dockCustom,
      resultRoot,
      modalRoot,
    };

    this.gameSelectController = createGameSelectController(selectLayer, {
      onSearch: (v) => {
        this.state.searchQuery = v;
        this._updateSelectView();
      },
      onCategory: (c) => {
        this.state.selectedCategory = c;
        this._updateSelectView();
      },
      onTag: (t) => {
        this.state.selectedTag = t;
        this._updateSelectView();
      },
      onSelectGame: (id) => {
        this.state.selectedGameId = id;
        this.sfx.playTone("ui", 600, 0.04);
        this._updateSelectView();
      },
      onOpenRules: () => this.openModal("rules"),
      onProceedMode: (id) => {
        this.state.selectedGameId = id;
        this._setScreen(SHELL_SCREENS.MODE_SELECT);
      },
    });
  }

  openModal(modalName) {
    this.state.activeModal = modalName;
    this.setInputLock(INPUT_LOCK_REASONS.MODAL_OPEN, true);
    this._renderModals();
  }

  closeModal() {
    this.state.activeModal = null;
    this.setInputLock(INPUT_LOCK_REASONS.MODAL_OPEN, false);
    this._renderModals();
  }

  _setScreen(nextScreen) {
    this.state.screen = nextScreen;
    this._updateScreenVisibility();
    if (nextScreen === SHELL_SCREENS.GAME_SELECT) {
      this._updateSelectView();
    } else if (nextScreen === SHELL_SCREENS.MODE_SELECT) {
      this._updateModeView();
    }
  }

  _updateScreenVisibility() {
    if (!this.dom) return;
    const s = this.state.screen;
    this.dom.selectLayer.hidden = s !== SHELL_SCREENS.GAME_SELECT;
    this.dom.modeLayer.hidden = s !== SHELL_SCREENS.MODE_SELECT;
    this.dom.gameplayLayer.hidden = s !== SHELL_SCREENS.GAMEPLAY && s !== SHELL_SCREENS.RESULT;
    this.dom.gameplayLayer.classList.add("ts-transition");
    setTimeout(() => this.dom?.gameplayLayer.classList.remove("ts-transition"), 240);
    if (s === SHELL_SCREENS.GAMEPLAY || s === SHELL_SCREENS.RESULT) {
      this.renderBridge.resize();
    }
  }

  setPartyContext(partyContext = {}) {
    const isSpec = Boolean(partyContext.isSpectator || partyContext.viewerRole === "spectator");
    this.state.partyContext = { ...this.state.partyContext, ...partyContext, isSpectator: isSpec };
    this.setInputLock(INPUT_LOCK_REASONS.SPECTATOR_READONLY, isSpec);

    if (isSpec) {
      this.state.privateView = null;
      this.renderBridge.clearPrivateVisuals();
      if (this.dom) {
        this.dom.dockCustom.replaceChildren();
      }
    }
    this._updateTopBar();
    this._updateGameplayHud();
  }

  switchLocalSeat(nextSeatId) {
    if (this.state.matchConfig.mode !== "local") return;
    this.state.matchConfig.localActiveSeatId = nextSeatId;
    this.state.privateView = null;
    this.renderBridge.clearPrivateVisuals();
    if (this.state.matchConfig.privacyCurtain) {
      this.state.curtainAckRequired = true;
      this.openModal("privacy_curtain");
    }
    this._updateGameplayHud();
  }

  async openGameplay(gameId, config = {}) {
    const targetId = gameId ?? this.state.selectedGameId;
    this.state.selectedGameId = targetId;
    this.state.matchConfig = { ...this.state.matchConfig, ...config };
    this._setScreen(SHELL_SCREENS.GAMEPLAY);

    if (this.dom) {
      await this.renderBridge.mount(this.dom.stageCanvas, targetId, {
        engine: this.state.settings.engine,
        lowPowerMode: this.state.settings.lowPowerMode,
        animSpeed: this.state.settings.animSpeed,
      });
      this._mountCustomHudSlots();
    }
    this.sfx.playTone("sfx", 440, 0.08);
    this._updateGameplayHud();
  }

  returnToHub() {
    this.state.snapshot = null;
    this.state.privateView = null;
    this.state.reservedIntent = null;
    this._clearPendingActions();
    this.hudSlots.clearAll();
    this.renderBridge.dispose();
    renderResultOverlay(this.dom?.resultRoot, this.state, {});
    this._setScreen(SHELL_SCREENS.GAME_SELECT);
    this.emit("navigate_hub");
  }

  applyPublicSnapshot(snapshot) {
    if (!snapshot) return;
    const prev = this.state.snapshot;
    if (prev && snapshot.matchId === prev.matchId && snapshot.stateVersion < prev.stateVersion) {
      this.emit("stale_snapshot_ignored", { incoming: snapshot.stateVersion, current: prev.stateVersion });
      return;
    }

    const prevActive = prev?.activeSeatId;
    this.state.snapshot = snapshot;
    this.renderBridge.setLastPublicSnapshot(snapshot);

    if (
      this.state.matchConfig.mode === "local" &&
      prevActive &&
      snapshot.activeSeatId &&
      prevActive !== snapshot.activeSeatId &&
      !snapshot.result
    ) {
      this.switchLocalSeat(snapshot.activeSeatId);
    }

    this.renderBridge.render({
      snapshot,
      privateView: this.state.partyContext.isSpectator ? null : this.state.privateView,
      isSpectator: this.state.partyContext.isSpectator,
    });

    if (snapshot.result) {
      this.state.screen = SHELL_SCREENS.RESULT;
      this.sfx.playTone("sfx", 784, 0.14);
      this._updateScreenVisibility();
      this._renderResult();
    }
    this._updateGameplayHud();
  }

  applyPrivateView(privateView) {
    if (this.state.partyContext.isSpectator) {
      this.state.privateView = null;
      this.renderBridge.clearPrivateVisuals();
      return;
    }
    this.state.privateView = privateView;
    if (this.state.snapshot) {
      this.renderBridge.render({
        snapshot: this.state.snapshot,
        privateView,
        isSpectator: false,
      });
    }
  }

  submitCommitIntent(intent) {
    if (!intent?.actionId || !isCommitAllowed(this.state)) {
      this.emit("commit_blocked", intent);
      return false;
    }
    const timerId = setTimeout(() => {
      if (!this.state.pendingActions.has(intent.actionId)) return;
      this.state.pendingActions.delete(intent.actionId);
      this.reportNetworkStatus({ state: NETWORK_STATES.TIMEOUT_RETRY, message: "応答がタイムアウトしました" });
      this.emit("action_timeout", intent);
      this._updateGameplayHud();
    }, this.actionTimeoutMs);

    this.state.pendingActions.set(intent.actionId, { intent, sentAt: Date.now(), timerId });
    this.sfx.playTone("ui", 520, 0.05);
    this.commitListeners.forEach((cb) => cb(intent));
    this._updateGameplayHud();
    return true;
  }

  resolveActionResponse(response = {}) {
    const { actionId, accepted, reason, stateVersion } = response;
    if (!actionId) return;
    const entry = this.state.pendingActions.get(actionId);
    if (entry) {
      clearTimeout(entry.timerId);
      this.state.pendingActions.delete(actionId);
    }
    if (!accepted) {
      this.state.lastRejectedAction = { actionId, reason: reason ?? "REJECTED", stateVersion };
      this.emit("action_rejected", this.state.lastRejectedAction);
    }
    this._updateGameplayHud();
  }

  reserveIntent(intent) {
    this.state.reservedIntent = intent;
  }

  async enqueueAnimationBatch(batch) {
    this.setInputLock(INPUT_LOCK_REASONS.ANIMATION_BLOCKING, true);
    try {
      await this.renderBridge.enqueueAnimations(batch);
    } finally {
      this.setInputLock(INPUT_LOCK_REASONS.ANIMATION_BLOCKING, false);
      this._flushReservedIntent();
    }
  }

  _flushReservedIntent() {
    const reserved = this.state.reservedIntent;
    if (!reserved) return;
    this.state.reservedIntent = null;
    const check = evaluateReservedIntent(this.state, reserved);
    if (check.valid) {
      this.submitCommitIntent(reserved);
    } else {
      this.emit("reserved_intent_dropped", { intent: reserved, reason: check.reason });
    }
  }

  setInputLock(reason, locked) {
    if (locked) this.state.locks.add(reason);
    else this.state.locks.delete(reason);
    this._updateGameplayHud();
  }

  reportNetworkStatus(status) {
    this.state.networkStatus = { ...this.state.networkStatus, ...status };
    const isOffline = [
      NETWORK_STATES.DISCONNECTED,
      NETWORK_STATES.RECONNECTING,
      NETWORK_STATES.RESYNCING,
    ].includes(this.state.networkStatus.state);
    this.setInputLock(INPUT_LOCK_REASONS.DISCONNECTED, isOffline);
    this._updateTopBar();
    this._updateNetworkBanner();
  }

  _clearPendingActions() {
    for (const { timerId } of this.state.pendingActions.values()) {
      clearTimeout(timerId);
    }
    this.state.pendingActions.clear();
  }

  _syncAudioVolumes() {
    const { bgmVolume, sfxVolume, uiVolume } = this.state.settings;
    this.sfx.setVolumes({ bgm: bgmVolume, sfx: sfxVolume, ui: uiVolume });
  }

  _updateTopBar() {
    if (!this.dom) return;
    const net = this.state.networkStatus.state;
    this.dom.netPill.hidden = net === NETWORK_STATES.CONNECTED;
    this.dom.netPill.textContent = net;
    this.dom.specPill.hidden = !this.state.partyContext.isSpectator;
  }

  _updateNetworkBanner() {
    if (!this.dom) return;
    const { state, message } = this.state.networkStatus;
    const show = state !== NETWORK_STATES.CONNECTED;
    this.dom.netBanner.hidden = !show;
    this.dom.netBanner.textContent = message || `通信状態: ${state}`;
  }

  _updateSelectView() {
    if (!this.dom || !this.gameSelectController) return;
    this.gameSelectController.update(this.state);
  }

  _updateModeView() {
    if (!this.dom) return;
    renderModeSelectView(this.dom.modeLayer, this.state, {
      onBack: () => this._setScreen(SHELL_SCREENS.GAME_SELECT),
      onChangeMode: (mode) => {
        const game = this.state.catalog.find((g) => g.id === this.state.selectedGameId);
        if (!getSupportedModes(game).includes(mode)) return;
        this.state.matchConfig.mode = mode;
        this._updateModeView();
      },
      onChangePrivacyCurtain: (v) => {
        this.state.matchConfig.privacyCurtain = v;
      },
      onChangeHouseRule: (k, v) => {
        this.state.matchConfig.houseRules[k] = v;
      },
      onStartMatch: (mode) => {
        this.state.matchConfig.mode = mode;
        this.emit("start_match", {
          gameId: this.state.selectedGameId,
          config: { ...this.state.matchConfig },
        });
      },
    });
  }

  _updateGameplayHud() {
    if (!this.dom) return;
    const snap = this.state.snapshot;
    const isSpec = this.state.partyContext.isSpectator;
    const activeSeat = snap?.seats?.find((s) => s.seatId === snap.activeSeatId);

    this.dom.phaseText.textContent = snap?.phaseLabel ?? "待機中";
    this.dom.turnText.textContent = `手番: ${activeSeat?.name ?? "-"} (v${snap?.stateVersion ?? 0})`;

    const seatNodes = (snap?.seats ?? []).map((s) => {
      const div = document.createElement("div");
      const isMe = s.seatId === this.state.partyContext.viewerSeatId;
      div.className = `ts-seat ${s.isTurn ? "is-turn" : ""} ${isMe ? "is-self" : ""}`;
      const tag = isMe ? "自分" : s.controller === "cpu" ? "CPU" : "相手";
      div.textContent = `[${tag}] ${s.name}: ${s.score}${s.connected ? "" : " (切断)"}`;
      return div;
    });
    this.dom.seatsList.replaceChildren(...seatNodes);

    const logNodes = (snap?.logs ?? []).slice(-15).map((entry) => {
      const li = document.createElement("li");
      li.textContent = String(entry);
      return li;
    });
    this.dom.logList.replaceChildren(...logNodes);

    const locks = Array.from(this.state.locks);
    this.dom.guideBar.textContent = isSpec
      ? "観戦中：盤面とログのみ閲覧できます。"
      : this.state.pendingActions.size > 0
        ? "操作送信中…応答を待機しています。"
        : locks.length > 0
          ? `入力制限中 (${locks.join(", ")})`
          : "操作ガイド：対象をクリック/タップして選択・確定。Escで解除。";

    this.dom.spectatorNotice.hidden = !isSpec;
    this.dom.dockCustom.hidden = isSpec;
  }

  _mountCustomHudSlots() {
    if (!this.dom) return;
    this.hudSlots.mountRegistered(
      new Map([
        ["top_phase_custom", this.dom.phaseCustom],
        ["seat_badge_custom", this.dom.seatsCustom],
        ["side_drawer_custom", this.dom.drawerCustom],
        ["bottom_dock_custom", this.dom.dockCustom],
      ]),
      {
        state: this.state,
        submitCommitIntent: (intent) => this.submitCommitIntent(intent),
        reserveIntent: (intent) => this.reserveIntent(intent),
      }
    );
  }

  _renderResult() {
    if (!this.dom) return;
    renderResultOverlay(this.dom.resultRoot, this.state, {
      onRematch: () => this.emit("rematch_requested"),
      onChangeMode: () => {
        renderResultOverlay(this.dom.resultRoot, { snapshot: null }, {});
        this._setScreen(SHELL_SCREENS.MODE_SELECT);
      },
      onBackHub: () => this.returnToHub(),
    });
  }

  _renderModals() {
    if (!this.dom) return;
    renderModal(this.dom.modalRoot, this.state, {
      onClose: () => this.closeModal(),
      onAckCurtain: () => {
        this.state.curtainAckRequired = false;
        this.closeModal();
      },
      onChangeSetting: async (key, value) => {
        this.state.settings[key] = value;
        this._syncAudioVolumes();
        if (key === "engine") {
          await this.renderBridge.switchEngine(value);
        } else if (key === "lowPowerMode" || key === "animSpeed") {
          await this.renderBridge.setOptions({
            lowPowerMode: this.state.settings.lowPowerMode,
            animSpeed: this.state.settings.animSpeed,
          });
        }
        this.emit("settings_changed", { key, value, settings: { ...this.state.settings } });
      },
    });
  }

  dispose() {
    window.removeEventListener("resize", this._boundResize);
    this._clearPendingActions();
    this.hudSlots.clearAll();
    this.renderBridge.dispose();
    if (this.dom?.container) {
      this.dom.container.replaceChildren();
    }
    this.dom = null;
  }
}

```

### 11. `src/table-shell/styles/table-shell.css`

CSS

```css
.ts-shell { display: flex; flex-direction: column; min-height: 100dvh; background: #0f141c; color: #eef3f9; font-family: system-ui, -apple-system, sans-serif; }
.ts-topbar { display: flex; justify-content: space-between; align-items: center; padding: max(8px, env(safe-area-inset-top)) 12px 8px; background: #171f2b; border-bottom: 1px solid #2b384c; }
.ts-topbar-left, .ts-topbar-right { display: flex; align-items: center; gap: 8px; }
.ts-icon-btn { padding: 6px 10px; border-radius: 8px; border: 1px solid #394b66; background: #222e40; color: inherit; cursor: pointer; }
.ts-net-pill { padding: 2px 8px; border-radius: 999px; background: #7a4b12; color: #ffe7bf; font-size: 12px; }
.ts-spec-pill { padding: 2px 8px; border-radius: 999px; background: #264d73; color: #d8ecff; font-size: 12px; }
.ts-net-banner { padding: 6px 12px; background: #5a2b16; color: #ffd9c7; font-size: 13px; }

.ts-main { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.ts-layer { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.ts-transition { animation: tsFade 0.24s ease; }
@keyframes tsFade { from { opacity: 0.5; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.ts-select { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
.ts-filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ts-search { padding: 8px 12px; border-radius: 8px; border: 1px solid #394b66; background: #0c1016; color: inherit; min-width: 200px; }
.ts-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ts-chip { padding: 6px 12px; border-radius: 999px; border: 1px solid #394b66; background: #171f2b; color: inherit; cursor: pointer; }
.ts-chip.is-active { background: #2b5ea8; border-color: #6ea8fe; }
.ts-chip:disabled { opacity: 0.4; cursor: not-allowed; }

.ts-select-body { display: grid; grid-template-columns: 1fr 320px; gap: 12px; }
.ts-showcase { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
.ts-table-card { display: flex; flex-direction: column; gap: 6px; padding: 14px; border-radius: 12px; border: 1px solid #2b384c; background: #171f2b; color: inherit; text-align: left; cursor: pointer; }
.ts-table-card.is-selected { border-color: #6ea8fe; }
.ts-detail-panel, .ts-panel { padding: 14px; border-radius: 12px; background: #171f2b; border: 1px solid #2b384c; display: flex; flex-direction: column; gap: 10px; }

.ts-gameplay { display: grid; grid-template-rows: auto auto 1fr auto auto; }
.ts-phase-bar, .ts-seats-strip { display: flex; gap: 10px; padding: 8px 12px; background: #131a23; flex-wrap: wrap; align-items: center; }
.ts-seats-list { display: flex; gap: 8px; flex-wrap: wrap; }
.ts-seat { padding: 4px 10px; border-radius: 8px; background: #1c2635; font-size: 13px; }
.ts-seat.is-turn { outline: 2px solid #6ea8fe; }
.ts-seat.is-self { border-left: 3px solid #4ad295; }

.ts-stage-wrap { position: relative; min-height: 320px; overflow: hidden; background: #0b0f15; }
.ts-stage-canvas { width: 100%; height: 100%; }
.ts-drawer { position: absolute; top: 8px; right: 8px; width: 240px; max-height: 75%; background: rgba(15, 20, 28, 0.94); border: 1px solid #2b384c; border-radius: 10px; padding: 8px; transform: translateX(calc(100% - 54px)); transition: transform 0.2s ease; }
.ts-drawer.is-open { transform: translateX(0); }
.ts-log-list { list-style: none; padding: 0; margin: 8px 0 0; font-size: 12px; overflow: auto; max-height: 220px; }

.ts-guide-bar { padding: 6px 12px; font-size: 12px; color: #b8c7dc; background: #121821; border-top: 1px solid #222e40; }
.ts-bottom-dock { padding: 10px 12px max(10px, env(safe-area-inset-bottom)); background: #171f2b; border-top: 1px solid #2b384c; min-height: 68px; }
.ts-spectator-hud { font-size: 13px; color: #9fc5f8; }

.ts-mode { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.ts-mode-header { display: flex; align-items: center; gap: 12px; }
.ts-mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.ts-toggle, .ts-field { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.ts-toggle { flex-direction: row; align-items: center; gap: 8px; }
.ts-btn { padding: 10px 16px; border-radius: 8px; border: 1px solid #394b66; background: #222e40; color: inherit; cursor: pointer; }
.ts-btn-primary { background: #2b5ea8; border-color: #6ea8fe; }

.ts-modal-backdrop, .ts-result-backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, 0.68); z-index: 50; padding: 16px; }
.ts-modal, .ts-result-card { width: min(460px, 100%); background: #171f2b; border: 1px solid #394b66; border-radius: 14px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
.ts-breakdown div { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #263345; }

@media (max-width: 768px) {
  .ts-select-body, .ts-mode-grid { grid-template-columns: 1fr; }
  .ts-stage-wrap { min-height: 50dvh; }
  .ts-drawer { width: min(260px, 82vw); }
  .ts-btn, .ts-chip { min-height: 44px; }
}

```

### 12. `examples/table-shell-verify.html`

HTML

```html
<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Table Shell 単体検証ページ</title>
  <link rel="stylesheet" href="../src/table-shell/styles/table-shell.css" />
  <style>
    .verify-bar { position: fixed; bottom: 8px; left: 8px; z-index: 80; display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; background: rgba(8, 11, 16, 0.92); border: 1px solid #495e7d; border-radius: 10px; font-size: 12px; }
    .verify-bar button { padding: 4px 8px; cursor: pointer; }
  </style>
</head>
<body>
  <div id="app"></div>
  <div class="verify-bar">
    <button id="v-turn">手番切替</button>
    <button id="v-stale">古い版(v0)送信</button>
    <button id="v-reject">直前操作を拒否</button>
    <button id="v-spec">観戦切替</button>
    <button id="v-net">切断/復帰</button>
    <button id="v-win">勝敗表示</button>
  </div>

  <script type="module">
    import { TableShell } from "../src/table-shell/TableShell.js";

    const mockRenderModule = {
      createRendererManager: async (el, opts) => ({
        options: opts,
        switchEngine(engine) { el.dataset.engine = engine; },
        setOptions(next) { Object.assign(this.options, next); },
        resize() {},
        dispose() { el.replaceChildren(); },
      }),
      createGomokuRenderer: async (el) => ({
        render(payload) {
          el.textContent = `[GOMOKU / ${el.dataset.engine || "three"}] v=${payload.snapshot?.stateVersion} spec=${payload.isSpectator}`;
        },
        enqueueAnimations: async () => new Promise((r) => setTimeout(r, 250)),
        dispose() {},
      }),
      createBlackjackRenderer: async (el) => ({
        render(payload) {
          const hand = payload.isSpectator ? "(非公開)" : (payload.privateView?.hand ?? "なし");
          el.textContent = `[BJ / ${el.dataset.engine || "three"}] v=${payload.snapshot?.stateVersion} hand=${hand}`;
        },
        enqueueAnimations: async () => new Promise((r) => setTimeout(r, 250)),
        dispose() {},
      }),
    };

    const shell = new TableShell({
      renderModule: mockRenderModule,
      catalog: [
        { id: "othello", title: "オセロ", category: "board", tags: ["2人", "反転"], playersLabel: "2人", durationLabel: "10分", summary: "石を挟んで反転。", rulesText: "既存オセロルール。", supportedModes: ["cpu", "local", "online"] },
        { id: "gomoku", title: "五目並べ", category: "board", tags: ["2人", "配置"], playersLabel: "2人", durationLabel: "10分", summary: "5つ並べて勝利。", rulesText: "既存五目並べルール。", supportedModes: ["cpu", "local", "online"] },
        { id: "blackjack", title: "ブラックジャック", category: "card", tags: ["カード", "手札"], playersLabel: "1-4人", durationLabel: "5分", summary: "21に近づける。", rulesText: "既存BJルール。", supportedModes: ["cpu", "online"] },
      ],
    });

    let version = 1;
    let activeSeat = "p1";
    let lastActionId = null;

    const makeSnap = (result = null) => ({
      matchId: "verify-match-1",
      stateVersion: version,
      phaseLabel: result ? "終了" : "対局中",
      activeSeatId: activeSeat,
      seats: [
        { seatId: "p1", name: "You", controller: "human", score: 10, isTurn: activeSeat === "p1", connected: true },
        { seatId: "p2", name: "CPU", controller: "cpu", score: 8, isTurn: activeSeat === "p2", connected: true },
      ],
      logs: [`v${version}: 手番 ${activeSeat}`],
      result,
    });

    await shell.mount(document.getElementById("app"), { viewerSeatId: "p1", viewerRole: "player", seats: [] });

    shell.on("start_match", async ({ gameId, config }) => {
      version = 1;
      activeSeat = "p1";
      shell.registerHudSlot({
        slotId: "bottom_dock",
        gameId,
        render(container, api) {
          const btn = document.createElement("button");
          btn.className = "ts-btn ts-btn-primary";
          btn.textContent = "行動を確定 (actionId検証)";
          btn.addEventListener("click", () => {
            const actionId = `act-${Date.now()}`;
            lastActionId = actionId;
            api.submitCommitIntent({
              matchId: "verify-match-1",
              actionId,
              actorSeatId: activeSeat,
              expectedStateVersion: version,
              kind: "COMMIT",
              payload: { demo: true },
            });
          });
          container.append(btn);
        },
      });
      await shell.openGameplay(gameId, config);
      shell.applyPublicSnapshot(makeSnap());
      shell.applyPrivateView({ hand: "A♠ K♥" });
    });

    shell.onCommitIntent(async (intent) => {
      await shell.enqueueAnimationBatch({ steps: [intent.actionId] });
      shell.resolveActionResponse({ actionId: intent.actionId, accepted: true, stateVersion: version });
      version += 1;
      activeSeat = activeSeat === "p1" ? "p2" : "p1";
      shell.applyPublicSnapshot(makeSnap());
    });

    document.getElementById("v-turn").onclick = () => {
      activeSeat = activeSeat === "p1" ? "p2" : "p1";
      version += 1;
      shell.applyPublicSnapshot(makeSnap());
    };
    document.getElementById("v-stale").onclick = () => {
      shell.applyPublicSnapshot({ ...makeSnap(), stateVersion: 0, logs: ["古いスナップショット"] });
    };
    document.getElementById("v-reject").onclick = () => {
      if (lastActionId) shell.resolveActionResponse({ actionId: lastActionId, accepted: false, reason: "INVALID_MOVE" });
    };
    let spec = false;
    document.getElementById("v-spec").onclick = () => {
      spec = !spec;
      shell.setPartyContext({ viewerSeatId: spec ? null : "p1", viewerRole: spec ? "spectator" : "player", isSpectator: spec });
    };
    let offline = false;
    document.getElementById("v-net").onclick = () => {
      offline = !offline;
      shell.reportNetworkStatus({ state: offline ? "RECONNECTING" : "CONNECTED", message: offline ? "再接続中…" : "" });
    };
    document.getElementById("v-win").onclick = () => {
      shell.applyPublicSnapshot(makeSnap({ winnerSeatId: "p1", title: "You の勝利", breakdown: [{ label: "スコア", value: "10" }] }));
    };
  </script>
</body>
</html>

```

## 未確認事項（ブラウザ実行環境なし）

- 実ブラウザでの描画・レイアウト崩れ（PC横長／iOS Safari等のセーフエリア・タッチ閾値）は未確認です。
- Draft PR #3 の実コード（`games/render/index.js`、`games/render/renderer-manager.js`）との実結合、WebGLコンテキスト喪失時の挙動、既存PeerJS通信・パーティ同期との回帰テストは未確認です。
- `Web Audio` によるトーン再生は簡易ダミー実装のため、本番の素材別SEバリエーションへ差し替える必要があります。