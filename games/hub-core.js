(function (root, factory) {
  const hub = factory();
  if (typeof module === 'object' && module.exports) module.exports = hub;
  else root.GameHub = hub;
})(globalThis, function () {
  'use strict';

  const version = 1;
  const modes = ['cpu', 'local', 'online'];
  const waiting = Object.freeze({ id: 'wait', name: '待機', min: 0, max: Infinity });

  function createCatalog(definitions) {
    const byId = new Map();
    const byHref = new Map();
    const games = definitions.map(definition => {
      const { id, href, seatsByMode, partyMode } = definition;
      if (!/^[a-z][a-z0-9]*$/.test(id) || href !== 'games/' + id + '.html' ||
          byId.has(id) || byHref.has(href)) throw new Error('Invalid or duplicate game: ' + id);
      const supported = Object.keys(seatsByMode || {});
      if (!supported.includes(partyMode) || supported.some(mode => !modes.includes(mode))) {
        throw new Error('Invalid mode: ' + id);
      }
      const seats = Object.fromEntries(supported.map(mode => {
        const roles = seatsByMode[mode];
        const ids = new Set();
        if (!roles.length) throw new Error('Missing seats: ' + id);
        return [mode, Object.freeze(roles.map(role => {
          if (!role.id || role.id === waiting.id || ids.has(role.id) ||
              !Number.isInteger(role.min) || !Number.isInteger(role.max) ||
              role.min < 0 || role.max < 1 || role.min > role.max) throw new Error('Invalid seat: ' + id);
          ids.add(role.id);
          return Object.freeze({ ...role });
        }))];
      }));
      const game = Object.freeze({ ...definition, modes: Object.freeze(supported),
        seatsByMode: Object.freeze(seats), spectatorPolicy: definition.publicSnapshot ? 'public' : 'disabled' });
      byId.set(id, game);
      byHref.set(href, game);
      return game;
    });
    return { games: Object.freeze(games), get: id => byId.get(id), byHref: href => byHref.get(href) };
  }

  function partyRoles(game) {
    const roles = [...game.seatsByMode[game.partyMode], waiting];
    if (game.spectatorPolicy === 'public') roles.push({ id: 'spec', name: '観戦', min: 0, max: Infinity });
    return roles;
  }

  function seatProblems(roles, members, assignments) {
    const counts = new Map();
    const problems = [];
    for (const { id } of members) {
      const role = assignments[id];
      counts.set(role, (counts.get(role) || 0) + 1);
    }
    if ([...counts.keys()].some(id => !roles.some(role => role.id === id))) {
      problems.push('役割が決まっていないメンバーがいます');
    }
    for (const role of roles) {
      const count = counts.get(role.id) || 0;
      if (count < role.min) problems.push(role.name + 'が' + (role.min - count) + '人足りません');
      if (count > role.max) problems.push(role.name + 'は' + role.max + '人までです');
    }
    return problems;
  }

  function createLaunch(game, { mode, launchId, seats, options = {} }) {
    const roles = game.seatsByMode[mode];
    if (!roles || typeof launchId !== 'string' || !launchId || !seats.length || seats.some(seat =>
      typeof seat.id !== 'string' || !seat.id || !['human', 'cpu'].includes(seat.actor) ||
      (seat.actor === 'cpu' && mode === 'online' && !game.onlineCpu)) ||
      new Set(seats.map(seat => seat.id)).size !== seats.length) throw new Error('Invalid launch');
    const assignments = Object.fromEntries(seats.map(seat => [seat.id, seat.role]));
    if (seatProblems(roles, seats, assignments).length) throw new Error('Invalid launch seats');
    return { gameId: game.id, mode, launchId, seats: seats.map(seat => ({ ...seat })), options: { ...options } };
  }

  function launchHasPlayer(launch, memberId) {
    return Boolean(launch && launch.config.seats.some(seat => seat.id === memberId && seat.actor === 'human'));
  }

  function acceptRoom(state, sender, message, game) {
    const launch = state.launch;
    return game.partyPolicy === 'legacy-room' && state.phase === 'playing' && launch && sender === launch.gameHost &&
      launchHasPlayer(launch, sender) && message.launchId === launch.id &&
      validRoomId(game.roomName || game.id, message.id);
  }

  function validRoomId(gameId, id) {
    const prefix = gameId + '-room-';
    return typeof id === 'string' && id.startsWith(prefix) && /^[A-Za-z0-9]{1,16}$/.test(id.slice(prefix.length));
  }

  function stateForMember(state, memberId) {
    const packet = { ...state, roles: { ...state.roles } };
    if (!state.launch || launchHasPlayer(state.launch, memberId)) return packet;
    return { ...packet, launch: { ...state.launch, code: null, admission: null } };
  }

  function acceptPublicSnapshot(state, sender, message, game) {
    const launch = state.launch;
    if (state.phase !== 'playing' || !launch || !game.publicSnapshot || launch.gameHost !== sender ||
        !launchHasPlayer(launch, sender) || message.launchId !== launch.id ||
        !Number.isSafeInteger(message.sequence) || message.sequence < 1 ||
        (launch.publicView && message.sequence <= launch.publicView.sequence)) return null;
    const view = game.publicSnapshot(message.view);
    return view && { sequence: message.sequence, view };
  }

  function frameMessage(launchId, message) {
    return { ...message, __gh: true, protocolVersion: version, launchId };
  }

  function isFrameMessage(event, source, origin, launchId, types) {
    const data = event.data;
    return Boolean(source && event.source === source && event.origin === origin && data &&
      data.__gh === true && data.protocolVersion === version && data.launchId === launchId &&
      types.includes(data.type));
  }

  // 描画側が使うセッション。ドライバーが対局状態と受信者別ビューを管理する。
  function createSession(driver) {
    const listeners = new Set();
    let disposed = false;
    let view = driver.getView();
    const unsubscribe = driver.subscribe(next => {
      if (disposed) return;
      view = next;
      for (const listener of listeners) listener(view);
    });
    return {
      getView: () => view,
      dispatch(action) {
        return disposed ? { ok: false, reason: 'disposed' } : driver.dispatch(action);
      },
      subscribe(listener) {
        if (disposed) return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        listeners.clear();
        try { unsubscribe(); } finally { driver.dispose(); }
      }
    };
  }

  return { version, createCatalog, partyRoles, seatProblems, createLaunch, launchHasPlayer,
    acceptRoom, acceptPublicSnapshot, stateForMember, frameMessage, isFrameMessage, createSession };
});

