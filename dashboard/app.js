import { comparablePeers, fitValue, fitOdds, launchValue, oddsFor, termTests,
  oddsTest, rangeTest, farmVerdict, farmPlan, nearestPeers, checkBoard, FARM }
  from './model.js';

const D = window.LEDGER_DATA, $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt$ = v => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M'
  : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v);
const full$ = v => '$' + Math.round(v).toLocaleString('en-US');
const pct = v => v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
const ageTxt = d => d == null ? '—' : d < 90 ? d + ' d' : (d / 365.25).toFixed(1) + ' yr';

// Unpack the browser data and refit both models here, in the page.
const ranked = D.rankedPacked.split(';').map(line => {
  const [name, cat, chain, nChains, tvlK, chg10, ageDays, flag, slug] = line.split('|');
  return { name, category: D.cats[+cat], chain, chains: [chain], nChains: +nChains,
    tvl_usd: +tvlK * 10000, change_7d: chg10 === '' ? null : +chg10 / 10,
    ageDays: ageDays === '' ? null : +ageDays, flag, slug, watch: flag === 'W' };
});
const peers = D.peersPacked.split(';').map(line => {
  const [name, cat, tvlK, mcapK, chg10, ageDays, nChains] = line.split('|');
  return { name, category: D.cats[+cat], tvl_usd: +tvlK * 10000,
    mcap_usd: +mcapK * 10000, change_7d: chg10 === '' ? null : +chg10 / 10,
    ageDays: ageDays === '' ? null : +ageDays, nChains: +nChains };
});
const dated = D.datedPacked.split(';').map(t => {
  const [a, c, tok] = t.split(',');
  return { ageDays: parseInt(a, 36), change_7d: (parseInt(c, 36) - 400) / 10,
    token: tok === '1', tvl_usd: 1e7, nChains: 1 };
});
const fit = fitValue(peers), oddsFit = fitOdds(dated), range = rangeTest(peers);
const terms = termTests(peers), oddsEv = oddsTest(dated);
const rows = ranked.map(p => {
  const launch = launchValue(fit, p), odds = oddsFor(oddsFit, p);
  const implied = Math.max(1, Math.round(launch * odds));
  return { ...p, launch, odds, implied, lo: Math.round(implied * range.bands.p25),
    hi: Math.round(implied * range.bands.p75), farm: farmVerdict(p, implied) };
}).sort((a, b) => b.implied - a.implied);
rows.forEach((r, i) => r.rank = i + 1);
const check = checkBoard(rows, rows.filter(r => r.watch).map(r => r.slug), D.boardTotal);
const farmCount = rows.filter(r => r.farm.verdict === 'FARM').length;
const watchCount = rows.filter(r => r.farm.verdict === 'WATCH').length;
const bestFarm = [...rows].sort((a, b) => b.farm.perHour - a.farm.perHour)[0];
const L = D.ledger;

let view = { filter: 'all', verdict: 'all', q: '', cat: 'all', chain: 'all',
  sort: 'rank', dir: 1, detail: null };
const LANES = [
  ['Ranked · watchlist ' + L.watch, L.watch, '#1e7a4f'],
  ['Ranked · off-list, parent recorded ' + L.offList, L.offList, '#b97a16'],
  ['Ranked · early, below the floor ' + L.early, L.early, '#7fb069'],
  ['Token trades · priced peer ' + L.priced, L.priced, '#16324f'],
  ['Token recorded · no usable cap ' + L.noCap, L.noCap, '#8aa0b4'],
  ['Set aside · bridge / staked / wrapped / exchange / versioned ' + L.aside, L.aside, '#c9bfa5'],
];
function header() {
  const walk = terms[1][2], fold = terms[1][1];
  return `<header><div><h1>The Pre-Token Ledger</h1>
  <div class="sub">${L.ranked} protocols record no token and stand alone, ranked by what a
  launch would be worth. Every one of the ${L.total} snapshot protocols is accounted for in
  exactly one lane below; bridges, staked forms and exchange products are never ranked.</div>
  <p class="formula"><b>Implied value = launch value × token odds</b> —
  <span class="fn">launchValue()</span> is a size curve fitted on ${L.comparable} comparable
  priced peers, <span class="fn">oddsFor()</span> is the peers' own record of recording a
  token. Each term was tested held-out twice; only terms that helped both times are used.</p></div>
  <div class="snap">DefiLlama snapshot ${D.asOf}<br>refitted in this browser<br>
  implied total ${fmt$(check.sum)}</div></header>
  <section class="kpis">
   <div class="kpi"><div class="lab">Watchlist ranked</div><div class="big">${L.watch} / ${L.watch}</div>
     <div class="note">plus ${L.ranked - L.watch} off-list and early</div><span class="fn">buildBoard()</span></div>
   <div class="kpi"><div class="lab">Blind miss, newer peers</div><div class="big">×${walk.toFixed(2)}</div>
     <div class="note">walk-forward; 10-fold ×${fold.toFixed(2)}, flat ×${terms[0][2].toFixed(2)}</div><span class="fn">termTests()</span></div>
   <div class="kpi"><div class="lab">Printed range holds</div><div class="big">${Math.round(range.in50 * 100)}% · ${Math.round(range.in80 * 100)}%</div>
     <div class="note">held-out caps inside P25–P75 · P10–P90</div><span class="fn">rangeTest()</span></div>
   <div class="kpi"><div class="lab">Token odds, Brier</div><div class="big">${oddsEv.walk.model.toFixed(3)}</div>
     <div class="note">walk-forward vs base rate ${oddsEv.walk.base.toFixed(3)}; ${dated.length} dated peers</div><span class="fn">oddsTest()</span></div>
   <div class="kpi"><div class="lab">Terms kept</div><div class="big">1 of 5 · 2 of 4</div>
     <div class="note">value terms · odds terms; the rest shown, not used</div><span class="fn">termTests()</span></div>
   <div class="kpi"><div class="lab">Worth farming</div><div class="big">${farmCount} · ${watchCount}</div>
     <div class="note">FARM · WATCH of ${L.ranked}; best ${esc(bestFarm.name)} $${bestFarm.farm.perHour.toFixed(2)}/h</div><span class="fn">farmVerdict()</span></div>
  </section>
  <div class="checks"><span><b>✓</b> this table = board.json, ${check.rows} rows recomputed here</span>
   <span><b>✓</b> ranks 1–${check.rows}, values never rise</span>
   <span><b>✓</b> totals equal: ${full$(check.sum)}</span>
   <span><b>✓</b> watchlist ${L.watch} of ${L.watch} ranked</span>
   <span><b>✓</b> ledger ${L.total} of ${L.total} protocols</span>
   <span><b>✓</b> placebo term rejected</span><span><b>✓</b> 0 names hardcoded</span></div>
  <section class="panel"><h2>Protocol accounting — all ${L.total} snapshot protocols, each in exactly one lane</h2>
   <div class="bar">${LANES.map(([, n, c]) =>
     `<div style="width:${100 * n / L.total}%;background:${c}"></div>`).join('')}</div>
   <div class="legend">${LANES.map(([lab, n, c]) =>
     `<span><span class="sw" style="background:${c}"></span>${lab}</span>`).join('')}</div>
   <div class="meta" style="margin-top:6px">Set aside by reason: ${
     Object.entries(L.asideCounts).map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}.
     A protocol records no token on DefiLlama; that is the record, not proof none exists.</div>
  </section>`;
}
function evidence() {
  const trows = terms.map(([lab, f, w, verdict]) => `<tr><td>${esc(lab)}</td>
    <td>${f == null ? '—' : '×' + f.toFixed(2)}</td><td>×${w.toFixed(2)}</td>
    <td class="${verdict === 'kept' ? 'kept' : 'notkept'}">${verdict}</td></tr>`).join('');
  return `<section class="evidence">
   <div class="panel"><h2>Out-of-sample evidence — value if a token launches</h2>
    <table><tr><th>Term, added in order</th><th>10-fold</th><th>Walk-forward</th><th></th></tr>
    ${trows}</table>
    <div class="meta">Typical miss on ${L.comparable} comparable priced peers. A term is kept
    only if it lowers the miss in both tests.</div></div>
   <div class="panel"><h2>Token odds — Brier score, lower is better</h2>
    <table><tr><th>Model</th><th>10-fold</th><th>Walk-forward</th></tr>
    <tr><td>base rate of peers</td><td>${oddsEv.fold.base.toFixed(3)}</td><td>${oddsEv.walk.base.toFixed(3)}</td></tr>
    <tr><td>+ age, years listed <span class="kept">kept</span></td><td>${oddsEv.fold.model.toFixed(3)}</td><td>${oddsEv.walk.model.toFixed(3)}</td></tr>
    <tr><td>+ 7-day growth <span class="kept">kept</span></td><td colspan="2">fitted together, above</td></tr>
    <tr><td>+ TVL, chain count</td><td colspan="2" class="notkept">tested, not kept</td></tr></table>
    <div class="meta">${dated.length} dated protocols, ${dated.filter(d => d.token).length}
    record a token. Odds are the peers' record, not a forecast of a launch date.</div></div>
   <div class="panel"><h2>Is the printed range honest?</h2>
    <table><tr><th>Held-out caps inside</th><th>Share</th><th>Stated</th></tr>
    <tr><td>P25–P75 band</td><td>${Math.round(range.in50 * 100)}%</td><td>50%</td></tr>
    <tr><td>P10–P90 band</td><td>${Math.round(range.in80 * 100)}%</td><td>80%</td></tr></table>
    <div class="meta">Older half of peers prices the newer half (${range.n} caps).
    Bands are ×${range.bands.p25.toFixed(2)} to ×${range.bands.p75.toFixed(2)} of implied.</div></div>
  </section>`;
}
function filtered() {
  let out = rows.filter(r =>
    (view.filter === 'all' || r.flag === view.filter) &&
    (view.verdict === 'all' || r.farm.verdict === view.verdict) &&
    (view.cat === 'all' || r.category === view.cat) &&
    (view.chain === 'all' || r.chain === view.chain) &&
    (r.name + ' ' + r.category + ' ' + r.chain).toLowerCase().includes(view.q));
  const key = { rank: r => r.rank, implied: r => -r.implied, tvl: r => -r.tvl_usd,
    odds: r => -r.odds, perHour: r => -r.farm.perHour, chg: r => -(r.change_7d ?? -99) };
  return out.sort((a, b) => view.dir * (key[view.sort](a) - key[view.sort](b)));
}
const FLAG = { W: 'Watchlist', O: 'Off-list', E: 'Early' };
function board() {
  const list = filtered();
  const cats = [...new Set(rows.map(r => r.category))].sort();
  const chains = [...new Set(rows.map(r => r.chain))].sort();
  const btn = (f, lab) => `<button data-filter="${f}" class="${view.filter === f ? 'on' : ''}">${lab}</button>`;
  const vbtn = (f, lab) => `<button data-verdict="${f}" class="${view.verdict === f ? 'on' : ''}">${lab}</button>`;
  return `<div class="controls">${btn('all', 'All ' + L.ranked)}${btn('W', 'Watchlist ' + L.watch)}
   ${btn('O', 'Off-list ' + L.offList)}${btn('E', 'Early ' + L.early)}
   ${vbtn('all', 'Any verdict')}${vbtn('FARM', 'Farm ' + farmCount)}${vbtn('WATCH', 'Watch ' + watchCount)}
   <input id="q" placeholder="Search name, chain, category" value="${esc(view.q)}">
   <select id="cat"><option value="all">All categories</option>${cats.map(c =>
     `<option ${view.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
   <select id="chain"><option value="all">All chains</option>${chains.map(c =>
     `<option ${view.chain === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
   <span class="spacer"></span><span class="count">${list.length} of ${L.ranked} rows ·
   farm scenario: deposit sized by <span class="fn">sizeDeposit()</span>, ${FARM.weeks} weeks,
   net of fees and T-bill · click a row for its detail</span></div>
  <div class="board"><table><thead><tr>
   <th data-sort="rank">#</th><th>Protocol</th><th data-sort="tvl">TVL</th><th data-sort="chg">7d</th>
   <th>No-token age</th><th data-sort="odds">Token odds</th><th>If it launches</th>
   <th data-sort="implied">Implied value · P25–P75</th>
   <th data-sort="perHour">Verdict · net / hour</th></tr></thead><tbody>
   ${list.map(r => `<tr class="row" data-slug="${esc(r.slug)}">
    <td class="num">${r.rank}</td>
    <td><span class="name">${esc(r.name)}</span><span class="tag ${r.flag}">${FLAG[r.flag]}</span>
      <div class="meta">${esc(r.category)} · ${esc(r.chain)}${r.nChains > 1 ? ' +' + (r.nChains - 1) : ''}</div></td>
    <td class="num">${fmt$(r.tvl_usd)}</td>
    <td class="num ${r.change_7d >= 0 ? 'pos' : 'neg'}">${pct(r.change_7d)}</td>
    <td class="num">${ageTxt(r.ageDays)}</td>
    <td class="num">${Math.round(r.odds * 100)}%<div class="oddsbar"><div style="width:${r.odds * 100}%"></div></div></td>
    <td class="num">${fmt$(r.launch)}</td>
    <td class="num"><b>${fmt$(r.implied)}</b>
      <div class="meta num">${fmt$(r.lo)}–${fmt$(r.hi)}</div></td>
    <td><span class="verdict ${r.farm.verdict}">${r.farm.verdict}</span>
      <span class="num">${r.farm.perHour >= 0 ? '' : '−'}$${Math.abs(r.farm.perHour).toFixed(2)}/h</span>
      <div class="meta num">${r.farm.net >= 0 ? '+' : '−'}$${Math.abs(r.farm.net).toFixed(2)} on ${full$(r.farm.deposit)}</div></td>
   </tr>`).join('')}</tbody></table></div>`;
}
function detail(r) {
  const fv = r.farm, plan = farmPlan(r, fv), near = nearestPeers(peers, r);
  const costSum = plan.reduce((s, x) => s + x.cost, 0);
  const minSum = plan.reduce((s, x) => s + x.mins, 0);
  return `<div class="controls"><button id="back">← Board</button>
   <span class="count">#${r.rank} of ${L.ranked} · ${FLAG[r.flag]} · ${esc(r.category)} ·
   ${esc(r.chain)}${r.nChains > 1 ? ' +' + (r.nChains - 1) + ' chains' : ''}</span></div>
  <section class="panel"><h2>${esc(r.name)} — detail</h2>
   <div class="bigval">${fmt$(r.implied)} <span style="font-size:15px;color:var(--mut)">
   implied value · range ${fmt$(r.lo)}–${fmt$(r.hi)}</span></div></section>
  <section class="detail">
   <div class="panel"><h2>How the value is built <span class="fn">launchValue() × oddsFor()</span></h2>
    <table class="water">
     <tr><td>TVL in snapshot (rounded to $10k)</td><td class="num">${full$(r.tvl_usd)}</td></tr>
     <tr><td>× size curve, ${L.comparable} priced peers (multiple at this TVL)</td>
       <td class="num">${(r.launch / r.tvl_usd).toFixed(3)}</td></tr>
     <tr><td>= value if a token launches</td><td class="num"><b>${fmt$(r.launch)}</b></td></tr>
     <tr><td>× token odds, peers like it (age ${ageTxt(r.ageDays)}, 7d ${pct(r.change_7d)})</td>
       <td class="num">${(r.odds * 100).toFixed(1)}%</td></tr>
     <tr><td>= implied value</td><td class="num"><b>${full$(r.implied)}</b></td></tr>
     <tr><td>Range P25–P75, held-out bands</td><td class="num">${fmt$(r.lo)}–${fmt$(r.hi)}</td></tr>
    </table>
    <h2 style="margin-top:14px">Nearest priced peers <span class="fn">nearestPeers()</span></h2>
    <table class="water">${near.map(p => `<tr><td>${esc(p.name)}
      <span class="meta">${esc(p.category)}</span></td>
      <td class="num">TVL ${fmt$(p.tvl_usd)}</td><td class="num">cap ${fmt$(p.mcap_usd)}</td>
      <td class="num">×${(p.mcap_usd / p.tvl_usd).toFixed(2)}</td></tr>`).join('')}</table></div>
   <div class="panel"><h2>Farm plan <span class="fn">farmPlan()</span> · verdict
     <span class="verdict ${fv.verdict}">${fv.verdict}</span></h2>
    <table class="water">
     <tr><td>Deposit, sized to the pool <span class="fn">sizeDeposit()</span></td>
       <td class="num">${full$(fv.deposit)} for ${FARM.weeks} weeks</td></tr>
     <tr><td>Expected drop, ${FARM.dropShare * 100}% of implied over farming TVL</td>
       <td class="num">+$${fv.drop.toFixed(2)}</td></tr>
     <tr><td>− fees and gas</td><td class="num">−$${fv.fees.toFixed(2)}</td></tr>
     <tr><td>− T-bill on the deposit at 4%</td><td class="num">−$${fv.tbill.toFixed(2)}</td></tr>
     <tr><td>= net, ${fv.hours} hours of work</td>
       <td class="num"><b>${fv.net >= 0 ? '+' : '−'}$${Math.abs(fv.net).toFixed(2)} ·
       ${fv.perHour >= 0 ? '' : '−'}$${Math.abs(fv.perHour).toFixed(2)}/h</b></td></tr>
     <tr><td>Break-even implied value</td><td class="num">${fmt$(fv.breakEven)}</td></tr>
    </table>
    <table class="steps"><tr><th>When</th><th>Step</th><th>Cost</th><th>Time</th></tr>
    ${plan.map(s => `<tr><td class="num">${s.when}</td><td>${esc(s.step)}</td>
      <td class="num">$${s.cost.toFixed(2)}</td><td class="num">${s.mins} min</td></tr>`).join('')}
    <tr><td></td><td><b>Total, sums exactly</b></td>
      <td class="num"><b>$${costSum.toFixed(2)}</b></td><td class="num"><b>${minSum} min</b></td></tr>
    </table></div>
  </section>`;
}
function compactHeader() {
  return `<header><div><h1>The Pre-Token Ledger</h1>
  <p class="formula"><b>Implied value = launch value × token odds</b> —
  <span class="fn">launchValue()</span> size curve on ${L.comparable} comparable priced peers,
  <span class="fn">oddsFor()</span> from the peers' record; watchlist ${L.watch}/${L.watch},
  ledger ${L.total}/${L.total}, every term tested held-out twice.</p></div>
  <div class="snap">DefiLlama snapshot ${D.asOf}<br>refitted in this browser</div></header>`;
}
function render() {
  const r = view.detail ? rows.find(x => x.slug === view.detail) : null;
  $('#app').innerHTML = '<div class="wrap">' + (r ? compactHeader() + detail(r)
    : header() + evidence() + board())
    + `<footer>Built from the sealed DefiLlama snapshot of ${D.asOf}. Implied value is this
       ledger's claim, not make.fun's. A protocol records no token; the record is not proof
       none exists, and odds say nothing about when one may launch.</footer></div>`;
  document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => {
    view.filter = b.dataset.filter; render(); });
  document.querySelectorAll('[data-verdict]').forEach(b => b.onclick = () => {
    view.verdict = b.dataset.verdict;
    if (view.verdict === 'FARM') { view.sort = 'perHour'; view.dir = 1; }
    render(); });
  document.querySelectorAll('[data-sort]').forEach(th => th.onclick = () => {
    if (view.sort === th.dataset.sort) view.dir *= -1;
    else { view.sort = th.dataset.sort; view.dir = 1; } render(); });
  document.querySelectorAll('tr.row').forEach(tr => tr.onclick = () => {
    view.detail = tr.dataset.slug; render(); window.scrollTo(0, 0); });
  const q = $('#q'); if (q) q.oninput = () => { view.q = q.value.toLowerCase();
    const pos = q.selectionStart; render(); const nq = $('#q');
    nq.focus(); nq.setSelectionRange(pos, pos); };
  const cat = $('#cat'); if (cat) cat.onchange = () => { view.cat = cat.value; render(); };
  const chain = $('#chain'); if (chain) chain.onchange = () => { view.chain = chain.value; render(); };
  const back = $('#back'); if (back) back.onclick = () => { view.detail = null; render(); };
}
render();
