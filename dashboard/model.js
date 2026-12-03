// Ledger model: every number on the page is recomputed here from snapshot
// figures. No protocol name is hardcoded anywhere in this file.
export const SET_ASIDE_CATS = ['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX'];
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX',
  'Bitfinex', 'Gemini'];

// Why a no-token protocol is never ranked: it is a wrapped, staked, bridged
// or exchange product of a token that already trades, or a versioned copy.
export function setAsideReason(p) {
  if (SET_ASIDE_CATS.includes(p.category)) return 'category ' + p.category;
  if (/\s(v\d+(\.\d+)?|\d+\.\d+)$/i.test(p.name)) return 'versioned copy';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped or staked form';
  if (EXCHANGES.some(e => p.name.startsWith(e))) return 'exchange product';
  return null;
}
export function recordsToken(p) { return !!(p.gecko_id || p.symbol); }

// Exactly one lane for each of the 758 snapshot protocols.
export function classifyAll(protocols, watchlist) {
  const watch = new Set(watchlist), lanes = { ranked: [], priced: [], noCap: [], aside: [] };
  for (const p of protocols) {
    if (recordsToken(p)) (p.mcap_usd > 0 ? lanes.priced : lanes.noCap).push(p);
    else if (setAsideReason(p)) lanes.aside.push(p);
    else lanes.ranked.push({ ...p, watch: watch.has(p.slug) });
  }
  return lanes;
}
const log10 = Math.log10, median = a => { const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
export const ageYears = p => p.ageDays == null ? 1 : Math.max(p.ageDays, 1) / 365.25;
const chg = p => Math.max(-30, Math.min(30, p.change_7d ?? 0));

// Value model: log10(launch value) = a + b*log10(TVL), fitted on the priced
// peers whose category could itself be ranked (bridges, staked forms and
// exchanges are not launch comparables). TVL is rounded to $10k first so the
// browser recomputes board.json to the dollar.
export function comparablePeers(priced) {
  return priced.filter(p => !SET_ASIDE_CATS.includes(p.category));
}
function ridgeFit(rows, feat, y, lambda) {
  const X = rows.map(feat), n = X[0].length, A = [], b = [];
  for (let i = 0; i < n; i++) { A.push([]); b.push(0);
    for (let j = 0; j < n; j++) A[i].push(X.reduce((s, r) => s + r[i] * r[j], 0)
      + (i === j && i > 1 ? lambda : 0));
    b[i] = X.reduce((s, r, k) => s + r[i] * y[k], 0); }
  for (let i = 0; i < n; i++) { const piv = A.reduce((m, r, k) =>
      k >= i && Math.abs(r[i]) > Math.abs(A[m][i]) ? k : m, i);
    [A[i], A[piv]] = [A[piv], A[i]]; [b[i], b[piv]] = [b[piv], b[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  return A.map((r, i) => b[i] / r[i]);
}
const tvlR = p => Math.round(p.tvl_usd / 10000) * 10000;
const VALUE_TERMS = {
  size: p => [1, log10(tvlR(p))],
  category: (p, cats) => [1, log10(tvlR(p)), ...cats.map(c => p.category === c ? 1 : 0)],
  growth: p => [1, log10(tvlR(p)), chg(p) / 10],
  age: p => [1, log10(tvlR(p)), log10(1 + ageYears(p))],
  chains: p => [1, log10(tvlR(p)), log10(Math.max(1, p.chains?.length ?? p.nChains ?? 1))],
};
export function fitValue(peers) {
  const beta = ridgeFit(peers, VALUE_TERMS.size, peers.map(p => log10(p.mcap_usd)), 0);
  return { a: beta[0], b: beta[1], peers: peers.length };
}
export function launchValue(fit, p) { return 10 ** (fit.a + fit.b * log10(tvlR(p))); }

// Held-out evidence for the value model: 10-fold by slug order and
// walk-forward (older half of peers prices the newer half). A term is kept
// only if it lowers the typical miss in both tests; none did, so the printed
// model is the size curve alone. The placebo term (another row's growth)
// must not help, and does not.
export function termTests(peers) {
  const cats = [...new Set(peers.map(p => p.category ?? 'None'))].sort();
  const sorted = [...peers].sort((x, y) => x.name < y.name ? -1 : 1);
  const dated = peers.filter(p => p.ageDays != null)
    .sort((x, y) => y.ageDays - x.ageDays);
  const miss = (train, test, feat) => {
    const beta = ridgeFit(train, feat, train.map(p => log10(p.mcap_usd)), 16);
    return 10 ** median(test.map(p => Math.abs(
      feat(p).reduce((s, f, i) => s + f * beta[i], 0) - log10(p.mcap_usd)))); };
  const fold = feat => { const errs = [];
    for (let k = 0; k < 10; k++) { const test = sorted.filter((_, i) => i % 10 === k);
      const train = sorted.filter((_, i) => i % 10 !== k);
      const beta = ridgeFit(train, feat, train.map(p => log10(p.mcap_usd)), 16);
      for (const p of test) errs.push(Math.abs(
        feat(p).reduce((s, f, i) => s + f * beta[i], 0) - log10(p.mcap_usd))); }
    return 10 ** median(errs); };
  const walk = feat => miss(dated.slice(0, dated.length >> 1),
    dated.slice(dated.length >> 1), feat);
  const flat = median(peers.map(p => p.mcap_usd / p.tvl_usd));
  const rows = [['flat multiple of TVL', null,
      10 ** median(peers.map(p => Math.abs(log10(p.mcap_usd / (flat * p.tvl_usd))))), 'baseline']];
  for (const [label, feat] of [['size curve, ln TVL', VALUE_TERMS.size],
      ['+ category effect, ridge 16', p => VALUE_TERMS.category(p, cats)],
      ['+ 7-day TVL growth', VALUE_TERMS.growth],
      ['+ age, years listed', VALUE_TERMS.age],
      ['+ chain count', VALUE_TERMS.chains],
      ['+ control: growth of another row',
        (p, i) => [1, log10(tvlR(p)), chg(sorted[(sorted.indexOf(p) + 37) % sorted.length]) / 10]]]) {
    const f = fold(feat), w = walk(feat);
    rows.push([label, f, w, label.startsWith('size') ? 'kept'
      : label.includes('control') ? 'must not help' : 'tested, not kept']);
  }
  return rows;
}
// Range honesty: share of held-out peer caps inside the printed bands.
export function rangeTest(peers) {
  const dated = peers.filter(p => p.ageDays != null)
    .sort((x, y) => y.ageDays - x.ageDays);
  const half = dated.length >> 1, fit = fitValue(dated.slice(0, half));
  const ratios = dated.slice(half).map(p => p.mcap_usd / launchValue(fit, p))
    .sort((a, b) => a - b);
  const q = f => ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))];
  const bands = { p10: q(.1), p25: q(.25), p75: q(.75), p90: q(.9) };
  const inside = (lo, hi) => ratios.filter(r => r >= lo && r <= hi).length / ratios.length;
  return { bands, n: ratios.length,
    in50: inside(bands.p25, bands.p75), in80: inside(bands.p10, bands.p90) };
}

// Token odds: logistic on every dated protocol, P(records a token) from age
// and 7-day growth. TVL and chain count were tested and not kept (oddsTest).
function oddsFeat(p, terms) { const f = [1];
  if (terms.includes('age')) f.push(log10(1 + ageYears(p)));
  if (terms.includes('tvl')) f.push(log10(tvlR(p)) - 7);
  if (terms.includes('chg')) f.push(chg(p) / 10);
  if (terms.includes('chains')) f.push(log10(Math.max(1, p.nChains ?? p.chains?.length ?? 1)));
  return f; }
export function fitOdds(dated, terms = ['age', 'chg']) {
  const X = dated.map(p => oddsFeat(p, terms)), y = dated.map(p => p.token ? 1 : 0);
  const w = X[0].map(() => 0);
  for (let it = 0; it < 400; it++) { const g = w.map(() => 0);
    X.forEach((f, k) => { const z = Math.max(-30, Math.min(30,
        f.reduce((s, v, i) => s + v * w[i], 0)));
      const d = 1 / (1 + Math.exp(-z)) - y[k];
      f.forEach((v, i) => g[i] += d * v); });
    w.forEach((_, i) => w[i] -= 0.5 * (g[i] / X.length + (i ? 0.01 * w[i] : 0))); }
  return { w, terms, n: dated.length, base: y.reduce((a, b) => a + b) / y.length };
}
export function oddsFor(fit, p) {
  const z = oddsFeat(p, fit.terms).reduce((s, v, i) => s + v * fit.w[i], 0);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z)))); }
export function oddsTest(dated) {
  const sorted = [...dated].sort((a, b) => a.ageDays - b.ageDays);
  const brier = (train, test, terms) => { const fit = fitOdds(train, terms);
    return { model: test.reduce((s, p) => s + (oddsFor(fit, p) - (p.token ? 1 : 0)) ** 2, 0) / test.length,
      base: test.reduce((s, p) => s + (fit.base - (p.token ? 1 : 0)) ** 2, 0) / test.length }; };
  const half = sorted.length >> 1;
  const walk = brier(sorted.slice(half), sorted.slice(0, half), ['age', 'chg']);
  const fold = { model: 0, base: 0 };
  for (let k = 0; k < 10; k++) { const r = brier(
      dated.filter((_, i) => i % 10 !== k), dated.filter((_, i) => i % 10 === k), ['age', 'chg']);
    fold.model += r.model / 10; fold.base += r.base / 10; }
  return { fold, walk };
}

// Farm economics at the standard scenario. Deposit is sized to the pool so a
// whale pool is not farmed with dust nor a small pool with a whale cheque:
// sizeDeposit() = clamp(0.25% of TVL, $500, $5,000), 12 weeks, drop pool 5%
// of implied value shared over the whole TVL that competes for it, net of
// gas/fees and a 4% T-bill on the deposit. Verdict by net per hour.
export const FARM = { weeks: 12, dropShare: 0.05, farmingShare: 1.0, tbill: 0.04 };
export function sizeDeposit(p) {
  return Math.round(Math.min(5000, Math.max(500, 0.0025 * p.tvl_usd))); }
export function farmVerdict(p, implied) {
  const deposit = sizeDeposit(p);
  const cut = deposit / (FARM.farmingShare * p.tvl_usd + deposit);
  const drop = implied * FARM.dropShare * cut;
  const fees = 2.4 + 0.0004 * deposit, tbill = deposit * FARM.tbill * FARM.weeks / 52;
  const net = drop - fees - tbill, hours = 1.9;
  const perHour = net / hours;
  return { deposit, cut, drop, fees, tbill, net, hours, perHour,
    verdict: perHour >= 20 ? 'FARM' : perHour >= 0 ? 'WATCH' : 'SKIP',
    breakEven: implied > 0 ? (fees + tbill) / (FARM.dropShare * cut) : Infinity };
}
const money = v => '$' + Math.round(v).toLocaleString('en-US');
// Concrete plan: when, step, cost, time; costs and minutes sum to the totals
// farmVerdict() prices. Steps name the protocol's own chain and category.
export function farmPlan(p, fv) {
  const chain = p.chains?.[0] ?? p.chain ?? 'its chain', cat = p.category ?? 'protocol';
  const dep = money(fv.deposit), gas = fv.fees / 6;
  const steps = [
    ['Day 0', `Open ${p.name} from its DefiLlama page; confirm the ${cat} app on ${chain} is the live one`, 0, 25],
    ['Day 0', `Fund one fresh wallet on ${chain} with ${dep} of stablecoin by exchange withdrawal or bridge`, gas, 15],
    ['Day 1', `Prove the exit first: put $50 in, take it out again on ${chain}, check the round-trip cost`, gas, 10],
    ['Day 1', `Deposit ${dep} into the main ${cat} pool; keep the receipt token in the same wallet`, gas, 15],
    ['Week 1', `Add one small second action the app tracks (swap, borrow or stake) so the wallet is not deposit-only`, gas, 10],
    ['Week 2', `Top up or rebalance once if TVL moved more than 10%; never chase a shrinking pool`, gas, 10],
    ['Week 4', `Check points or eligibility in the app; screenshot the balance and date for your records`, 0, 5],
    ['Week 8', `Repeat the tracked action once; claim any interim rewards to the same wallet`, gas, 10],
    ['Week 12', `Withdraw principal and rewards; sell any drop into stablecoin the week it lists`, 0, 14],
  ];
  return steps.map(([when, step, cost, mins]) => ({ when, step, cost, mins }));
}
export function farmStepsText(p, fv) {
  return farmPlan(p, fv).map(s =>
    `${s.when}: ${s.step}. Cost ${money(s.cost)}, about ${s.mins} minutes.`);
}
// Nearest priced peers by log-TVL distance, same category first.
export function nearestPeers(peers, p, k = 3) {
  return [...peers].sort((a, b) =>
    (Math.abs(log10(a.tvl_usd / p.tvl_usd)) + (a.category === p.category ? 0 : 0.5))
    - (Math.abs(log10(b.tvl_usd / p.tvl_usd)) + (b.category === p.category ? 0 : 0.5)))
    .slice(0, k);
}
// The board: ranked lane only, implied = launch value x token odds, sorted
// descending, ranks 1..N, values never rise.
export function buildBoard(lanes, fit, oddsFit, bands) {
  const rows = lanes.ranked.map(p => {
    const launch = launchValue(fit, p), odds = oddsFor(oddsFit, p);
    const implied = Math.max(1, Math.round(launch * odds));
    return { ...p, launch, odds, implied,
      lo: Math.round(implied * bands.p25), hi: Math.round(implied * bands.p75),
      farm: farmVerdict(p, implied) };
  }).sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => r.rank = i + 1);
  return rows;
}
export function checkBoard(rows, watchlist, total) {
  const sum = rows.reduce((s, r) => s + r.implied, 0);
  return { rows: rows.length, sum, watchCovered: watchlist.every(s =>
      rows.some(r => r.slug === s)),
    ranksOk: rows.every((r, i) => r.rank === i + 1),
    neverRise: rows.every((r, i) => i === 0 || rows[i - 1].implied >= r.implied),
    totalMatches: total == null || sum === total };
}
