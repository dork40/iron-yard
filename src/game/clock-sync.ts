// NTP-style clock sync shared by Iron Yard online (client <-> game server) and classic duels (guest <-> host).
// Each sample: local send time c, remote clock s when answered, local receive time r. Offset estimate per sample is
// s - (c + rtt/2). Queueing delays make rtt (and the estimate) worse, never better, so we keep the 3 lowest-RTT samples
// of a sliding window and take the median of their offsets: robust to jitter spikes and a single asymmetric sample.
export type ClockSample = { rtt: number; offset: number };

export class ClockSync {
  private samples: ClockSample[] = [];
  /** remote = local + offset */
  offset = 0; rtt = 0; jitter = 0; count = 0;
  private window: number;
  constructor(window = 16) { this.window = window; }
  add(sentLocal: number, remote: number, recvLocal: number) {
    const rtt = recvLocal - sentLocal; if (!(rtt >= 0) || !Number.isFinite(remote)) return;
    this.samples.push({ rtt, offset: remote - (sentLocal + rtt / 2) }); if (this.samples.length > this.window) this.samples.shift();
    this.count++; const est = estimate(this.samples); this.offset = est.offset; this.rtt = est.rtt; this.jitter = est.jitter;
  }
  reset() { this.samples = []; this.offset = 0; this.rtt = 0; this.jitter = 0; this.count = 0; }
  get ready() { return this.count >= 3; }
  toRemote(local: number) { return local + this.offset; }
  toLocal(remote: number) { return remote - this.offset; }
}

export function estimate(samples: ClockSample[]): { offset: number; rtt: number; jitter: number } {
  if (!samples.length) return { offset: 0, rtt: 0, jitter: 0 };
  const byRtt = [...samples].sort((a, b) => a.rtt - b.rtt), best = byRtt.slice(0, Math.min(3, byRtt.length)); // the 3 least-queued samples
  const offs = best.map(s => s.offset).sort((a, b) => a - b), mid = offs.length >> 1;
  const offset = offs.length % 2 ? offs[mid] : (offs[mid - 1] + offs[mid]) / 2;
  const rtts = samples.map(s => s.rtt).sort((a, b) => a - b), rtt = rtts[rtts.length >> 1];
  const jitter = rtts.reduce((n, v) => n + Math.abs(v - rtt), 0) / rtts.length;
  return { offset, rtt, jitter };
}
