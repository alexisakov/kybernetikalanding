import { css } from "../color.js";
import { esc, popShort } from "../format.js";
import { isCapital } from "../world.js";
import { yieldGrid, amenities, industries, peoples, gdpRow, popLine, growthSpan, showPanel } from "./infoPanel.js";

/**
 * Opens the panel for state `idx` (index into world.json states / states.json).
 * ctx: {w, nation, states (states.json or null), cities, onClose, onPedia, onCity(city)}
 */
export function openStatePanel(idx, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const geo = w.raw.states[idx] || {};
  // states.json is in the same order as world.json states; fall back to matching by fips.
  let st = ctx.states?.[idx];
  if (st && geo.fips && st.fips && st.fips !== geo.fips) st = ctx.states.find((s) => s.fips === geo.fips);
  st = st || { ...geo };
  const name = st.name || geo.name || "Region";
  const abbr = st.abbr || geo.abbr || "";
  const count = ctx.states?.length || w.raw.states.length;

  const cities = (ctx.cities || []).filter((c) => (c.states || []).includes(abbr)).slice(0, 8);
  const cityRows = cities.length
    ? `<div class="city-list">${cities
        .map((c) => {
          const multi = (c.states || []).length > 1 ? `<span class="muted"> · ${esc(c.states.join("–"))}</span>` : "";
          return `<button class="city-row" data-city="${esc(c.id)}" title="${esc(c.full || c.name)}">
            <span class="cr-name">${isCapital(c) ? "★ " : ""}${esc(c.name)}${multi}</span>
            <span class="cr-pop">${popShort(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`;
        })
        .join("")}</div>`
    : `<p class="muted">No city of 50,000 or more in the census data for this region.</p>`;

  const hasEcon = st.population != null || Object.values(st.yields || {}).some((v) => v != null);
  showPanel({
    kind: "state",
    stripe: css(w.stateColor[idx] || [190, 190, 190]),
    title: name,
    sub: `${esc(geo.name_ru || "")}<br>${esc(abbr)}${geo.fips ? ` · code ${esc(geo.fips)}` : ""}${geo.kind ? ` · ${esc(geo.kind)}` : ""}${geo.district ? ` · ${esc(geo.district)} federal district` : ""}`,
    headExtra: hasEcon ? popLine(st, growthSpan(st, n)) : "",
    sections: [
      hasEcon && st.yields && { title: "Yields · rank among regions", html: `<div class="yield-grid">${yieldGrid(nation, st.yields, st.ranks, count)}</div>` },
      hasEcon && { title: "Living standards", html: amenities(st, n) + gdpRow(st) },
      hasEcon && st.output && { title: "Output by sector", html: industries(st, nation, 8) },
      st.census?.peoples && { title: "Peoples · 2021 census", html: peoples(st.census) },
      { title: "Biggest cities", html: cityRows },
      !hasEcon && { title: "Data", html: `<p class="muted">No figures: this region is in neither the 2021 census nor Rosstat's regional yearbook.</p>` },
    ],
    foot: `Source: ${esc(nation.vintage)}; census 2020–2021. Ranks are among the regions with a figure (1 = largest). ×N = N times the national figure per resident.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        b.onclick = () => {
          const c = ctx.cities.find((x) => x.id === b.dataset.city);
          if (c) ctx.onCity(c);
        };
      });
    },
  });
}
