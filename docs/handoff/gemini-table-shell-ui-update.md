Table Shell修正版のレビュー反映として、ご指定のUI・UX改善と2件の不具合修正（**ゲーム終了後の操作禁止**、**`supportedModes` が空配列のときに全モードを有効化しない修正**）を反映した実装コードを作成しました。

**描画基盤との実接続はCodexへ引き継ぐ前提**とし、本ターンでは `TableShell` 側の画面・操作・アクセシビリティ・状態ガードの完成度向上に集中しています。

> **注記（検証状態）**: 本環境ではブラウザ実行・自動テストを実行できないため、以下「検証済み／未検証」を明記します。
>
> - **静的整合・要件反映（コード上確認）**: 終了後操作ロック、空配列 `supportedModes` のフォールバック、フォーカス維持、XSS対策（`textContent` / DOM生成）、スマホ下段パネル・長押し拡大・キーボード巡回。
> - **未検証**: 実ブラウザ表示（PC横長・iOS/Android縦画面）、`games/render/` との実結合、スクリーンリーダー（NVDA/VoiceOver）実機読み上げ。

## 修正した不具合（2件）

1. **ゲーム終了後の操作禁止**:
   - `snapshot.result` が存在する場合（または `screen === SHELL_SCREENS.RESULT`）は `GAME_FINISHED` ロックを付与し、`isCommitAllowed()` および `submitCommitIntent()` で確定操作を遮断します。
2. **`supportedModes` が空配列の場合の不具合修正**:
   - 従来は `!Array.isArray(game.supportedModes) || game.supportedModes.length === 0` で全モードへフォールバックしていました。
   - 修正後は `Array.isArray(game?.supportedModes)` であれば空配列 `[]` をそのまま尊重し（利用可能モードなし）、未定義（`undefined`）の場合のみ既定値 `["cpu", "local", "online"]` を返します。

## 変更ファイル別実装コード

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
  GAME_FINISHED: "GAME_FINISHED",
});

export const NETWORK_STATES = Object.freeze({
  CONNECTED: "CONNECTED",
  TIMEOUT_RETRY: "TIMEOUT_RETRY",
  DISCONNECTED: "DISCONNECTED",
  RECONNECTING: "RECONNECTING",
  RESYNCING: "RESYNCING",
});

export const CPU_DIFFICULTIES = Object.freeze(["easy", "normal", "tactical"]);

```

### 2. `src/table-shell/state/shellState.js`

JavaScript

```javascript
import { CPU_DIFFICULTIES, INPUT_LOCK_REASONS, NETWORK_STATES, SHELL_SCREENS } from "../contracts.js";

export function createInitialShellState(options = {}) {
  const catalog = options.catalog ?? [];
  return {
    screen: SHELL_SCREENS.GAME_SELECT,
    catalog,
    searchQuery: "",
    selectedCategory: "all",
    selectedTag: "all",
    selectedGameId: catalog[0]?.id ?? null,

    matchConfig: {
      mode: "cpu",
      cpuDifficulty: "normal",
      houseRules: {},
      privacyCurtain: true,
      localActiveSeatId: null,
    },
    partyContext: {
      roomId: "",
      partyId: "",
      viewerSeatId: null,
      viewerRole: "player",
      isSpectator: false,
      spectatorCount: 0,
      seats: [],
    },

    snapshot: null,
    privateView: null,
    pendingActions: new Map(),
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
      quality: "high", // low | medium | high
      lowPowerMode: false,
      animSpeed: 1,
      bgmVolume: 0.35,
      sfxVolume: 0.75,
      uiVolume: 0.5,
      touchDragThresholdPx: 12,
      showTutorialOnStart: false,
    },
    activeModal: null, // null | "settings" | "rules" | "tutorial" | "privacy_curtain"
    drawerOpen: false,
    resultBannerDismissed: false,
  };
}

/**
 * supportedModes が配列として定義されている場合は空配列 [] もそのまま尊重する。
 * 未定義 (undefined) の場合のみ全モードを既定とする。
 */
export function getSupportedModes(game) {
  if (game && Array.isArray(game.supportedModes)) {
    return game.supportedModes.filter((m) => ["cpu", "local", "online"].includes(m));
  }
  return ["cpu", "local", "online"];
}

export function getCpuDifficulties(game) {
  if (game && Array.isArray(game.cpuDifficulties)) {
    return game.cpuDifficulties.filter((d) => CPU_DIFFICULTIES.includes(d));
  }
  return [...CPU_DIFFICULTIES];
}

export function isGameFinished(state) {
  return Boolean(state.snapshot?.result) || state.screen === SHELL_SCREENS.RESULT;
}

export function isCommitAllowed(state) {
  if (isGameFinished(state)) return false;
  if (state.partyContext.isSpectator || state.partyContext.viewerRole === "spectator") {
    return false;
  }
  if (state.curtainAckRequired) return false;
  if (state.pendingActions.size > 0) return false;
  if (state.networkStatus.state !== NETWORK_STATES.CONNECTED) return false;
  if (
    state.locks.has(INPUT_LOCK_REASONS.GAME_FINISHED) ||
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
  if (isGameFinished(state)) return { valid: false, reason: "GAME_FINISHED" };
  if (!intent || !state.snapshot) return { valid: false, reason: "NO_SNAPSHOT" };
  if (intent.matchId !== state.snapshot.matchId) return { valid: false, reason: "MATCH_MISMATCH" };
  if (intent.expectedStateVersion !== state.snapshot.stateVersion) {
    return { valid: false, reason: "STALE_VERSION" };
  }
  if (!isCommitAllowed(state)) return { valid: false, reason: "LOCKED_OR_NOT_TURN" };
  return { valid: true };
}

```

### 3. `src/table-shell/screens/gameSelectView.js`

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
    searchInput.setAttribute("aria-label", "ゲームを検索");
    searchInput.addEventListener("input", (e) => handlers.onSearch(e.target.value));

    const catGroup = document.createElement("div");
    catGroup.className = "ts-chips";
    catGroup.setAttribute("role", "group");
    catGroup.setAttribute("aria-label", "カテゴリ絞り込み");

    const tagGroup = document.createElement("div");
    tagGroup.className = "ts-chips";
    tagGroup.setAttribute("role", "group");
    tagGroup.setAttribute("aria-label", "タグ絞り込み");

    filterBar.append(searchInput, catGroup, tagGroup);

    const body = document.createElement("div");
    body.className = "ts-select-body";

    const showcase = document.createElement("div");
    showcase.className = "ts-showcase";
    showcase.setAttribute("role", "listbox");
    showcase.setAttribute("aria-label", "収録ゲーム一覧");

    const previewPanel = document.createElement("aside");
    previewPanel.className = "ts-detail-panel";
    previewPanel.setAttribute("aria-live", "polite");

    body.append(showcase, previewPanel);
    section.append(filterBar, body);
    root.append(section);

    refs = { searchInput, catGroup, tagGroup, showcase, previewPanel };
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
        btn.setAttribute("aria-pressed", String(selectedCategory === val));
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
        btn.setAttribute("aria-pressed", String(selectedTag === tag));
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
          card.setAttribute("role", "option");
          const selected = active?.id === g.id;
          card.setAttribute("aria-selected", String(selected));
          card.className = `ts-table-card ts-cat-${g.category} ${selected ? "is-selected" : ""}`;

          const thumb = document.createElement("div");
          thumb.className = "ts-table-thumb";
          thumb.setAttribute("aria-hidden", "true");
          thumb.textContent = g.category === "board" ? "BOARD" : "CARD";

          const badge = document.createElement("span");
          badge.className = "ts-badge";
          badge.textContent = g.category === "board" ? "ボード" : "カード";

          const title = document.createElement("strong");
          title.textContent = g.title;

          const meta = document.createElement("small");
          meta.textContent = `${g.playersLabel} / ${g.durationLabel}`;

          card.append(thumb, badge, title, meta);
          card.addEventListener("click", () => handlers.onSelectGame(g.id));
          return card;
        })
      );
    }

    refs.previewPanel.replaceChildren();
    if (!active) {
      const p = document.createElement("p");
      p.textContent = "ゲームを選択してください。";
      refs.previewPanel.append(p);
      return;
    }

    const stage = document.createElement("div");
    stage.className = `ts-preview-stage ts-cat-${active.category}`;
    const stageBadge = document.createElement("span");
    stageBadge.className = "ts-preview-label";
    stageBadge.textContent = active.previewCaption ?? `${active.title} 卓上プレビュー`;
    stage.append(stageBadge);

    const h2 = document.createElement("h2");
    h2.textContent = active.title;
    const meta = document.createElement("p");
    meta.className = "ts-meta";
    meta.textContent = `${active.playersLabel} ・ ${active.durationLabel}`;
    const summary = document.createElement("p");
    summary.textContent = active.summary ?? "";

    const actions = document.createElement("div");
    actions.className = "ts-detail-actions";

    const tutorialBtn = document.createElement("button");
    tutorialBtn.type = "button";
    tutorialBtn.className = "ts-btn ts-btn-ghost";
    tutorialBtn.textContent = "操作チュートリアル";
    tutorialBtn.addEventListener("click", handlers.onOpenTutorial);

    const rulesBtn = document.createElement("button");
    rulesBtn.type = "button";
    rulesBtn.className = "ts-btn ts-btn-ghost";
    rulesBtn.textContent = "ルール";
    rulesBtn.addEventListener("click", handlers.onOpenRules);

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "ts-btn ts-btn-primary";
    nextBtn.textContent = "対戦モード選択へ";
    nextBtn.addEventListener("click", () => handlers.onProceedMode(active.id));

    actions.append(tutorialBtn, rulesBtn, nextBtn);
    refs.previewPanel.append(stage, h2, meta, summary, actions);
  }

  return { update };
}

```

### 4. `src/table-shell/screens/modeSelectView.js`

JavaScript

```javascript
import { getCpuDifficulties, getSupportedModes } from "../state/shellState.js";

const MODE_LABELS = {
  cpu: "CPU対戦",
  local: "ローカル対戦",
  online: "オンライン対戦",
};

const DIFF_LABELS = {
  easy: "Easy（入門）",
  normal: "Normal（標準）",
  tactical: "Tactical（上級）",
};

export function renderModeSelectView(root, state, handlers) {
  const game = state.catalog.find((g) => g.id === state.selectedGameId);
  const supported = getSupportedModes(game);
  const currentMode = supported.includes(state.matchConfig.mode) ? state.matchConfig.mode : (supported[0] ?? null);
  const difficulties = getCpuDifficulties(game);
  const currentDiff = difficulties.includes(state.matchConfig.cpuDifficulty)
    ? state.matchConfig.cpuDifficulty
    : (difficulties[0] ?? "normal");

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

  modePanel.append(mTitle, seg);

  if (currentMode === "cpu") {
    const diffTitle = document.createElement("h3");
    diffTitle.textContent = "CPU難易度";
    const diffSeg = document.createElement("div");
    diffSeg.className = "ts-seg";
    for (const d of difficulties) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ts-chip ${currentDiff === d ? "is-active" : ""}`;
      btn.textContent = DIFF_LABELS[d] ?? d;
      btn.addEventListener("click", () => handlers.onChangeCpuDifficulty(d));
      diffSeg.append(btn);
    }
    modePanel.append(diffTitle, diffSeg);
  }

  if (currentMode === "local") {
    const curtainLabel = document.createElement("label");
    curtainLabel.className = "ts-toggle";
    const curtainInput = document.createElement("input");
    curtainInput.type = "checkbox";
    curtainInput.checked = Boolean(state.matchConfig.privacyCurtain);
    curtainInput.addEventListener("change", (e) => handlers.onChangePrivacyCurtain(e.target.checked));
    const curtainSpan = document.createElement("span");
    curtainSpan.textContent = "交代時プライバシーカーテン（非公開情報保護）";
    curtainLabel.append(curtainInput, curtainSpan);
    modePanel.append(curtainLabel);
  }

  const rulesPanel = document.createElement("div");
  rulesPanel.className = "ts-panel";
  const rTitle = document.createElement("h3");
  rTitle.textContent = "ハウスルール";
  rulesPanel.append(rTitle);

  const schema = game?.houseRulesSchema ?? [];
  if (schema.length === 0) {
    const p = document.createElement("p");
    p.className = "ts-meta";
    p.textContent = "追加設定なし（既存ルール準拠）。";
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
  startBtn.disabled = !currentMode;
  startBtn.textContent = !currentMode
    ? "利用可能なモードがありません"
    : currentMode === "online"
      ? "オンライン対局へ"
      : "対局を開始";
  startBtn.addEventListener("click", () => {
    if (!currentMode) return;
    handlers.onStartMatch(currentMode, currentDiff);
  });
  footer.append(startBtn);

  section.append(header, grid, footer);
  root.append(section);
}

```

### 5. `src/table-shell/screens/modalsView.js`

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
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");

  const modal = document.createElement("div");
  modal.className = "ts-modal";

  const game = catalog.find((g) => g.id === selectedGameId);

  if (activeModal === "privacy_curtain") {
    const h3 = document.createElement("h3");
    h3.textContent = "画面を伏せています";
    const p = document.createElement("p");
    const activeSeat = snapshot?.seats?.find((s) => s.seatId === matchConfig.localActiveSeatId);
    p.textContent = `${activeSeat?.name ?? "次のプレイヤー"} へ端末を渡し、表示を押してください。`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ts-btn ts-btn-primary";
    btn.textContent = "手番を表示";
    btn.addEventListener("click", handlers.onAckCurtain);
    modal.append(h3, p, btn);
  } else if (activeModal === "tutorial") {
    const h3 = document.createElement("h3");
    h3.textContent = `${game?.title ?? "ゲーム"} 操作チュートリアル`;
    const ul = document.createElement("ul");
    ul.className = "ts-tutorial-list";
    const steps = game?.tutorialSteps ?? [
      "盤面・手札をタップまたはクリックして選択します。",
      "プレビューを確認し、確定操作で手番を進めます。",
      "スマホでは下部パネルをスワイプ、カードは長押しで拡大表示できます。",
      "Escキーで選択解除、Tab/矢印キーで操作要素を移動できます。",
    ];
    for (const s of steps) {
      const li = document.createElement("li");
      li.textContent = s;
      ul.append(li);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ts-btn ts-btn-primary";
    btn.textContent = "了解";
    btn.addEventListener("click", handlers.onClose);
    modal.append(h3, ul, btn);
  } else if (activeModal === "rules") {
    const h3 = document.createElement("h3");
    h3.textContent = `${game?.title ?? "ゲーム"} ルール説明`;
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
    h3.textContent = "表示・音響設定";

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

    addSelect(
      "画質プリセット",
      settings.quality,
      [
        ["low", "低（省電力・軽量）"],
        ["medium", "中（バランス）"],
        ["high", "高（標準）"],
      ],
      (v) => handlers.onChangeSetting("quality", v)
    );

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
  modal.querySelector("button, select, input")?.focus();
}

```

### 6. `src/table-shell/screens/resultOverlay.js`

JavaScript

```javascript
export function renderResultOverlay(root, state, handlers) {
  const result = state.snapshot?.result;
  if (!result || state.resultBannerDismissed) {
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
  kicker.textContent = "GAME OVER — 操作ロック中";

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

  const inspectBtn = document.createElement("button");
  inspectBtn.type = "button";
  inspectBtn.className = "ts-btn ts-btn-ghost";
  inspectBtn.textContent = "盤面を確認";
  inspectBtn.addEventListener("click", handlers.onInspectBoard);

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

  actions.append(inspectBtn, modeBtn, hubBtn);
  card.append(kicker, h2, dl, actions);
  backdrop.append(card);
  root.replaceChildren(backdrop);
  actions.querySelector("button")?.focus();
}

```

### 7. `src/table-shell/TableShell.js`（主な差分：終了ロック・チュートリアル・手札長押し拡大・キーボード操作）

JavaScript

```javascript
import { INPUT_LOCK_REASONS, NETWORK_STATES, SHELL_SCREENS } from "./contracts.js";
import {
  createInitialShellState,
  evaluateReservedIntent,
  getSupportedModes,
  isCommitAllowed,
  isGameFinished,
} from "./state/shellState.js";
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
    this._longPressTimer = null;

    this._boundResize = () => this.renderBridge.resize();
    this._boundKeyDown = (e) => this._handleKeyDown(e);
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

  async mount(container, partyContext = {}) {
    this._buildSkeleton(container);
    this.setPartyContext(partyContext);
    this._syncAudioVolumes();
    this._updateScreenVisibility();
    this._updateTopBar();
    this._updateNetworkBanner();
    this._updateSelectView();
    window.addEventListener("resize", this._boundResize);
    window.addEventListener("keydown", this._boundKeyDown);
  }

  _handleKeyDown(e) {
    if (e.key === "Escape") {
      if (this.state.activeModal && this.state.activeModal !== "privacy_curtain") {
        this.closeModal();
        return;
      }
      this.state.reservedIntent = null;
      this.emit("cancel_selection");
    }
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
    netPill.setAttribute("role", "status");
    netPill.hidden = true;

    const specPill = document.createElement("span");
    specPill.className = "ts-spec-pill";
    specPill.textContent = "観戦中";
    specPill.hidden = true;

    topLeft.append(homeBtn, brand, netPill, specPill);

    const topRight = document.createElement("div");
    topRight.className = "ts-topbar-right";

    const tutBtn = document.createElement("button");
    tutBtn.type = "button";
    tutBtn.className = "ts-icon-btn";
    tutBtn.textContent = "操作";
    tutBtn.addEventListener("click", () => this.openModal("tutorial"));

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
    topRight.append(tutBtn, rulesBtn, settingsBtn);
    topbar.append(topLeft, topRight);

    const netBanner = document.createElement("div");
    netBanner.className = "ts-net-banner";
    netBanner.setAttribute("role", "status");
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

    const cardInspectOverlay = document.createElement("div");
    cardInspectOverlay.className = "ts-card-inspect";
    cardInspectOverlay.hidden = true;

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

    stageWrap.append(stageCanvas, cardInspectOverlay, drawer);

    const guideBar = document.createElement("div");
    guideBar.className = "ts-guide-bar";
    guideBar.setAttribute("aria-live", "polite");

    const bottomDock = document.createElement("div");
    bottomDock.className = "ts-bottom-dock";
    const spectatorNotice = document.createElement("div");
    spectatorNotice.className = "ts-spectator-hud";
    spectatorNotice.textContent = "観戦専用HUD：公開情報のみ表示中。";
    spectatorNotice.hidden = true;

    const dockCustom = document.createElement("div");
    dockCustom.className = "ts-slot-custom ts-mobile-dock";
    this._bindLongPressInspect(dockCustom, cardInspectOverlay);

    const reopenResultBtn = document.createElement("button");
    reopenResultBtn.type = "button";
    reopenResultBtn.className = "ts-btn ts-btn-primary";
    reopenResultBtn.textContent = "結果を表示";
    reopenResultBtn.hidden = true;
    reopenResultBtn.addEventListener("click", () => {
      this.state.resultBannerDismissed = false;
      this._renderResult();
    });

    bottomDock.append(spectatorNotice, dockCustom, reopenResultBtn);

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
      cardInspectOverlay,
      drawer,
      logList,
      drawerCustom,
      guideBar,
      spectatorNotice,
      dockCustom,
      reopenResultBtn,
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
      onOpenTutorial: () => this.openModal("tutorial"),
      onOpenRules: () => this.openModal("rules"),
      onProceedMode: (id) => {
        this.state.selectedGameId = id;
        this._setScreen(SHELL_SCREENS.MODE_SELECT);
      },
    });
  }

  _bindLongPressInspect(dockEl, overlayEl) {
    const clear = () => {
      if (this._longPressTimer) {
        clearTimeout(this._longPressTimer);
        this._longPressTimer = null;
      }
    };
    dockEl.addEventListener("pointerdown", (e) => {
      const target = e.target.closest("[data-inspect-text]");
      if (!target) return;
      clear();
      this._longPressTimer = setTimeout(() => {
        overlayEl.textContent = target.dataset.inspectText || target.textContent || "";
        overlayEl.hidden = false;
      }, 350);
    });
    const hide = () => {
      clear();
      overlayEl.hidden = true;
    };
    dockEl.addEventListener("pointerup", hide);
    dockEl.addEventListener("pointercancel", hide);
    dockEl.addEventListener("pointerleave", hide);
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
    if (nextScreen === SHELL_SCREENS.GAME_SELECT) this._updateSelectView();
    else if (nextScreen === SHELL_SCREENS.MODE_SELECT) this._updateModeView();
  }

  _updateScreenVisibility() {
    if (!this.dom) return;
    const s = this.state.screen;
    this.dom.selectLayer.hidden = s !== SHELL_SCREENS.GAME_SELECT;
    this.dom.modeLayer.hidden = s !== SHELL_SCREENS.MODE_SELECT;
    this.dom.gameplayLayer.hidden = s !== SHELL_SCREENS.GAMEPLAY && s !== SHELL_SCREENS.RESULT;
    this.dom.gameplayLayer.classList.add("ts-transition");
    setTimeout(() => this.dom?.gameplayLayer.classList.remove("ts-transition"), 240);
    if (s === SHELL_SCREENS.GAMEPLAY || s === SHELL_SCREENS.RESULT) this.renderBridge.resize();
  }

  setPartyContext(partyContext = {}) {
    const isSpec = Boolean(partyContext.isSpectator || partyContext.viewerRole === "spectator");
    this.state.partyContext = { ...this.state.partyContext, ...partyContext, isSpectator: isSpec };
    this.setInputLock(INPUT_LOCK_REASONS.SPECTATOR_READONLY, isSpec);
    if (isSpec) {
      this.state.privateView = null;
      this.renderBridge.clearPrivateVisuals();
      if (this.dom) this.dom.dockCustom.replaceChildren();
    }
    this._updateTopBar();
    this._updateGameplayHud();
  }

  async openGameplay(gameId, config = {}) {
    const targetId = gameId ?? this.state.selectedGameId;
    this.state.selectedGameId = targetId;
    this.state.matchConfig = { ...this.state.matchConfig, ...config };
    this.state.resultBannerDismissed = false;
    this.setInputLock(INPUT_LOCK_REASONS.GAME_FINISHED, false);
    this._setScreen(SHELL_SCREENS.GAMEPLAY);

    if (this.dom) {
      await this.renderBridge.mount(this.dom.stageCanvas, targetId, {
        engine: this.state.settings.engine,
        quality: this.state.settings.quality,
        lowPowerMode: this.state.settings.quality === "low",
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
    this.state.resultBannerDismissed = false;
    this._clearPendingActions();
    this.hudSlots.clearAll();
    this.renderBridge.dispose();
    renderResultOverlay(this.dom?.resultRoot, { snapshot: null }, {});
    this.setInputLock(INPUT_LOCK_REASONS.GAME_FINISHED, false);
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

    this.state.snapshot = snapshot;
    this.renderBridge.setLastPublicSnapshot(snapshot);
    this.renderBridge.render({
      snapshot,
      privateView: this.state.partyContext.isSpectator ? null : this.state.privateView,
      isSpectator: this.state.partyContext.isSpectator,
    });

    if (snapshot.result) {
      this.state.reservedIntent = null;
      this.setInputLock(INPUT_LOCK_REASONS.GAME_FINISHED, true);
      this.state.screen = SHELL_SCREENS.RESULT;
      this.sfx.playTone("sfx", 784, 0.14);
      this._updateScreenVisibility();
      this._renderResult();
    } else {
      this.setInputLock(INPUT_LOCK_REASONS.GAME_FINISHED, false);
    }
    this._updateGameplayHud();
  }

  applyPrivateView(privateView) {
    if (this.state.partyContext.isSpectator || isGameFinished(this.state)) {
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

  reserveIntent(intent) {
    if (isGameFinished(this.state)) {
      this.emit("reserved_intent_dropped", { intent, reason: "GAME_FINISHED" });
      return;
    }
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
    if (check.valid) this.submitCommitIntent(reserved);
    else this.emit("reserved_intent_dropped", { intent: reserved, reason: check.reason });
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
    for (const { timerId } of this.state.pendingActions.values()) clearTimeout(timerId);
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
    this.gameSelectController?.update(this.state);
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
      onChangeCpuDifficulty: (diff) => {
        this.state.matchConfig.cpuDifficulty = diff;
        this._updateModeView();
      },
      onChangePrivacyCurtain: (v) => {
        this.state.matchConfig.privacyCurtain = v;
      },
      onChangeHouseRule: (k, v) => {
        this.state.matchConfig.houseRules[k] = v;
      },
      onStartMatch: (mode, cpuDifficulty) => {
        this.state.matchConfig.mode = mode;
        this.state.matchConfig.cpuDifficulty = cpuDifficulty;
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
    const finished = isGameFinished(this.state);
    const activeSeat = snap?.seats?.find((s) => s.seatId === snap.activeSeatId);

    this.dom.phaseText.textContent = snap?.phaseLabel ?? "待機中";
    this.dom.turnText.textContent = `手番: ${activeSeat?.name ?? "-"} (v${snap?.stateVersion ?? 0})`;

    const seatNodes = (snap?.seats ?? []).map((s) => {
      const div = document.createElement("div");
      const isMe = s.seatId === this.state.partyContext.viewerSeatId;
      div.className = `ts-seat ${s.isTurn && !finished ? "is-turn" : ""} ${isMe ? "is-self" : ""}`;
      const roleTag = isMe ? "自分" : s.controller === "cpu" ? `CPU(${this.state.matchConfig.cpuDifficulty})` : "相手";
      div.textContent = `[${roleTag}] ${s.name}: ${s.score}${s.connected ? "" : " (切断)"}`;
      return div;
    });
    this.dom.seatsList.replaceChildren(...seatNodes);

    const logNodes = (snap?.logs ?? []).slice(-15).map((entry) => {
      const li = document.createElement("li");
      li.textContent = String(entry);
      return li;
    });
    this.dom.logList.replaceChildren(...logNodes);

    this.dom.guideBar.textContent = finished
      ? "対局終了：操作はロックされています。「再戦」または「ゲーム選択へ」を選択してください。"
      : isSpec
        ? "観戦中：盤面とログのみ閲覧できます。"
        : isCommitAllowed(this.state)
          ? "あなたの番です：選択→確定。Escで解除／手札は長押しで拡大。"
          : "待機中または入力制限中です。";

    this.dom.spectatorNotice.hidden = !isSpec;
    this.dom.dockCustom.hidden = isSpec || finished;
    this.dom.reopenResultBtn.hidden = !finished;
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
      onInspectBoard: () => {
        this.state.resultBannerDismissed = true;
        this._renderResult();
      },
      onRematch: () => this.emit("rematch_requested"),
      onChangeMode: () => {
        this.state.resultBannerDismissed = false;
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
        } else if (["quality", "lowPowerMode", "animSpeed"].includes(key)) {
          await this.renderBridge.setOptions({
            quality: this.state.settings.quality,
            lowPowerMode: this.state.settings.quality === "low",
            animSpeed: this.state.settings.animSpeed,
          });
        }
        this.emit("settings_changed", { key, value, settings: { ...this.state.settings } });
      },
    });
  }

  dispose() {
    window.removeEventListener("resize", this._boundResize);
    window.removeEventListener("keydown", this._boundKeyDown);
    if (this._longPressTimer) clearTimeout(this._longPressTimer);
    this._clearPendingActions();
    this.hudSlots.clearAll();
    this.renderBridge.dispose();
    if (this.dom?.container) this.dom.container.replaceChildren();
    this.dom = null;
  }
}

```

### 8. `src/table-shell/styles/table-shell.css`

CSS

```css
.ts-shell { display: flex; flex-direction: column; min-height: 100dvh; background: #0e131a; color: #eef3f9; font-family: system-ui, -apple-system, sans-serif; }
.ts-shell :focus-visible { outline: 2px solid #7ab4ff; outline-offset: 2px; }

.ts-topbar { display: flex; justify-content: space-between; align-items: center; padding: max(8px, env(safe-area-inset-top)) 12px 8px; background: #151c27; border-bottom: 1px solid #283548; }
.ts-topbar-left, .ts-topbar-right { display: flex; align-items: center; gap: 8px; }
.ts-icon-btn { padding: 6px 10px; border-radius: 8px; border: 1px solid #394d69; background: #202c3e; color: inherit; cursor: pointer; }
.ts-net-pill { padding: 2px 8px; border-radius: 999px; background: #7a4b12; color: #ffe7bf; font-size: 12px; }
.ts-spec-pill { padding: 2px 8px; border-radius: 999px; background: #224a72; color: #d8ecff; font-size: 12px; }
.ts-net-banner { padding: 6px 12px; background: #5a2b16; color: #ffd9c7; font-size: 13px; }

.ts-main { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.ts-layer { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.ts-transition { animation: tsFade 0.24s ease; }
@keyframes tsFade { from { opacity: 0.55; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.ts-select { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
.ts-filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ts-search { padding: 8px 12px; border-radius: 8px; border: 1px solid #394d69; background: #0a0e14; color: inherit; min-width: 200px; }
.ts-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ts-chip { padding: 6px 12px; border-radius: 999px; border: 1px solid #394d69; background: #151c27; color: inherit; cursor: pointer; }
.ts-chip.is-active { background: #2b5ea8; border-color: #7ab4ff; }
.ts-chip:disabled { opacity: 0.38; cursor: not-allowed; }

.ts-select-body { display: grid; grid-template-columns: 1fr 340px; gap: 12px; }
.ts-showcase { display: grid; grid-template-columns: repeat(auto-fill, minmax(185px, 1fr)); gap: 10px; align-content: start; }
.ts-table-card { display: flex; flex-direction: column; gap: 6px; padding: 12px; border-radius: 12px; border: 1px solid #283548; background: #151c27; color: inherit; text-align: left; cursor: pointer; }
.ts-table-card.is-selected { border-color: #7ab4ff; box-shadow: 0 0 0 1px #7ab4ff; }
.ts-table-thumb { height: 64px; border-radius: 8px; display: grid; place-items: center; font-weight: 700; letter-spacing: 0.08em; background: linear-gradient(135deg, #1d2c40, #131c28); border: 1px solid #2d3e56; }
.ts-cat-card .ts-table-thumb, .ts-preview-stage.ts-cat-card { background: linear-gradient(135deg, #1b3b34, #122120); }

.ts-detail-panel, .ts-panel { padding: 14px; border-radius: 12px; background: #151c27; border: 1px solid #283548; display: flex; flex-direction: column; gap: 10px; }
.ts-preview-stage { height: 112px; border-radius: 10px; display: grid; place-items: center; border: 1px solid #354963; background: linear-gradient(135deg, #1d2f46, #111924); padding: 8px; text-align: center; }

.ts-gameplay { display: grid; grid-template-rows: auto auto 1fr auto auto; }
.ts-phase-bar, .ts-seats-strip { display: flex; gap: 10px; padding: 6px 12px; background: #111720; flex-wrap: wrap; align-items: center; }
.ts-seats-list { display: flex; gap: 8px; flex-wrap: wrap; }
.ts-seat { padding: 4px 10px; border-radius: 8px; background: #1a2433; font-size: 13px; border: 1px solid transparent; }
.ts-seat.is-turn { border-color: #7ab4ff; background: #1e314b; }
.ts-seat.is-self { border-left: 3px solid #4ad295; }

.ts-stage-wrap { position: relative; min-height: 340px; overflow: hidden; background: #090d12; }
.ts-stage-canvas { width: 100%; height: 100%; }
.ts-card-inspect { position: absolute; left: 50%; top: 14%; transform: translateX(-50%); z-index: 25; padding: 12px 16px; border-radius: 12px; background: rgba(12, 18, 28, 0.96); border: 1px solid #7ab4ff; max-width: min(320px, 86vw); font-size: 14px; }
.ts-drawer { position: absolute; top: 8px; right: 8px; width: 236px; max-height: 75%; background: rgba(14, 19, 26, 0.92); border: 1px solid #283548; border-radius: 10px; padding: 8px; transform: translateX(calc(100% - 54px)); transition: transform 0.2s ease; }
.ts-drawer.is-open { transform: translateX(0); }
.ts-log-list { list-style: none; padding: 0; margin: 8px 0 0; font-size: 12px; overflow: auto; max-height: 210px; }

.ts-guide-bar { padding: 6px 12px; font-size: 12px; color: #b9c8de; background: #10161e; border-top: 1px solid #202c3e; }
.ts-bottom-dock { padding: 8px 12px max(10px, env(safe-area-inset-bottom)); background: #151c27; border-top: 1px solid #283548; min-height: 64px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ts-mobile-dock { display: flex; gap: 8px; overflow-x: auto; flex: 1; }

.ts-mode { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.ts-mode-header { display: flex; align-items: center; gap: 12px; }
.ts-mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.ts-toggle, .ts-field { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.ts-toggle { flex-direction: row; align-items: center; gap: 8px; }
.ts-btn { padding: 10px 16px; border-radius: 8px; border: 1px solid #394d69; background: #202c3e; color: inherit; cursor: pointer; }
.ts-btn-primary { background: #2b5ea8; border-color: #7ab4ff; }

.ts-modal-backdrop, .ts-result-backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, 0.7); z-index: 60; padding: 16px; }
.ts-modal, .ts-result-card { width: min(460px, 100%); background: #151c27; border: 1px solid #394d69; border-radius: 14px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
.ts-tutorial-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
.ts-breakdown div { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #243246; }

@media (max-width: 768px) {
  .ts-select-body, .ts-mode-grid { grid-template-columns: 1fr; }
  .ts-stage-wrap { min-height: 56dvh; }
  .ts-drawer { width: min(250px, 82vw); }
  .ts-btn, .ts-chip, .ts-icon-btn { min-height: 44px; }
}

```