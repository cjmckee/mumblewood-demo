// Browser check of the play log (src/playlog.ts), build first: play a few days through the UI's own command path,
// export the log, replay it in Node (tools/playlog.ts) and check it lands exactly where the browser was; then reload,
// resume and check the log carries on and still replays.
//   node build.mjs && node tools/playlog-check.mjs        (CHROMIUM_PATH or UI_URL as for the other browser checks)
// It serves dist/ over HTTP itself unless UI_URL is given: Chromium can drop a file:// page's storage on reload, which
// looks exactly like a lost save.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 420, height: 860 } });
await ctx.addInitScript(() => { try { const k = 'mumblewood.profile.v2'; const p = JSON.parse(localStorage.getItem(k) || '{"runs":[],"unlocks":[]}'); p.noTour = true; localStorage.setItem(k, JSON.stringify(p)); } catch {} });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
let server = null;
let url = process.env.UI_URL || process.env.GAME_URL;
if (!url) {
  const root = resolve('dist');
  server = createServer((req, res) => {
    const f = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }).end(readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/site/index.html`;
}
await p.goto(url); await p.waitForFunction(() => window.__game?.world, null, { timeout: 20000 });

// a player: answers every card with its first option, welcomes newcomers, names the colony, at top speed
const playUntil = async (hour) => {
  await p.evaluate(() => window.__game.setSpeed(3));
  for (let i = 0; i < 400; i++) {
    const h = await p.evaluate(() => {
      const g = window.__game, w = g.world;
      for (const c of w.colonists) if (c.settling) g.ui.send({ type: 'settle', colonist: c.id });
      if (!w.named && (w.charter || w.chartersDone.length)) g.ui.send({ type: 'name', name: 'Logtown' });
      if (w.decisions.length) g.ui.send({ type: 'resolve', option: 0 });
      g.ui.render(true);
      return w.hour;
    });
    if (h >= hour) break;
    await p.waitForTimeout(250);
  }
  await p.evaluate(() => window.__game.setSpeed(0));
};
const exportLog = async (name) => {
  const logs = await p.evaluate(() => window.__game.playlogs());
  mkdirSync('dist/playlog-check', { recursive: true });
  const file = `dist/playlog-check/${name}.json`;
  writeFileSync(file, JSON.stringify(logs));
  return { logs, file };
};
const replays = (file) => { try { return execFileSync(process.execPath, ['--import', 'tsx', 'tools/playlog.ts', 'replay', file], { encoding: 'utf8' }); } catch (e) { return String(e.stdout ?? e); } };

await playUntil(24 * 3.2);
const first = await exportLog('first');
const log = first.logs[first.logs.length - 1];
const world1 = await p.evaluate(() => ({ seed: window.__game.world.seed, hour: window.__game.world.hour, rng: window.__game.world.rngState, decisions: window.__game.world.decisions.length }));
ok(log && log.seed === world1.seed, `the log is for this run (seed ${world1.seed})`);
const cmds = log.entries.filter(e => e.c);
// newcomers no longer wait on a card to settle in (docs/core-game.md), so any second kind of command will do
ok(cmds.some(e => e.c.type === 'resolve') && cmds.some(e => e.c.type !== 'resolve'), `it records commands (${cmds.length}: ${[...new Set(cmds.map(e => e.c.type))].join(', ')})`);
ok(log.entries.some(e => e.s === 3) && log.entries.some(e => e.s === 0), 'it records speed changes');
ok(log.entries.every((e, i, a) => i === 0 || (e.t >= a[i - 1].t && e.h >= a[i - 1].h)), 'game hours and real seconds never go backwards');
// replay to the last command, then compare with the browser's world at that point: the replay tool replays to the last
// entry, which is the speed change to 0 the moment play stopped
const out1 = replays(first.file);
ok(/: ok/.test(out1), `the log replays in Node: ${out1.trim()}`);
const lastH = log.entries[log.entries.length - 1].h;
ok(Math.abs(lastH - world1.hour) < 1e-9, `the log ends at the browser's hour (${lastH.toFixed(2)})`);
ok(out1.includes(`rng ${world1.rng})`), `the replayed world matches the browser's exactly (rng ${world1.rng})`);

// reload: the run resumes from its save and the log carries on
const savedBefore = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('mumblewood.save.v1') ?? 'null'); return s ? `hour ${s.world.hour.toFixed(2)} seed ${s.world.seed}` : 'none'; });
await p.reload(); await p.waitForFunction(() => window.__game?.world, null, { timeout: 20000 });
const afterReload = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('mumblewood.save.v1') ?? 'null'); return `save ${s ? `hour ${s.world.hour.toFixed(2)} seed ${s.world.seed} status ${s.world.status} v ${s.v}` : 'none'}, world seed ${window.__game.world.seed}, resumeOpen ${window.__game.ui.resumeOpen}`; });
await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /continue|resume/i.test(x.textContent || '')); b?.click(); });
await p.waitForTimeout(300);
await playUntil(24 * 4.2);
const second = await exportLog('second');
const log2 = second.logs[second.logs.length - 1];
ok(log2.seed === world1.seed && log2.entries.some(e => e.ev === 'resume'), `after a reload the same log carries on, marked as resumed (seed ${log2.seed} vs ${world1.seed}, events ${log2.entries.filter(e => e.ev).map(e => e.ev).join(',') || 'none'}, ${second.logs.length} logs, saved before reload: ${savedBefore}; after reload: ${afterReload})`);
const out2 = replays(second.file);
ok(/: ok/.test(out2), `the resumed log still replays: ${out2.trim()}`);
const world2 = await p.evaluate(() => window.__game.world.rngState);
ok(out2.includes(`rng ${world2})`), `and still matches the browser's world exactly (rng ${world2})`);
ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join('; ') : ''}`);
await browser.close();
server?.close();
console.log(failed ? `${failed} play log checks failed` : 'play log checks passed');
process.exit(failed ? 1 : 0);
