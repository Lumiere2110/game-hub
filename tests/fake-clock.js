// 手で進める時計。setTimeout などの代わりに使い、待たずに何分分でも動かす。
export function createClock() {
  let now = 0, number = 0;
  const jobs = new Map();
  const add = (fn, ms, every) => { jobs.set(++number, { at: now + ms, order: number, fn, every }); return number; };
  return {
    get now() { return now; },
    timers: {
      setTimeout: (fn, ms = 0) => add(fn, ms, null),
      setInterval: (fn, ms) => add(fn, ms, ms),
      clearTimeout: id => { jobs.delete(id); },
      clearInterval: id => { jobs.delete(id); }
    },
    // ms だけ進める。その間に予約の時刻が来た処理を、早い順に動かす
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...jobs].filter(([, j]) => j.at <= end).sort(([, a], [, b]) => a.at - b.at || a.order - b.order)[0];
        if (!due) break;
        const [id, job] = due;
        now = job.at;
        if (job.every === null) jobs.delete(id);
        else { job.at += job.every; job.order = ++number; }
        job.fn();
      }
      now = end;
    }
  };
}
// fn の間だけ、本物の setTimeout と乱数を差し替える
export function withClock(clock, random, fn) {
  const saved = { random: Math.random };
  for (const name of Object.keys(clock.timers)) { saved[name] = globalThis[name]; globalThis[name] = clock.timers[name]; }
  Math.random = random;
  try { return fn(); } finally {
    Math.random = saved.random;
    for (const name of Object.keys(clock.timers)) globalThis[name] = saved[name];
  }
}
