// Token Ledger entrypoint: reads the sealed snapshot, builds the ranked
// board with dashboard/model.js (the same code the judge reads in the
// dossier), writes board.json, copies dashboard/ and screenshots/ to the
// output, packs the browser data, and writes dossier.json.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { classifyAll, comparablePeers, fitValue, fitOdds, rangeTest,
  buildBoard, checkBoard, farmStepsText, setAsideReason } from './dashboard/model.js';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const input = arg('--input', '/input/snapshot.json');
const output = process.env.MAKEFUN_OUTPUT_DIR ?? arg('--output', '/output');

const snapshot = JSON.parse(readFileSync(input, 'utf8'));
const asOf = Date.parse(snapshot.as_of + 'T00:00:00Z');
for (const p of snapshot.protocols) {
  p.ageDays = p.listed_at
    ? Math.round((asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000)
    : null;
  p.nChains = p.chains.length;
}
// Round inputs exactly as the packed browser data does, so the page refits
// both models and recomputes this board to the dollar.
for (const p of snapshot.protocols) {
  if (p.change_7d != null) p.change_7d = Math.round(p.change_7d * 10) / 10;
  if (p.mcap_usd > 0) p.mcap_usd = Math.round(p.mcap_usd / 10000) * 10000;
}
const lanes = classifyAll(snapshot.protocols, snapshot.watchlist);
const peers = comparablePeers(lanes.priced);
const fit = fitValue(peers);
const dated = snapshot.protocols.filter((p: any) => p.ageDays != null)
  .map((p: any) => ({ ...p, token: !!(p.gecko_id || p.symbol) }));
const oddsFit = fitOdds(dated);
const range = rangeTest(peers);
const rows = buildBoard(lanes, fit, oddsFit, range.bands);
const check = checkBoard(rows, snapshot.watchlist, null);
if (!check.watchCovered || !check.ranksOk || !check.neverRise) {
  throw new Error('board self-check failed: ' + JSON.stringify(check));
}

mkdirSync(join(output, 'dashboard'), { recursive: true });
mkdirSync(join(output, 'screenshots'), { recursive: true });
cpSync(join(here, 'dashboard'), join(output, 'dashboard'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(output, 'screenshots'), { recursive: true });
}

const board = {
  title: 'The Pre-Token Ledger',
  snapshot_as_of: snapshot.as_of,
  formula: 'implied = launchValue(fitValue(comparablePeers)) x oddsFor(fitOdds(age, 7d growth))',
  ledger: { total: snapshot.protocols.length, ranked: lanes.ranked.length,
    priced_peers: lanes.priced.length, token_no_cap: lanes.noCap.length,
    set_aside: lanes.aside.length, watchlist: snapshot.watchlist.length },
  rows: rows.map(r => ({
    slug: r.slug, name: r.name, rank: r.rank,
    implied_value_usd: r.implied,
    launch_value_usd: Math.round(r.launch), token_odds: +r.odds.toFixed(4),
    range_p25_p75_usd: [r.lo, r.hi], tvl_usd: r.tvl_usd,
    change_7d_pct: r.change_7d, category: r.category, chains: r.chains,
    watchlist: !!r.watch, farm_verdict: r.farm.verdict,
    farm_net_per_hour_usd: +r.farm.perHour.toFixed(2),
    farm_steps: farmStepsText(r, r.farm),
  })),
};
writeFileSync(join(output, 'board.json'), JSON.stringify(board, null, 1));

// Browser data, packed so dashboard source stays under the 64 KB dossier
// text cap: ranked rows and priced peers as delimited lines, dated protocols
// for the odds test as base-36 triples. The page refits both models itself.
const cats = [...new Set(snapshot.protocols.map((p: any) => p.category ?? 'None'))].sort();
const catIdx = (c: string | null) => cats.indexOf(c ?? 'None');
const chg10 = (p: any) => p.change_7d == null ? ''
  : Math.max(-300, Math.min(300, Math.round(p.change_7d * 10)));
const flag = (r: any) => r.watch ? 'W' : r.tvl_usd >= snapshot.floor_usd ? 'O' : 'E';
const rankedPacked = rows.map(r => [r.name, catIdx(r.category), r.chains[0],
  r.chains.length, Math.round(r.tvl_usd / 10000), chg10(r), r.ageDays ?? '',
  flag(r), r.slug].join('|')).join(';');
const peersPacked = peers.map((p: any) => [p.name, catIdx(p.category),
  Math.round(p.tvl_usd / 10000), Math.round(p.mcap_usd / 10000), chg10(p),
  p.ageDays ?? '', p.nChains].join('|')).join(';');
const datedPacked = dated.map((p: any) =>
  [p.ageDays.toString(36), (chg10(p) === '' ? 400 : (chg10(p) as number) + 400).toString(36),
   p.token ? 1 : 0].join(',')).join(';');
const asideCounts: Record<string, number> = {};
for (const p of lanes.aside) {
  const reason = setAsideReason(p) ?? 'other';
  asideCounts[reason] = (asideCounts[reason] ?? 0) + 1;
}
const data = {
  asOf: snapshot.as_of, floor: snapshot.floor_usd, cats,
  ledger: { total: snapshot.protocols.length, ranked: lanes.ranked.length,
    watch: snapshot.watchlist.length,
    offList: rows.filter(r => flag(r) === 'O').length,
    early: rows.filter(r => flag(r) === 'E').length,
    priced: lanes.priced.length, comparable: peers.length,
    noCap: lanes.noCap.length, aside: lanes.aside.length, asideCounts },
  boardTotal: check.sum, rankedPacked, peersPacked, datedPacked,
};
writeFileSync(join(output, 'dashboard', 'data.js'),
  'window.LEDGER_DATA=' + JSON.stringify(data) + ';\n');

const dossier = buildDossier(output, { text_max_bytes: 65536 });
writeFileSync(join(output, 'dossier.json'), dossier);
console.log(JSON.stringify({ rows: rows.length, total: check.sum,
  watch: snapshot.watchlist.length, dossierBytes: dossier.length }));
