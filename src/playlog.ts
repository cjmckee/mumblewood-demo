// The play log: a run as its seed and every command the player sent, with the game hour it was sent at and the real
// time. The world changes only through commands, so the log replays the run exactly (tools/playlog.ts), and it records
// how a person actually plays: how often they look in, what they touch, how fast they run the clock, where they pause.
// That is what the bot personas (tools/personas.ts) are calibrated against. Kept in this browser; nothing is sent anywhere.
import type { Command, World } from './sim/world';

export interface LogEntry {
  /** game hour when it happened (world.hour, exact: replay ticks up to it) */
  h: number;
  /** real seconds since the log began, counting only time the page was open */
  t: number;
  /** a command, and whether the game accepted it */
  c?: Command; ok?: boolean;
  /** the speed setting from here on (0 paused) */
  s?: number;
  /** page and run events: resumed from a save, the tab hidden or shown, the run ended */
  ev?: 'resume' | 'hidden' | 'visible' | 'end';
  /** at 'end': the final state, so a replay can check itself */
  end?: { status: string; hour: number; rng: number; charters: string[] };
}
export interface PlayLog { v: 1; seed: number; startedAt: string; entries: LogEntry[] }

const KEY = 'mumblewood.playlog.v1', ARCHIVE = 'mumblewood.playlogs.v1', KEEP = 8;
const read = <T>(k: string): T | null => { try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) as T : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or unavailable */ } };

export class PlayLogger {
  log: PlayLog;
  /** when the clock last started (null while the tab is hidden), and the seconds counted before that */
  private t0: number | null = performance.now();
  private offset = 0;
  private dirty = false;
  constructor(w: World, resumed: boolean) {
    const prev = read<PlayLog>(KEY);
    if (resumed && prev?.v === 1 && prev.seed === w.seed) {
      // the save can be a moment older than the log: drop anything after it, which the world never saw
      prev.entries = prev.entries.filter(e => e.h <= w.hour);
      this.log = prev;
      this.offset = prev.entries.length ? prev.entries[prev.entries.length - 1].t : 0;
      this.push({ h: w.hour, ev: 'resume' });
    } else this.log = { v: 1, seed: w.seed, startedAt: new Date().toISOString(), entries: [] };
  }
  private now() { return +(this.offset + (this.t0 == null ? 0 : (performance.now() - this.t0) / 1000)).toFixed(1); }
  private push(e: Omit<LogEntry, 't'>) { this.log.entries.push({ ...e, t: this.now() }); this.dirty = true; }
  command(hourBefore: number, c: Command, ok: boolean) { this.push({ h: hourBefore, c, ok }); }
  speed(w: World, s: number) { this.push({ h: w.hour, s }); }
  /** time with the tab hidden doesn't count */
  event(w: World, ev: 'hidden' | 'visible') {
    if (ev === 'hidden' && this.t0 != null) { this.push({ h: w.hour, ev }); this.offset = this.now(); this.t0 = null; this.flush(); }
    if (ev === 'visible' && this.t0 == null) { this.t0 = performance.now(); this.push({ h: w.hour, ev }); }
  }
  /** the run is over: archive the log with its final state and start no new one until the next run */
  end(w: World) {
    if (this.log.entries.some(e => e.ev === 'end')) return;
    this.push({ h: w.hour, ev: 'end', end: { status: w.status, hour: w.hour, rng: w.rngState, charters: [...w.chartersDone] } });
    const all = (read<PlayLog[]>(ARCHIVE) ?? []).filter(l => l.seed !== this.log.seed || l.startedAt !== this.log.startedAt);
    write(ARCHIVE, [...all, this.log].slice(-KEEP));
    this.flush();
  }
  flush() { if (this.dirty) { write(KEY, this.log); this.dirty = false; } }
}

/** every log kept in this browser: finished runs, then the one under way */
export function allPlayLogs(): PlayLog[] {
  const cur = read<PlayLog>(KEY), arch = read<PlayLog[]>(ARCHIVE) ?? [];
  return [...arch, ...(cur && !arch.some(l => l.seed === cur.seed && l.startedAt === cur.startedAt) ? [cur] : [])];
}
