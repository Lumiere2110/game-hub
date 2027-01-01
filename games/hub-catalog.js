(function () {
  'use strict';

  const player = (min, max, note) => [{ id: 'play', name: 'プレイヤー', min, max, note }];
  const duel = (first = 'プレイヤー1', second = 'プレイヤー2') => [
    { id: 'p0', name: first, min: 1, max: 1 },
    { id: 'p1', name: second, min: 1, max: 1 }
  ];
  const cpuDuel = (first, second, local = true) => ({
    cpu: duel(first, second), ...(local ? { local: duel(first, second) } : {}), online: duel(first, second)
  });
  const localOnline = (min, max) => ({ local: player(min, max), online: player(min, max) });
  const cpuOnline = (max, min = 2) => ({ cpu: player(2, max), online: player(min, max) });
  const definitions = {
    breakout: { local: player(1, 99, '各自で遊ぶ') },
    othello: cpuDuel('黒（先手）', '白（後手）'),
    yabu: localOnline(3, 5),
    chess: cpuDuel('白（先手）', '黒（後手）'),
    shogi: cpuDuel('先手', '後手'),
    go: cpuDuel('黒（先手）', '白（後手）'),
    gomoku: cpuDuel('黒（先手）', '白（後手）'),
    tetris: cpuDuel(),
    puyo: cpuDuel(),
    gungi: cpuDuel('先手', '後手'),
    gishinanki: cpuDuel(),
    ludo: localOnline(2, 4),
    codenames: localOnline(4, 12),
    daifugo: cpuOnline(6),
    speed: cpuDuel(undefined, undefined, false),
    sevens: cpuOnline(6),
    coyote: cpuOnline(8),
    insider: localOnline(3, 8),
    blackjack: { local: player(1, 1), online: player(2, 5) },
    uno: cpuOnline(6),
    janken: cpuOnline(6),
    wordwolf: localOnline(3, 8),
    katakanashi: localOnline(2, 8),
    kaguya: localOnline(2, 8),
    aiue: localOnline(2, 5),
    nabla: cpuDuel(),
    umigame: localOnline(2, 10),
    tangotantei: localOnline(4, 12),
    zeninicchi: localOnline(2, 10),
    ito: localOnline(2, 10)
  };
  const onlineCpu = new Set(['coyote', 'daifugo', 'janken', 'ludo', 'sevens', 'uno']);

  const boardGames = new Set(['gomoku', 'go', 'chess', 'shogi', 'gungi']);
  const realtimeGames = new Set(['ludo', 'speed', 'puyo', 'tetris']);
  const partyGames = new Set(['zeninicchi', 'ito', 'aiue']);

  function othelloPublicSnapshot(view) {
    if (!view || ![1, 2].includes(view.turn) || !Array.isArray(view.board) ||
        view.board.length !== 8 || ![...view.board].every(row => Array.isArray(row) && row.length === 8 &&
          [...row].every(value => [0, 1, 2].includes(value)))) return null;
    return { board: view.board.map(row => row.slice()), turn: view.turn };
  }

  GameHub.registerCatalog = cards => GameHub.createCatalog(cards.map(card => {
    const id = card.href.slice('games/'.length, -'.html'.length);
    return { ...card, id, seatsByMode: definitions[id], partyMode: id === 'breakout' ? 'local' : 'online',
      partyPolicy: id === 'breakout' ? 'independent' : 'legacy-room', onlineCpu: onlineCpu.has(id),
      ...(realtimeGames.has(id) || partyGames.has(id) ? { roomName: id + '2' } : {}),
      ...(id === 'othello' ? { roomName: 'othello3', publicSnapshot: othelloPublicSnapshot } : {}),
      ...(boardGames.has(id) ? { roomName: id + '2', publicSnapshot: BoardPublic[id] } : {}),
      ...(id === 'uno' ? { roomName: 'uno3', publicSnapshot: UnoPublic.validate } : {}),
      ...(id === 'daifugo' || id === 'sevens' ?
        { roomName: id + '3', publicSnapshot: ClassicCardPublic[id].validate } : {}) };
  }));
})();

