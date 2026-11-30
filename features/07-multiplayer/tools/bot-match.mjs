// A headless bot match for feature 07: N scripted players (default 4) play the whole course against a running
// server and the final scoreboards are compared across every client.
// Usage: node features/07-multiplayer/tools/bot-match.mjs <port> [--bots 4] [--lag 150]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBot } from './bot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const port = process.argv[2] || 9001;
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const N = +arg('bots', 4), lag = +arg('lag', 0);
const url = `ws://localhost:${port}/ws`;

const bots = Array.from({ length: N }, (_, i) => createBot({ url, name: `Bot ${i + 1}`, root: ROOT, lagMs: lag }));
await Promise.all(bots.map((b) => b.ready));
const party = await bots[0].createParty();
for (const b of bots.slice(1)) { await b.joinParty(party.party.id); b.setReady(); }
await new Promise((r) => setTimeout(r, 300 + lag * 2));
bots[0].start();
const t0 = Date.now();
await Promise.all(bots.map((b) => b.waitFor((m) => m.t === 'g_event' && m.type === 'final', 400000)));
const secs = ((Date.now() - t0) / 1000).toFixed(1);
await new Promise((r) => setTimeout(r, 300 + lag * 2));
const finals = bots.map((b) => JSON.stringify(b.events.find((e) => e.type === 'final').board));
const same = finals.every((f) => f === finals[0]);
const board = JSON.parse(finals[0]);
console.log(`match done in ${secs} s, ${N} bots, lag ${lag} ms: boards identical on every client: ${same}`);
for (const r of board.rows) console.log(`  ${r.name.padEnd(7)} ${r.holes.map((h) => (h ? `${h.strokes}${h.penalty ? 'P' : ''}(${h.pts})` : '-')).join('  ')}  total ${r.total}`);
console.log(`  shots ${bots.map((b) => b.shots).join(',')} · rejects ${bots.map((b) => b.rejects.length).join(',')} · bumps ${bots[0].events.filter((e) => e.type === 'bump').length}`);
for (const b of bots) b.close();
process.exit(same ? 0 : 1);
