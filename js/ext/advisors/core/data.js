// The advisors' data model: three "levels" (states, metros, counties) of rows with typed fields, plus the links
// between rows and the hex map (row → highlight, cell → row). Built once from app.data (counties.json optional).
//
//   level = {id, label, noun, rows: [row], fields: [field], field(key), value(row, key),
//            highlight(rows, opts) → app.state.highlight, rowAtCell(cell) → row | null, focus(row), byKey: Map}
//   row   = {key, name, sub, level, ref, v: {fieldKey: value}}
//   field = {key, label, format, unit, higher_is, source, description, lens?, group, derived?}
import { fin, ratio } from "./util.js";
import { frameBox } from "./frame.js";

const COUNTY_LENS = {
  density: "density", russians: "russians", largest_people: "peoples", growth: "growth", births: "births", deaths: "deaths",
  forest: "forest", developed: "developed",
};
// Municipal measures are not rolled up to regions or cities: regions have Rosstat's own regional figures, and a
// city's municipality is one row of the municipal table.
const ROLLUP = [];
const APPROX = new Set();
const SUMS = [];
const LAND_KEYS = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"];
export const LAND_LABEL = {
  forest: "Forest", crop: "Cropland", pasture: "Field mosaic", grass: "Steppe & grass tundra", shrub: "Shrub tundra & scrub", wetland: "Wetland", developed: "Built-up",
};
export const LAND_COLOR = {
  forest: "#3f7a3a", crop: "#d2c457", pasture: "#93b852", grass: "#b9b06a", shrub: "#c9a874", wetland: "#4f9a86", developed: "#9a8f9e",
};
export { LAND_KEYS };

export function buildData(app) {
  const { cities = [], states = [], nation = {}, counties, resources, sources = [] } = app.data;
  const w = app.w;
  const grid = w.grid;
  const owner = w.raw.owner;
  const countyOf = w.raw.county || [];
  const n = grid.size;

  // --- cell indexes ---------------------------------------------------------------------------------------------
  const stateCells = new Map();
  const countyCells = new Map();
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (!(o >= 0)) continue;
    if (!stateCells.has(o)) stateCells.set(o, []);
    stateCells.get(o).push(i);
    const c = countyOf[i];
    if (c >= 0) {
      if (!countyCells.has(c)) countyCells.set(c, []);
      countyCells.get(c).push(i);
    }
  }
  // cell → metro: footprints, smaller metros first so a bigger metro's majority wins; then every city's own cell.
  const cellMetro = new Map();
  for (let k = cities.length - 1; k >= 0; k--) for (const cell of cities[k].footprint || []) cellMetro.set(cell, cities[k]);
  for (const c of cities) if (c.cell != null) cellMetro.set(c.cell, c);

  const srcTitle = new Map(sources.map((s) => [s.id, s]));
  const nat = nation.nation || {};
  const vintage = nation.vintage || "Rosstat";
  const countyVintage = counties?.vintage || "Census 2020–2021";

  // --- fields ---------------------------------------------------------------------------------------------------
  const F = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: o.higher_is || "neutral", source: o.source || "", description: o.description || "", lens: o.lens || null, group: o.group || "Economy", derived: !!o.derived });
  const yieldFmt = (y) => (y.unit === "rub" ? "money" : "int");
  const econFields = (src) => [
    F("population", "Population", "int", { unit: "people", source: src, group: "People", description: "Residents: Rosstat's end-of-year estimate for regions, the 2020–2021 census for cities.", lens: "density" }),
    F("growth", "Growth", "signed", { unit: "population change", higher_is: "neutral", source: src, group: "People", description: `Population change ${(nat.growth_years || []).join("–")} (Rosstat estimates; for a city, its municipality).`, lens: "growth" }),
    F("gdp", "GRP", "money", { unit: "₽ per year", source: src, description: `${nation.gdp_vintage || "Rosstat"}: gross regional product in current rubles. Regions only.` }),
    F("gdp_pc", "GRP per person", "rub", { unit: "₽ per resident", higher_is: "good", source: src, description: "Gross regional product per resident (Rosstat).", lens: "grp" }),
    F("median_income", "Median income", "rub", { unit: "₽ per person a month", higher_is: "good", source: src, group: "Prosperity", description: "Median money income per person per month (Rosstat).", lens: "income" }),
    F("income", "Average income", "rub", { unit: "₽ per person a month", higher_is: "good", source: src, group: "Prosperity", description: "Average money income per person per month (Rosstat)." }),
    F("wage", "Wage", "rub", { unit: "₽ a month", higher_is: "good", source: src, group: "Prosperity", description: "Average monthly wage in organisations (Rosstat).", lens: "wage" }),
    F("home_price", "Home price", "rub", { unit: "₽ per m²", source: src, group: "Prosperity", description: "Average price of a square metre of an existing home (Rosstat).", lens: "home" }),
    F("affordability", "m² per yearly wage", "ratio", { unit: "m² a year's average wage buys", higher_is: "good", group: "Prosperity", description: "Average wage × 12 ÷ price of a square metre of an existing home.", derived: true }),
    F("poverty", "Poverty", "pct", { unit: "below the poverty line", higher_is: "bad", source: src, group: "Prosperity", description: "Share of residents with money income below the official poverty line (Rosstat).", lens: "poverty" }),
    F("unemployment", "Unemployment", "pct", { unit: "unemployed ÷ labour force", higher_is: "bad", source: src, group: "Prosperity", description: "Unemployment rate, labour force survey (Rosstat).", lens: "unemployment" }),
    F("life_expectancy", "Life expectancy", "years", { unit: "years", higher_is: "good", source: src, group: "People", description: "Life expectancy at birth (Rosstat).", lens: "life" }),
    F("urban", "Urban share", "pct", { unit: "residents in towns", source: src, group: "People", description: "Share of residents living in urban settlements (Rosstat).", lens: "urban" }),
    F("employed", "Employed", "int", { unit: "people", source: src, description: "Average annual number of people employed (Rosstat)." }),
    ...(nation.yields || []).filter((y) => y.key !== "gold").map((y) => F(`y_${y.key}`, y.label, yieldFmt(y), { unit: y.unit === "rub" ? "₽" : y.unit, source: src, group: "Yields", description: y.description })),
  ];
  const rollupFields = () => counties ? [...ROLLUP.map((k) => {
    const f = counties.fields.find((x) => x.key === k);
    if (!f) return null;
    const approx = APPROX.has(k);
    return F(k, f.label + (approx ? " ≈" : ""), f.format, {
      unit: f.unit, higher_is: f.higher_is, source: f.source || "acs_5yr", group: groupOf(k), lens: COUNTY_LENS[k],
      description: k === "density" ? `Residents ÷ land area, summed over member counties (${countyVintage}).`
        : `${f.description} Rolled up from counties as a population-weighted mean${approx ? " (an approximation: not the area's own figure)" : ""}${f.source === "acs_5yr" || !f.source ? ` (${countyVintage})` : ""}.`,
      derived: true,
    });
  }), ...SUMS.flatMap(([n, p]) => {
    const fn = counties.fields.find((x) => x.key === n), fp = counties.fields.find((x) => x.key === p);
    if (!fn || !fp) return [];
    return [
      F(n, fn.label, fn.format, { unit: fn.unit, source: fn.source, group: groupOf(n), description: `${fn.description} Summed over member counties (${countyVintage}).`, derived: true }),
      F(p, fp.label, fp.format, { unit: fp.unit, source: fp.source, group: groupOf(p), lens: COUNTY_LENS[p], description: `${fp.description} Summed counts over member counties ÷ their summed base populations (${countyVintage}).`, derived: true }),
    ];
  })].filter(Boolean) : [];

  // --- roll-ups from counties -------------------------------------------------------------------------------------
  const roll = { states: new Map(), metros: new Map() };
  const cRows = [];
  if (counties) {
    const col = Object.fromEntries(counties.columns.map((k, j) => [k, j]));
    counties.rows.forEach((r, i) => cRows.push({ r, i }));
    const add = (map, key, r) => {
      if (key == null) return;
      let a = map.get(key);
      if (!a) map.set(key, (a = { pop: 0, land: 0, s: {}, wt: {}, n: {}, d: {}, dn: {}, dp: {}, zp: {} }));
      const pop = r[col.population];
      if (fin(pop)) a.pop += pop;
      if (fin(r[col.land_km2])) a.land += r[col.land_km2];
      for (const k of ROLLUP) {
        if (k === "density") continue;
        const v = r[col[k]];
        if (fin(v) && fin(pop) && pop > 0) {
          a.s[k] = (a.s[k] || 0) + v * pop;
          a.wt[k] = (a.wt[k] || 0) + pop;
        }
      }
      for (const [n, p] of SUMS) {
        if (col[n] == null) continue;
        const c = r[col[n]], s = col[p] != null ? r[col[p]] : null;
        if (!fin(c)) continue;
        a.n[n] = (a.n[n] || 0) + c;
        // A county with a zero count (share 0) has no implied base: it is estimated from its population at the
        // base-to-population ratio of the other counties (if every county is zero the share stays null, not 0).
        if (fin(s) && s > 0) {
          a.d[n] = (a.d[n] || 0) + c / s;
          a.dn[n] = (a.dn[n] || 0) + c;
          if (fin(pop)) a.dp[n] = (a.dp[n] || 0) + pop;
        } else if (c === 0 && fin(pop)) a.zp[n] = (a.zp[n] || 0) + pop;
      }
    };
    for (const { r } of cRows) {
      add(roll.states, r[col.state], r);
      add(roll.metros, r[col.cbsa], r);
    }
  }
  const rolled = (map, key) => {
    const a = map.get(key);
    const out = {};
    if (!a) return out;
    out.density = a.land > 0 ? a.pop / a.land : null;
    out.land_km2 = a.land || null;
    for (const k of ROLLUP) if (k !== "density") out[k] = a.wt[k] ? a.s[k] / a.wt[k] : null;
    for (const [n, p] of SUMS) {
      out[n] = a.n[n] ?? null;
      const zeroBase = a.zp[n] && a.dp[n] ? (a.zp[n] * a.d[n]) / a.dp[n] : 0;
      out[p] = a.d[n] > 0 ? a.dn[n] / (a.d[n] + zeroBase) : null;
    }
    return out;
  };

  const econValues = (o) => ({
    population: o.population ?? null,
    growth: o.growth ?? null,
    gdp: o.gdp ?? o.yields?.gold ?? null,
    gdp_pc: o.gdp_per_capita ?? ratio(o.gdp ?? o.yields?.gold, o.population),
    median_income: o.median_income ?? null,
    income: o.income ?? null,
    wage: o.wage ?? null,
    home_price: o.home_price ?? null,
    affordability: ratio(o.wage != null ? o.wage * 12 : null, o.home_price),
    poverty: o.poverty ?? null,
    unemployment: o.unemployment ?? null,
    life_expectancy: o.life_expectancy ?? null,
    urban: o.urban ?? null,
    employed: o.employed ?? null,
    ...Object.fromEntries((nation.yields || []).filter((y) => y.key !== "gold").map((y) => [`y_${y.key}`, o.yields?.[y.key] ?? null])),
  });

  // --- resources by place ---------------------------------------------------------------------------------------
  const items = resources?.items || [];
  const typeById = new Map((resources?.types || []).map((t) => [t.id, t]));
  const mwByMetro = new Map();
  items.forEach((it) => {
    if (typeById.get(it.type)?.unit !== "MW" || !fin(it.value) || !it.cbsa) return;
    mwByMetro.set(it.cbsa, (mwByMetro.get(it.cbsa) || 0) + it.value);
  });

  // --- states ---------------------------------------------------------------------------------------------------
  const stateRows = (Array.isArray(states) ? states : []).map((s, idx) => ({
    key: s.abbr, name: s.name, sub: s.abbr, level: "states", ref: idx,
    v: {
      name: s.name, abbr: s.abbr, ...econValues(s), ...rolled(roll.states, s.abbr),
      ...Object.fromEntries(LAND_KEYS.map((k) => [`land_${k}`, s.land?.[k] ?? null])),
      energy_mw: s.power_capacity_mw ?? null, land_km2: s.area_km2 ?? null, district: s.district || null, kind: s.kind || null,
      density: s.population != null && s.area_km2 ? s.population / s.area_km2 : null,
    },
  }));
  const landFields = LAND_KEYS.map((k) => F(`land_${k}`, LAND_LABEL[k], "pct", { unit: "share of land", source: "landcover", group: "Land", description: `Share of the land in ${LAND_LABEL[k].toLowerCase()} (MODIS land cover, mean over the region's hexes).`, derived: true }));
  const energyField = F("energy_mw", "Power capacity", "mw", { unit: "MW", source: "tochno_regions_collection", group: "Energy", description: "Installed capacity of power plants (Rosstat).", derived: false });
  const states_ = makeLevel({
    id: "states", label: "Regions", noun: "region",
    rows: stateRows,
    fields: [F("name", "Region", "text", { group: "Name" }), F("district", "Federal district", "text", { group: "Name" }), F("kind", "Kind", "text", { group: "Name" }), ...econFields("tochno_regions_collection"), F("density", "Density", "float", { unit: "people / km²", group: "People", derived: true, lens: "density", description: "Residents ÷ area." }), F("land_km2", "Area", "km2", { unit: "km²", source: "ru_regions", group: "Land", derived: true, description: "Area of the region's hexes on this map (about 1,624 km² each): close to, but not, the official area." }), ...landFields, energyField],
    highlight: (rows) => ({ states: new Set(rows.map((r) => r.ref)) }),
    rowAtCell: (cell, byKey) => (owner[cell] >= 0 ? stateRows[owner[cell]] || null : null),
    focus: (row) => app.selectState(row.ref, { fly: true }),
    cellsOf: (row) => stateCells.get(row.ref) || [],
  });

  // --- metros ---------------------------------------------------------------------------------------------------
  const metroRows = cities.map((c) => ({
    key: c.id, name: c.name, sub: (c.states || []).join("–"), level: "metros", ref: c,
    v: {
      name: c.name, states: (c.states || []).join("–"), kind: c.capital ? "National capital" : c.region_capital ? "Regional capital" : c.metro === false ? "Town" : "Large city",
      ...econValues(c), mun_population: c.municipality?.population ?? null,
      births: c.municipality?.births ?? null, deaths: c.municipality?.deaths ?? null, migration: c.municipality?.migration ?? null,
      russians: c.municipality?.peoples?.top?.find((p) => p.name === "Russians")?.share ?? null,
      largest_people: c.municipality?.peoples?.top?.[0]?.name ?? null,
    },
  }));
  const metroByCity = new Map(metroRows.map((r) => [r.ref, r]));
  const metros = makeLevel({
    id: "metros", label: "Cities", noun: "city",
    rows: metroRows,
    fields: [F("name", "City", "text", { group: "Name" }), F("states", "Region", "text", { group: "Name" }), F("kind", "Type", "text", { group: "Name", description: "Large city = 100,000 residents or more in the census." }),
      ...econFields("tochno_allsettlements").filter((f) => !["gdp", "gdp_pc", "median_income", "income", "home_price", "affordability", "poverty", "unemployment", "life_expectancy", "urban", "employed"].includes(f.key) || cities.some((c) => c[f.key] != null)),
      F("mun_population", "Municipality", "int", { unit: "people", group: "People", source: "tochno_allsettlements", description: "Census population of the city's municipality." }),
      F("births", "Birth rate", "float", { unit: "per 1,000", group: "People", source: "tochno_mun_demography", lens: "births", description: "Births per 1,000 residents of the municipality." }),
      F("deaths", "Death rate", "float", { unit: "per 1,000", group: "People", higher_is: "bad", source: "tochno_mun_demography", lens: "deaths", description: "Deaths per 1,000 residents of the municipality." }),
      F("migration", "Net migration", "float", { unit: "per 1,000", group: "People", source: "tochno_mun_demography", description: "Arrivals minus departures per 1,000 residents of the municipality." }),
      F("russians", "Russians", "pct", { unit: "share of stated nationalities", group: "People", source: "tochno_allsettlements", lens: "russians", description: "Share of Russians among residents of the municipality who stated a nationality in the census." }),
      F("largest_people", "Largest people", "text", { group: "People", source: "tochno_allsettlements", lens: "peoples", description: "The group named most often in the census, in the municipality." })],
    highlight: (rows, o = {}) => {
      const cells = new Set();
      for (const r of rows) for (const c of r.ref.footprint || [r.ref.cell]) cells.add(c);
      return { cells, cities: rows.length <= (o.ringMax ?? 30) ? new Set(rows.map((r) => r.key)) : undefined };
    },
    rowAtCell: (cell) => { const c = cellMetro.get(cell); return c ? metroByCity.get(c) : null; },
    focus: (row) => app.selectCity(row.ref, { fly: true }),
    cellsOf: (row) => row.ref.footprint || [row.ref.cell],
  });

  // --- counties ---------------------------------------------------------------------------------------------------
  let counties_ = null;
  if (counties) {
    const cols = counties.columns;
    const cityName = new Map(cities.map((c) => [c.id, c.name]));
    // counties.json carries the faith_tradition category id; tables and filters read better with its name.
    const tradName = new Map((app.lensById?.get("faith_tradition")?.categories || []).map((c) => [c.id, c.name]));
    const countyRows = cRows.map(({ r, i }) => {
      const v = {};
      cols.forEach((k, j) => (v[k] = r[j]));
      v.metro = v.cbsa ? cityName.get(v.cbsa) || null : null;
      if (v.faith_tradition != null) v.faith_tradition = tradName.get(v.faith_tradition) || v.faith_tradition;
      return { key: v.geoid, name: shortCounty(v.name), full: v.name, sub: v.state, level: "counties", ref: i, v };
    });
    // counties.json rows follow world.json counties; map by geoid anyway in case they ever diverge.
    const worldIdx = new Map((w.raw.counties || []).map((c, k) => [c.geoid, k]));
    for (const row of countyRows) row.ref = worldIdx.get(row.key) ?? row.ref;
    const rowByWorld = new Map(countyRows.map((r) => [r.ref, r]));
    // Counties smaller than a hex own no cell: counties.json `cell` (the hex nearest the county's centre) stands in.
    const cellsOfRow = (r) => countyCells.get(r.ref) || (Number.isInteger(r.v.cell) ? [r.v.cell] : []);
    const fields = counties.fields.filter((f) => f.key !== "cbsa" && f.key !== "geoid" && f.key !== "cell").map((f) => ({
      ...F(f.key, f.key === "name" ? "Municipality" : f.label, f.format, { unit: f.unit, higher_is: f.higher_is, source: f.source, description: f.description, lens: COUNTY_LENS[f.key], group: groupOf(f.key) }),
    }));
    fields.splice(2, 0, F("metro", "City", "text", { group: "Name", description: "The biggest mapped city in the municipality, if any." }));
    counties_ = makeLevel({
      id: "counties", label: "Municipalities", noun: "municipality",
      rows: countyRows, fields,
      highlight: (rows) => {
        const cells = new Set();
        for (const r of rows) for (const c of cellsOfRow(r)) cells.add(c);
        return { cells };
      },
      rowAtCell: (cell) => (countyOf[cell] >= 0 ? rowByWorld.get(countyOf[cell]) || null : null),
      focus: (row) => {
        let cells = cellsOfRow(row);
        // A county smaller than a hex owns no cell: frame its metro instead, or open its state.
        if (!cells.length && row.v.cbsa) cells = cities.find((c) => c.id === row.v.cbsa)?.footprint || [];
        if (!cells.length) return app.selectState(row.v.state, { fly: true });
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of cells) {
          const x = grid.cx(c), y = grid.cy(c);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const R = grid.R * 6;
        frameBox(app, { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R }, { pad: 24, maxScale: 2.4 });
      },
      cellsOf: (row) => cellsOfRow(row),
    });
  }

  const countiesOffMap = counties_ ? counties_.rows.filter((r) => !counties_.cellsOf(r).length).length : 0; // no hex, not even a stand-in
  return {
    app, nation, nat, vintage, countyVintage, countiesOffMap,
    levels: { states: states_, metros, counties: counties_ },
    stateCells, countyCells, cellMetro, metroByCity,
    items, typeById,
    source: (id) => srcTitle.get(id) || null,
  };
}

/** "Los Angeles County" → "Los Angeles Co.", "Orleans Parish" → "Orleans Par." (tables and chart labels). */
export function shortCounty(name) {
  return String(name || "").replace(/ municipal district$/, " MD").replace(/ municipal okrug$/, " MO").replace(/ urban okrug$/, " UO");
}

function groupOf(k) {
  if (["population", "density", "growth", "births", "deaths", "migration", "russians", "largest_people", "largest_share"].includes(k)) return "People";
  if (["forest", "crop", "pasture", "developed", "land_km2"].includes(k)) return "Land";
  if (["name", "state", "metro"].includes(k)) return "Name";
  return "Other";
}

function makeLevel(def) {
  const fieldByKey = new Map(def.fields.map((f) => [f.key, f]));
  const byKey = new Map(def.rows.map((r) => [r.key, r]));
  return {
    ...def,
    byKey,
    field: (k) => fieldByKey.get(k) || null,
    value: (row, k) => row.v[k] ?? null,
    numericFields: () => def.fields.filter((f) => f.format !== "text"),
    /** Add fields after the fact (optional files that load on demand); a key already present is skipped. */
    addFields(list) {
      for (const f of list) {
        if (fieldByKey.has(f.key)) continue;
        def.fields.push(f);
        fieldByKey.set(f.key, f);
      }
    },
  };
}

// --- fields from files that load on demand ------------------------------------------------------------------------

export async function extendData() {
  return null;
}

export function rowsHighlight(level, rows, opts = {}) {
  if (!level || !rows || !rows.length) return null;
  const one = rows.length === 1 ? rows[0] : null;
  const label = opts.label ?? (one ? (one.level === "states" ? one.name : `${one.full || one.name}${one.sub ? `, ${one.sub}` : ""}`) : "");
  return { ...level.highlight(rows, opts), dimOthers: !!opts.dim, color: opts.color, label };
}
