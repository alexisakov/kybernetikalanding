// The city screen: a docked dashboard (a bottom sheet on phones) with the header, People (population series and the
// census peoples of the city's municipality), Economy (what official statistics say about the municipality, with the
// region and the country beside it), Resources and Compare. Plain HTML strings + inline SVG charts;
// render(el, model, handlers) fills `el`.
import { dollars, esc, int, pct } from "../../format.js";
import { compact, money, popShort, yieldValue } from "./fmt.js";
import { icon, glyph } from "../../ui/icon.js";
import { css } from "../../color.js";
import { isCapital } from "../../world.js";
import { sparkline, meter, bar } from "./charts.js";
import { popSeries, rankCount, resourceValue, LAND } from "./model.js";

const TABS = [
  ["citizens", "People", "pop"],
  ["economy", "Economy", "y-gold"],
  ["resources", "Resources", "resources"],
  ["compare", "Compare", "layers"],
];

const signed = (g, d = 1) => (g == null ? "–" : `${g >= 0 ? "+" : "−"}${Math.abs(g * 100).toFixed(d)}%`);
const rankCache = new WeakMap();
function countOf(cities, key) {
  let m = rankCache.get(cities);
  if (!m) rankCache.set(cities, (m = new Map()));
  if (!m.has(key)) m.set(key, rankCount(cities, key));
  return m.get(key);
}

function rankBadge(rank, of, label, tip) {
  if (rank == null) return "";
  const tier = rank <= 10 ? "gold" : rank <= 50 ? "silver" : "bronze";
  return `<div class="cv-rank ${tier}" title="${esc(tip || `${label}: #${rank} of ${of} cities (1 = highest)`)}">
    <span class="cv-medal">#${rank}</span><span class="cv-rank-l">${esc(label)}</span></div>`;
}

function lqBadge(lq) {
  if (lq == null) return "";
  const tip = `Location quotient: this share is ${lq.toFixed(2)}× the U.S. share`;
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip)}">×${lq.toFixed(1)}</span>`;
}

function medallion(id, fallback, bg, size = 18) {
  return `<span class="cv-med" style="--bg:${esc(bg)}">${icon(id, fallback, { size })}</span>`;
}

// --- header --------------------------------------------------------------------------------------------------------
function header(m) {
  const c = m.city, n = m.nation.nation;
  const cities = m.cityList;
  const col = css(m.stateRGB);
  const chips = m.states.map((s) => (s.index >= 0
    ? `<button class="chip" data-state="${s.index}" title="Open ${esc(s.name)}">${esc(s.abbr)}</button>`
    : `<span class="chip">${esc(s.abbr)}</span>`)).join("");
  const g = Number.isFinite(c.growth) ? c.growth : null;
  const yrs = Array.isArray(c.growth_years) ? c.growth_years : null;
  const growth = g == null ? "" : `<span class="cv-growth ${g >= 0 ? "good" : "bad"}" title="Population change of the municipality ${yrs ? `${yrs[0]}–${yrs[1]}` : ""}, Rosstat estimates. Russia: ${signed(n.growth)}">${g >= 0 ? "▲" : "▼"} ${Math.abs(g * 100).toFixed(1)}%${yrs ? ` <small>since ${yrs[0]}</small>` : ""}</span>`;
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const r = c.ranks || {};
  const N = (k) => countOf(cities, k);
  return `
  <div class="sheet-grip cv-grip" aria-hidden="true"></div>
  <header class="cv-head" style="--sc:${col}">
    <div class="cv-ribbon" aria-hidden="true"></div>
    <button class="icon-btn cv-close" data-close aria-label="Close the City View (Esc)" title="Back to the map (Esc)">${icon("close", "✕", { size: 13 })}</button>
    <div class="cv-kind">City View · ${c.capital ? "National capital" : c.region_capital ? "Regional capital" : c.metro === false ? "Town" : "Large city"}</div>
    <div class="cv-title">
      <div class="cv-crest" aria-hidden="true"><span>${esc(popShort(c.population))}</span></div>
      <div class="cv-tt">
        <h2 class="cv-name" tabindex="-1">${isCapital(c) ? `<span class="cv-cap" title="National capital">★</span> ` : ""}${esc(c.name)}</h2>
        <div class="cv-full">${esc(c.full || "")}${c.name_ru ? ` · ${esc(c.name_ru)}` : ""}</div>
        <div class="cv-typeslot" data-ctype></div>
        ${chips ? `<div class="chips">${chips}</div>` : ""}
      </div>
    </div>
    <div class="cv-headline">
      <div class="cv-big"><span class="lbl">${icon("pop", "👥", { size: 13 })} Population</span><b>${c.population == null ? "–" : int(c.population)}</b>${c.population == null ? `<span class="cv-sub">no figure</span>` : growth}</div>
      <div class="cv-big"><span class="lbl">${icon("l-income", "💼", { size: 13 })} Average wage</span><b>${c.wage != null ? dollars(c.wage) : "–"}</b>${
        c.wage != null ? `<span class="cv-sub">a month, ${c.gdp != null ? "regional average" : "organisations of the municipality"}</span>` : `<span class="cv-sub">no municipal figure</span>`}</div>
    </div>
    <div class="cv-ranks" aria-label="Ranks among ${cities.length} cities">
      ${rankBadge(r.population, N("population"), "Population")}
      ${rankBadge(r.growth, N("growth"), "Growth", r.growth != null ? `Growth: #${r.growth} of ${N("growth")} (1 = fastest growing)` : "")}
    </div>
  </header>
  ${c.data_note ? `<p class="cv-lead" style="margin:10px 16px 0">${esc(c.data_note)}</p>` : ""}
  <nav class="cv-tabs" aria-label="City View sections">
    ${TABS.map(([id, label, ic]) => `<button type="button" data-tab="${id}">${icon(ic, "•", { size: 14 })}<span>${label}</span></button>`).join("")}
  </nav>`;
}

// --- people --------------------------------------------------------------------------------------------------------
function citizens(m) {
  const c = m.city, mu = c.municipality;
  const series = popSeries(c);
  const ch = series.length >= 2 ? series.at(-1).value / series[0].value - 1 : null;
  const multi = m.tiles.length > 1;
  const tilesNote = multi
    ? `On the map each hex of the municipality shows <b>≈ residents</b> (the census settlements standing in it) and its
       <b>main land use</b>${m.residentsSum > 0 ? `. Together the ${m.tiles.length} hexes hold about ${compact(m.residentsSum)} people` : ""}.
       Municipal borders are sketched from settlements, so the outline is approximate.`
    : `This city's municipality fits inside one map hex (about ${compact(m.hexArea)} km²), shown with its city.`;
  const top = mu?.peoples?.top || [];
  const peoples = top.length
    ? `<div class="cv-inds">${top.map((p) => `<div class="cv-ind" title="${esc(p.name_ru)}: ${int(p.count)} answers">
        <span class="cv-ind-ic" style="--bg:#3a4a5e">${icon("pop", "•", { size: 13 })}</span>
        <span class="cv-ind-n">${esc(p.name)}</span>
        <span class="cv-ind-v">${compact(p.count)} <small>${pct(p.share, p.share < 0.1 ? 1 : 0)}</small></span>
        ${bar(p.share, "#c9a45c")}</div>`).join("")}</div>
      <p class="cv-note">Answers to the nationality question of the 2020–2021 census in ${esc(mu.name)}, as a share of the
        ${compact(mu.peoples.stated)} people who stated one (every answer a person gave is counted).</p>`
    : `<p class="muted cv-note">No census answers on nationality for this municipality.</p>`;
  const vit = (label, v, unit) => `<div class="cv-stat"><div class="cv-stat-top"><span class="sl">${esc(label)}</span>
      <span class="sv"><b>${v == null ? "–" : v.toFixed(1)}</b><small>${unit}</small></span></div></div>`;
  return `
  <section class="cv-sec" id="cv-citizens" data-sec="citizens" aria-labelledby="cv-h-citizens">
    <h3 id="cv-h-citizens">${icon("pop", "👥", { size: 15 })}People</h3>
    <div class="cv-card">
      <div class="cv-card-h"><span>Population ${series.length ? `${series[0].year}–${series.at(-1).year}` : ""}</span>${
        ch != null ? `<span class="${ch >= 0 ? "good" : "bad"}">${signed(ch)}</span>` : ""}</div>
      ${sparkline(series, { fmt: (v) => popShort(v), title: `Population of ${mu?.name || c.name} by year` })}
      <p class="cv-note"${c.data_note ? " hidden" : ""}>${mu ? `${esc(mu.name)} (${esc(mu.name_ru)})` : "The municipality"}: Rosstat's yearly estimates, re-based on the 2021 census (hence the step around 2021). ${c.population == null ? "" : `The banner shows the city proper in the census: ${int(c.population)}.`}</p>
    </div>
    ${mu ? `<div class="cv-stats">
      ${vit("Births per 1,000 residents", mu.births, mu.vital_year ? ` ${mu.vital_year}` : "")}
      ${vit("Deaths per 1,000 residents", mu.deaths, mu.vital_year ? ` ${mu.vital_year}` : "")}
      ${vit("Net migration per 1,000 residents", mu.migration, mu.vital_year ? ` ${mu.vital_year}` : "")}
    </div>` : ""}
    <h4 class="cv-h4">Peoples <span class="muted">2021 census</span></h4>
    ${peoples}
    <div class="cv-legend-tiles">${tileLegend(m)}<p>${tilesNote}</p></div>
  </section>`;
}

function tileLegend(m) {
  const counts = new Map();
  for (const t of m.tiles) if (t.land) counts.set(t.land.key, (counts.get(t.land.key) || 0) + 1);
  return `<div class="cv-tl">${LAND.filter((g) => counts.has(g.key)).map((g) =>
    `<span class="cv-tl-i"><i style="background:${esc(m.landColor(g.key))}"></i>${esc(g.label)} <small>${counts.get(g.key)}</small></span>`).join("")}</div>`;
}

// --- economy -------------------------------------------------------------------------------------------------------
function economy(m) {
  const c = m.city, nat = m.nation, n = nat.nation, reg = m.region || {};
  const r = c.ranks || {};
  const cities = m.cityList;
  const hasYield = nat.yields.some((y) => c.yields?.[y.key] != null);
  const yields = nat.yields.map((y) => {
    const v = c.yields?.[y.key];
    const rk = r[y.key];
    return `<div class="cv-yield" style="--yc:${esc(y.color)}" title="${esc(y.label)}: ${esc(y.description || "")}">
      <div class="ico">${glyph(y, 20)}</div><div class="val">${yieldValue(y, v)}</div>
      <div class="lbl">${esc(y.key === "gold" ? "GRP" : y.label)}</div>
      ${rk != null ? `<div class="rk">#${rk} <small>of ${countOf(cities, y.key)}</small></div>` : ""}</div>`;
  }).join("");
  // One row per measure: the municipality's own figure when official statistics have one, with the region and the
  // country beside it; otherwise the region's figure, labelled as such.
  const row = (ic, fb, label, key, fmt, better) => {
    const own = c[key], rv = reg[key], nv = n[key];
    const v = own ?? rv;
    if (v == null && nv == null) return "";
    const sub = [own != null && rv != null ? `region ${fmt(rv)}` : own == null && rv != null ? "region-wide figure" : "", nv != null ? `RU ${fmt(nv)}` : ""]
      .filter(Boolean).join(" · ");
    return `<div class="cv-stat">
      <div class="cv-stat-top"><span class="sl">${icon(ic, fb, { size: 14 })}${esc(label)}</span>
        <span class="sv"><b>${v == null ? "–" : fmt(v)}</b>${sub ? `<small>${sub}</small>` : ""}</span></div>
      ${meter(v, nv, Math.max(v || 0, nv || 0) * 1.35, better)}
    </div>`;
  };
  const sectors = Object.entries(c.output || {}).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
  const maxS = sectors.length ? sectors[0][1] : 1;
  return `
  <section class="cv-sec" id="cv-economy" data-sec="economy" aria-labelledby="cv-h-economy">
    <h3 id="cv-h-economy">${icon("y-gold", "💰", { size: 15 })}Economy</h3>
    <p class="cv-lead">${c.data_note ? "No official figures for this city; the region and the country are shown where they have one."
      : c.gdp != null ? `${esc(c.name)} is a federal city, a region in its own right: these are its regional figures, with the country beside them.`
      : `Rosstat publishes no gross product for cities. What follows is what official statistics say about the municipality${reg.name ? `, with ${esc(reg.name)} and the country beside it` : ""}.`}</p>
    ${hasYield ? `<h4 class="cv-h4">Yields <span class="muted">rank among cities</span></h4><div class="cv-yields">${yields}</div>` : ""}
    <div class="cv-stats">
      ${row("l-income", "💼", "Average wage / month", "wage", dollars, "high")}
      ${row("l-income", "💵", "Median income / month", "median_income", dollars, "high")}
      ${row("l-home", "🏠", "Home price per m²", "home_price", dollars, null)}
      ${row("unemployment", "😐", "Unemployment", "unemployment", (x) => pct(x), "low")}
      ${row(null, "🥣", "Below the poverty line", "poverty", (x) => pct(x), "low")}
      ${row(null, "🕯️", "Life expectancy", "life_expectancy", (x) => x.toFixed(1) + " yrs", "high")}
    </div>
    ${sectors.length ? `<h4 class="cv-h4">Output by sector <span class="muted">municipality</span></h4>
      <div class="cv-inds">${sectors.map(([k, v]) => `<div class="cv-ind"><span class="cv-ind-ic" style="--bg:#3a4a5e">${icon(`i-${k}`, "•", { size: 13 })}</span>
        <span class="cv-ind-n">${esc(nat.industries?.[k] || k)}</span><span class="cv-ind-v">${money(v)}</span>${bar(v / maxS, "#c9a45c")}</div>`).join("")}</div>` : ""}
    <p class="cv-note">${esc(nat.vintage)}${c.stats_vintage ? `; ${esc(c.stats_vintage)}` : ""}.</p>
  </section>`;
}

// --- resources -----------------------------------------------------------------------------------------------------
function resources(m) {
  const list = m.sites.map((s, k) => {
    const t = s.type;
    const val = resourceValue(s.item, t, compact);
    return `<button type="button" class="cv-site" data-site="${k}" title="Fly to ${esc(s.item.name)}">
      <span class="cv-med" style="--bg:${esc(t?.color || "#3a4a5e")}">${glyph(t, 16)}</span>
      <span class="cv-site-t"><b>${esc(s.item.name)}</b><small>${esc(t?.name || s.item.type)}${s.item.state ? ` · ${esc(s.item.state)}` : ""}</small>
        ${s.item.detail ? `<small class="cv-site-d">${esc(s.item.detail)}</small>` : ""}</span>
      <span class="cv-site-v">${esc(val)}<i aria-hidden="true">›</i></span>
    </button>`;
  }).join("");
  const cats = {};
  for (const s of m.sites) cats[s.type?.category || "other"] = (cats[s.type?.category || "other"] || 0) + 1;
  const mw = m.sites.filter((s) => s.type?.unit === "MW").reduce((a, s) => a + (s.item.value || 0), 0);
  const summary = m.sites.length
    ? `<p class="cv-lead">${m.sites.length} mapped site${m.sites.length === 1 ? "" : "s"}${
      mw ? ` · ${mw >= 1000 ? `${(mw / 1000).toFixed(1)} GW` : `${Math.round(mw)} MW`} of mapped generating capacity` : ""}. Click one to fly there.</p>`
    : `<p class="muted cv-note">No mapped resource sites in this municipality.</p>`;
  return `
  <section class="cv-sec" id="cv-resources" data-sec="resources" aria-labelledby="cv-h-resources">
    <h3 id="cv-h-resources">${icon("resources", "⛏️", { size: 15 })}Resources</h3>
    ${summary}
    <div class="cv-sites">${list}</div>
    ${m.sites.length ? `<p class="cv-note">Sites whose hex lies in the city's municipality.</p>` : ""}
  </section>`;
}

// --- compare -------------------------------------------------------------------------------------------------------
const COMPARE = {
  size: [
    ["Population", (c) => c.population, (v) => popShort(v)],
    ["Growth", (c) => (Number.isFinite(c.growth) ? c.growth : null), (v) => signed(v)],
    ["Wage", (c) => c.wage, money],
    ["Russians", (c) => c.municipality?.peoples?.top?.find((p) => p.name === "Russians")?.share ?? null, (v) => pct(v, 0)],
  ],
  housing: [
    ["Births /1,000", (c) => c.municipality?.births, (v) => v.toFixed(1)],
    ["Deaths /1,000", (c) => c.municipality?.deaths, (v) => v.toFixed(1)],
    ["Migration /1,000", (c) => c.municipality?.migration, (v) => v.toFixed(1)],
    ["Municipality", (c) => c.municipality?.population, (v) => popShort(v)],
  ],
};

export function compareTable(m, set = "size") {
  const rows = [m.city, ...m.peers];
  const cols = COMPARE[set] || COMPARE.size;
  const max = cols.map(([, f]) => Math.max(...rows.map((c) => Math.abs(f(c) ?? 0))) || 1);
  return `<div class="cv-cmp" role="table" aria-label="${esc(m.city.name)} and its peers">
    <div class="cv-cmp-r cv-cmp-h" role="row"><span role="columnheader">City</span>${cols.map(([l]) => `<span role="columnheader">${esc(l)}</span>`).join("")}</div>
    ${rows.map((c, k) => `<div class="cv-cmp-r${k === 0 ? " me" : ""}" role="row">
      <span role="cell">${k === 0 ? `<b class="cv-cmp-n">${esc(c.name)}</b>` : `<button type="button" class="cv-cmp-n" data-peer="${esc(c.id)}" title="Open ${esc(c.full || c.name)} in the City View">${esc(c.name)}</button>`}<small>${esc((c.states || []).join("–"))}</small></span>
      ${cols.map(([, f, fmt], j) => {
        const v = f(c);
        const col = v != null && v < 0 ? "#f08a6a" : k === 0 ? "#ecd08e" : "#8fa6bd";
        return `<span role="cell"><em>${v == null ? "–" : esc(fmt(v))}</em>${bar(v == null ? 0 : Math.abs(v) / max[j], col)}</span>`;
      }).join("")}
    </div>`).join("")}
  </div>`;
}

function compare(m) {
  return `
  <section class="cv-sec" id="cv-compare" data-sec="compare" aria-labelledby="cv-h-compare">
    <h3 id="cv-h-compare">${icon("layers", "⚖️", { size: 15 })}Compare</h3>
    <p class="cv-lead">${m.peers.length ? `The ${m.peers.length} cities closest in population. Click one to open it.` : "No population figure, so no peers to compare with."}</p>
    <div class="cv-seg" role="group" aria-label="Metrics">
      <button type="button" data-set="size" aria-pressed="true">Size &amp; wages</button>
      <button type="button" data-set="housing" aria-pressed="false">Births, deaths, moves</button>
    </div>
    <div data-compare>${compareTable(m, "size")}</div>
  </section>`;
}

function footer(m) {
  const nat = m.nation;
  return `<div class="cv-foot">Sources: 2020–2021 census (city population, peoples); Rosstat municipal demography; ${esc(nat.vintage)}.
    Ranks are among all ${m.cityList.length} cities on the map (50,000 residents or more, plus regional capitals).
    <a href="#" data-pedia>Almanac ›</a></div>`;
}

/**
 * Fill the dock. handlers: {onClose, onState(idx), onPeer(id), onSite(site), onSiteHover(site|null), onPedia,
 * loadCounties() → Promise<counties.json|null>, loadData(name) → Promise<data|null>, onDistricts(list)} (the
 * metro's districts once districts.json is in, for the map plaques).
 */
/**
 * Scrolls the dock to a section (its tab id, e.g. "districts"). Citizens and districts arrive later and change the
 * heights above, so the section is re-aligned as they do, for up to 4 s or until the user scrolls themselves.
 */
export function goToSection(el, id) {
  const sec = el?.querySelector(`[data-sec="${id}"]`);
  if (!sec) return false;
  const align = () => {
    const nav = el.querySelector(".cv-tabs");
    el.scrollTop = Math.max(0, sec.offsetTop - (nav?.offsetHeight || 0) - 4);
    el.onscroll?.(); // the tab spy (a scroll event is not always sent for a programmatic jump)
  };
  align();
  let ro = null;
  const stop = () => {
    ro?.disconnect();
    ro = null;
    for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.removeEventListener(t, stop);
  };
  for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.addEventListener(t, stop, { passive: true });
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => { if (sec.isConnected) align(); else stop(); });
    for (const c of el.children) ro.observe(c);
  }
  setTimeout(stop, 4000);
  return true;
}

export function render(el, m, h) {
  el.classList.add("cv-dock");
  el.style.setProperty("--sc", css(m.stateRGB));
  el.innerHTML = header(m) + citizens(m) + economy(m) + resources(m) + compare(m) + footer(m);
  el.scrollTop = 0;

  el.querySelector("[data-close]").onclick = () => h.onClose();
  el.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => h.onState(+b.dataset.state)));
  el.querySelector("[data-pedia]").onclick = (e) => { e.preventDefault(); h.onPedia(); };

  // Sites: hover lights the hex on the map, click flies there.
  el.querySelectorAll("[data-site]").forEach((b) => {
    const s = m.sites[+b.dataset.site];
    b.onclick = () => h.onSite(s);
    b.onmouseenter = b.onfocus = () => h.onSiteHover(s);
    b.onmouseleave = b.onblur = () => h.onSiteHover(null);
  });

  // Compare: metric sets and peer links (delegated, the table is re-rendered).
  const cmp = el.querySelector("[data-compare]");
  el.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
    el.querySelectorAll("[data-set]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    cmp.innerHTML = compareTable(m, b.dataset.set);
  }));
  cmp.addEventListener("click", (e) => {
    const b = e.target.closest("[data-peer]");
    if (b) h.onPeer(b.dataset.peer);
  });

  // Tabs scroll to their section; the active tab follows the scroll position.
  const nav = el.querySelector(".cv-tabs");
  const tabs = [...el.querySelectorAll("[data-tab]")];
  const secs = tabs.map((t) => el.querySelector(`[data-sec="${t.dataset.tab}"]`));
  tabs.forEach((t, k) => (t.onclick = () => {
    const top = secs[k].offsetTop - nav.offsetHeight - 4;
    el.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
  const spy = () => {
    const y = el.scrollTop + nav.offsetHeight + 24;
    let k = 0;
    secs.forEach((s, j) => { if (s.offsetTop <= y) k = j; });
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) k = secs.length - 1;
    tabs.forEach((t, j) => t.classList.toggle("on", j === k));
  };
  el.onscroll = spy;
  spy();

  h.onDistricts?.([]);
}
