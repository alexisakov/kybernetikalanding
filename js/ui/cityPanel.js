import { css } from "../color.js";
import { esc, int } from "../format.js";
import { isCapital } from "../world.js";
import { yieldGrid, amenities, industries, gdpRow, popLine, growthSpan, showPanel, hidePanel } from "./infoPanel.js";

/**
 * ctx: {w, nation, onClose, onPedia, onState(stateIndex)}
 */
export function openCityPanel(city, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const owner = city.cell != null ? w.raw.owner[city.cell] : -1;
  const col = css(w.stateColor[owner] || [190, 190, 190]);

  // The city's states as links to their state panels.
  const states = (city.states || [])
    .map((abbr) => ({ abbr, i: w.raw.states.findIndex((s) => s.abbr === abbr) }))
    .map(({ abbr, i }) => (i >= 0 && ctx.onState
      ? `<button class="chip" data-state="${i}" title="Open ${esc(w.raw.states[i].name)}">${esc(abbr)}</button>`
      : `<span class="chip">${esc(abbr)}</span>`))
    .join("");

  const growth = growthSpan(city, n);

  showPanel({
    kind: "city",
    stripe: col,
    title: city.name,
    titleHtml: `${isCapital(city) ? `<span class="cap" title="National capital">★</span> ` : ""}${esc(city.name)}`,
    sub: `${esc(city.full || "")}${city.region_capital && !city.capital ? " · regional capital" : ""}${states ? `<div class="chips">${states}</div>` : ""}`,
    headExtra: popLine(city, growth),
    sections: [
      city.data_note && { title: "Data", html: `<p class="muted">${esc(city.data_note)}</p>` },
      Object.values(city.yields || {}).some((v) => v != null) && { title: "Yields", html: `<div class="yield-grid">${yieldGrid(nation, city.yields)}</div>` },
      city.municipality && { title: "Municipality", html: `<div class="stat-row"><span class="sl">${esc(city.municipality.name)}</span><span><b>${int(city.municipality.population)}</b><span class="cmp">residents</span></span></div>
        <p class="muted">${esc(city.municipality.name_ru)} · OKTMO ${esc(city.municipality.geoid)}. Official statistics describe the municipality, not the city proper.</p>` },
      ["wage", "median_income", "home_price", "unemployment", "poverty"].some((k) => city[k] != null) && { title: "Living standards", html: amenities(city, n) },
      Object.values(city.output || {}).some((v) => v > 0) && { title: "Output by sector", html: industries(city, nation) },
    ],
    foot: city.data_note ? "Position entered by hand; shown as the region's administrative centre."
      : city.gdp != null ? `Population: 2020–2021 census (${esc(city.name_ru || "")}). A federal city is a region in its own right: the figures are its regional ones (${esc(nation.vintage)}).`
      : `Population: 2020–2021 census (${esc(city.name_ru || "")}). Rosstat publishes no gross product for cities, so a city has no Gold yield.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
    },
  });
}

export const closeCityPanel = hidePanel;
