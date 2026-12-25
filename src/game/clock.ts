// Time of the running match in ms, like performance.now(), but it stands still while the match is paused. Everything that
// happens in a match is timed with it: round, bomb, smokes, respawns, shots. Online matches never stop it, the server's go on.
let behind = 0, stoppedAt: number | undefined;
export const clock = {
  now: () => (stoppedAt ?? performance.now()) - behind,
  /** the time of a picture (requestAnimationFrame) in match time */
  at: (frame: number) => frame - behind,
  stop() { stoppedAt ??= performance.now(); },
  go() { if (stoppedAt !== undefined) behind += performance.now() - stoppedAt; stoppedAt = undefined; },
  reset() { behind = 0; stoppedAt = undefined; },
};
