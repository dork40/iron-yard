// Time of the running match in ms, like performance.now(), but it stands still while the match is paused. Everything that
// happens in a match is timed with it: round, bomb, smokes, respawns, shots. Online matches never stop it, the server's go on.
let behind = 0, stoppedAt: number | undefined, waiting: { at: number; then: () => void }[] = [];
export const clock = {
  now: () => (stoppedAt ?? performance.now()) - behind,
  /** the time of a picture (requestAnimationFrame) in match time */
  at: (frame: number) => frame - behind,
  stop() { stoppedAt ??= performance.now(); },
  go() { if (stoppedAt !== undefined) behind += performance.now() - stoppedAt; stoppedAt = undefined; },
  /** like setTimeout in match time: it waits during a pause, and is dropped when the match is left */
  after(ms: number, then: () => void) { waiting.push({ at: clock.now() + ms, then }); },
  /** does what is due, once per picture */
  run() { const now = clock.now(), due = waiting.filter(w => w.at <= now); waiting = waiting.filter(w => w.at > now); for (const w of due) w.then(); },
  reset() { behind = 0; stoppedAt = undefined; waiting = []; },
};
