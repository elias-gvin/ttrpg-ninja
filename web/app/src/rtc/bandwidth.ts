export type Priority = 'call' | 'recording' | 'proportional';
export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'proportional', label: 'Balanced' },
  { id: 'call', label: 'Call' },
  { id: 'recording', label: 'Recording' },
];
export const priority = (p: unknown): Priority => p === 'call' || p === 'recording' ? p : 'proportional';
/** The total upload budgets a device can choose, in kbps. */
export const UPLOAD_CHOICES = [1000, 2500, 5000, 10000];
/** The budget this device chose, or null: no budget, and the browser adapts each connection by itself. */
export const upload = (v: unknown): number | null => UPLOAD_CHOICES.includes(v as number) ? v as number : null;

interface Demand { kbps: number; recording: boolean }

/** Divide the available video budget after reserving audio. Prefer one group
 * with a 3:1 weight. Redistribute unused capacity once a group is satisfied. */
export function allocate(demand: Demand[], budget: number, policy: Priority): number[] {
  const sums = [0, 0];
  for (const d of demand) sums[Number(d.recording)] += d.kbps;
  const [call, obs] = sums;
  if (budget >= call + obs) return demand.map(d => d.kbps);
  const a = call * (policy === 'call' ? 3 : 1);
  const b = obs * (policy === 'recording' ? 3 : 1);
  const first = Math.max(budget - obs, Math.min(call, budget * a / (a + b)));
  return demand.map(d => Math.floor(d.kbps * (d.recording ? (budget - first) / obs : first / call)));
}

/** Back off after two bad samples, recover slowly after three good samples.
 * These are operating limits. They do not measure the speed of the uplink.
 * The budget is shared by every viewer, so only trouble on most connections counts:
 * that points at this device's uplink. One slow viewer is left to the browser, which
 * already adapts each connection on its own. */
export class UploadBudget {
  private bad = 0;
  private good = 0;
  private sampling = false;
  current: number;
  constructor(readonly limit: number) { this.current = limit; }
  get reduced() { return this.current < this.limit; }
  sample(strained: boolean) {
    this.bad = strained ? this.bad + 1 : 0;
    this.good = strained ? 0 : this.good + 1;
    if (this.bad >= 2) {
      this.current = Math.max(300, Math.floor(this.current * 0.75));
      this.bad = 0;
    } else if (this.good >= 3) {
      this.current = Math.min(this.limit, this.current + Math.ceil(this.limit / 20));
      this.good = 0;
    }
  }
  async observe(pcs: RTCPeerConnection[]) {
    if (this.sampling || !pcs.length) return;
    this.sampling = true;
    try {
      // A connection that carries no media to a viewer has no receiver report and no vote.
      const votes = (await Promise.allSettled(pcs.map(async pc => {
        let strained: boolean | undefined;
        (await pc.getStats()).forEach(s => {
          if (s.type === 'remote-inbound-rtp') strained ||= s.fractionLost > 0.05 || s.roundTripTime > 0.45;
        });
        return strained;
      }))).flatMap(r => r.status === 'fulfilled' && r.value !== undefined ? [r.value] : []);
      if (votes.length) this.sample(votes.filter(Boolean).length * 2 > votes.length);
    } finally { this.sampling = false; }
  }
}
