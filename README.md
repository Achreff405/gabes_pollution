# Gabès — Pollution and its Impacts

An interactive web map of pollution pressure in the Gabès governorate (Tunisia).
For each of the 13 delegations it computes a transparent, distance-based score, and it
lets you overlay NASA satellite imagery (Sentinel-5P TROPOMI) clipped to the
municipal boundaries.

This README is the full technical breakdown of how the project works.

---

## 1. What the app is

A **static, single-page web map**. No backend, no database, no framework. It loads four
data files, draws them with Leaflet, and computes a pollution-pressure score per
delegation in the browser. It also overlays NASA satellite tiles clipped to the
municipal boundaries.

- **Build tool:** Vite 6
- **Language:** vanilla JavaScript (ES modules), no React/Vue
- **Mapping library:** Leaflet 1.9.4
- **Boundary data:** `map-tunisia` 1.4.0 (derived from OpenStreetMap, ODbL)
- **Output:** static files — hostable on any static host (GitHub Pages, Netlify…)

---

## 2. Project structure

```
scp/
├── index.html                 ← the single page (all markup)
├── package.json               ← deps + npm scripts
├── src/
│   ├── main.js                ← the whole application logic
│   └── style.css              ← the whole design system
├── scripts/
│   └── extract-gabes.mjs      ← one-off Node script: raw data → clean data
└── public/                    ← served as-is at the site root
    ├── data/
    │   ├── gabes-delegations.geojson   ← 13 polygons + attributes
    │   ├── gabes-cities.json           ← 12 towns
    │   ├── gabes-governorate.json      ← 1 governorate summary
    │   └── pollution.json              ← the indicator model (the "brain")
    └── images/                ← the four nitrate figures
```

Nothing in `public/` is processed by the bundler — it is copied to the build output
verbatim and fetched at runtime by URL (`/data/...`, `/images/...`).

---

## 3. Getting started

```bash
npm install       # install Leaflet + map-tunisia + Vite
npm run extract   # (only if you change the map-tunisia source data)
npm run dev       # dev server with hot reload
npm run build     # static output in dist/
npm run preview   # serve the built dist/ locally
```

| Script | Command | What it does |
|---|---|---|
| `extract` | `node scripts/extract-gabes.mjs` | Regenerates `public/data/*` from the `map-tunisia` package |
| `dev` | `vite` | Dev server with hot reload |
| `build` | `vite build` | Produces the optimized static site in `dist/` |
| `preview` | `vite preview` | Serves the built `dist/` locally |

Why Vite matters here:

- It serves **ES modules natively** in dev, so `import L from 'leaflet'` works without a
  separate bundling step during development.
- It bundles Leaflet + the JS/CSS into hashed files for production.
- `import 'leaflet/dist/leaflet.css'` in `src/main.js` means the library's CSS is pulled
  into the bundle automatically — no manual `<link>`.

---

## 4. The data pipeline (`scripts/extract-gabes.mjs`)

`extract-gabes.mjs` is a **Node script run once** (not part of the website). It:

1. Reads four JSON files out of `node_modules/map-tunisia/dist/` — the
   medium-resolution delegation polygons, a delegations attribute table, a cities list,
   and a governorates list.
2. Filters everything to **`TN-81`** (the ISO code for the Gabès governorate).
3. Joins each polygon to its attribute row by `id` to attach `label_lon` / `label_lat`
   (the point where the name label should sit).
4. Writes three clean files into `public/data/`.

The result: the site ships **only the 13 Gabès delegations** (a few tens of KB) instead
of the whole country.

Why this matters: it separates **data preparation** (offline, Node) from **the app**
(runtime, browser). The browser never downloads the full Tunisia dataset.

`pollution.json` is **hand-authored**, not generated: it holds the five themes, their
metric definitions, the 13 delegation notes/distances, the five mapped sites, the source
list, and the scoring method.

---

## 5. Application architecture (`src/main.js`)

There is **no framework** — the pattern is *state + render functions + re-render on
change*, which is the same idea React formalises, done by hand.

### 5.1 One state object

The entire mutable UI state lives in one place:

```js
const state = { theme: 'overall', selectedId: null, selectedSite: null, satelliteOn: false };
```

Every interaction mutates `state`, then calls the relevant render function. There is no
other source of truth.

### 5.2 Load the data

All four files are fetched **in parallel** with `Promise.all`, using **top-level
`await`** (valid in ES modules):

```js
const [boundaries, cities, governorate, pollution] = await Promise.all([...]);
```

### 5.3 Render functions

Each piece of UI is produced by a function that rebuilds its DOM subtree from `state` +
data:

- `renderThemes()` — builds the tab buttons from `pollution.themes`.
- `renderLegend()` — builds the colour scale from the theme's bands.
- `renderList()` — sorts delegations by score and rebuilds the list.
- `renderSites()` — places the site pins.
- `renderSatellite()` — adds/removes the satellite tile layer.
- `renderSources()` — fills the footer.

They use `replaceChildren(...)` and `createElement` — plain DOM APIs, no `innerHTML`
string-building except for small controlled snippets. That keeps the code safe (no
injection) and explicit.

### 5.4 The event flow

Typical interaction (clicking a theme tab):

```
click → state.theme = newTheme → renderThemes() + renderLegend() + renderList()
      → layer.setStyle(styleFeature) → if a delegation is open, showDelegation()
```

Leaflet layers don't re-render themselves, so after a state change we call
`layer.setStyle(styleFeature)` to **repaint every polygon** from the new scores.

---

## 6. The indicator model — the core logic

This is the project's actual "algorithm".

### 6.1 Five levels

```js
const LEVELS = [
  { max: 0, label: 'Distant',    color: '#efe6d4' },
  { max: 1, label: 'Peripheral', color: '#d4bc6a' },
  { max: 2, label: 'Notable',    color: '#c47a3a' },
  { max: 3, label: 'High',       color: '#a33b2a' },
  { max: 4, label: 'Severe',     color: '#4e1e28' },
];
```

### 6.2 Distance → score

```js
function scoreOf(id) {
  const d = distanceOf(id);
  if (d == null) return 0;
  const bands = themeOf().metric.thresholds;
  const index = bands.findIndex((band) => d <= band);
  return index === -1 ? 0 : 4 - index;
}
```

Read it as: find the **first band** the distance falls into; the earlier the band, the
closer the source, the higher the score (4 − index). If none matches (further than the
largest band), score = 0.

**Worked example — Ghanouch:** distance 2.1 km, bands `[5, 10, 20, 40]` → `2.1 ≤ 5` →
index 0 → score 4 → colour `#4e1e28` → "Severe".

### 6.3 Where the bands live

They are **data, not code** — in `public/data/pollution.json`. Each theme's
`metric.thresholds` array *is* the model. Changing a band is a data edit, no code change.

- `5 / 10 / 20 / 40` km for overall, air and sea
- `3 / 6 / 12 / 25` km for oasis and health

### 6.4 What the numbers are

Straight-line (geodesic) distance from the **nearest edge** of each delegation polygon
to a mapped source point, in km — precomputed and stored per delegation, per theme.

---

## 7. The map (Leaflet)

### 7.1 Base map and view

`L.map('map')` targets the `#map` div, then an Esri National Geographic tile layer is
added as the base. After the polygon layer is added, `map.fitBounds(layer.getBounds())`
frames exactly the 13 delegations on first load.

### 7.2 The choropleth

A `L.geoJSON` layer is built over the delegations. Two things to point out:

- **Styling is a function**, `styleFeature` — Leaflet calls it once per polygon and uses
  the returned object (`fillColor`, `fillOpacity`, `weight`, `color`).
- **Interactivity is attached per feature** via `onEachFeature`: `click` selects the
  delegation, `mouseover` / `mouseout` highlight it.

`styleFeature` also encodes the satellite behaviour: `fillOpacity: state.satelliteOn ? 0
: 0.78` — when the satellite layer is on, the polygons become **transparent so the
imagery shows through**.

### 7.3 Overlays

Three `L.layerGroup`s hold the extra layers:

- `labels` — delegation names, drawn as `L.divIcon` (HTML text labels).
- `places` — 12 towns as `L.circleMarker` with tooltips.
- `sites` — the five pollution sources as custom diamond pins.

The two checkboxes (`#toggle-sites`, `#toggle-places`) simply `addTo(map)` /
`removeLayer(...)` these groups.

### 7.4 Selection behaviour

`selectDelegation(id)` updates state, repaints the polygons, rebuilds the list, opens the
detail panel, and **zooms to that polygon** with `fitBounds(bounds, { maxZoom: 12 })`.

---

## 8. The satellite layer — the most technical part

### 8.1 The tile source

NASA GIBS, WMTS, **no API key**:

```
https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/
  {layerId}/default/{date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png
```

Two layers are available:

- `TROPOMI_L2_Nitrogen_Dioxide_Tropospheric_Column` (NO₂)
- `TROPOMI_L2_Sulfur_Dioxide_Total_Vertical_Column` (SO₂)

The `{date}` slot is an ISO day, so the layer becomes a **time slider**: the user picks a
day and the tiles for that day load.

`maxNativeZoom: 6` tells Leaflet to **upscale** the zoom-6 imagery beyond that, rather
than requesting tiles NASA doesn't serve — this is why the satellite looks blocky when
you zoom in (an honest limitation, also written in the on-page caption).

### 8.2 The clipping trick (the clever bit)

The requirement was: **the satellite colour must appear only inside the delegation
polygons, and nothing else on the map may change.**

Leaflet has no built-in "clip a raster to a polygon", so it is done manually:

1. A **dedicated map pane** is created and given `zIndex 390` — above the base tiles,
   below the polygon outlines. `pointerEvents = 'none'` so it never steals clicks.
2. An **SVG `clipPath`** is created in the map container and applied to the pane via
   `satPane.style.clipPath = 'url(#delegation-clip)'`.
3. `drawClip()` walks **every polygon in every delegation**, converts each vertex from
   latitude/longitude to **Leaflet layer pixel coordinates** (`map.latLngToLayerPoint`),
   and emits one big SVG path string (`M x y L x y … Z`).
4. Because the pane sits at the map's origin, **pixel coordinates and SVG coordinates
   coincide**, so tiles and clip stay aligned. `drawClip` is re-run on
   `move zoomend resize viewreset` so the clip follows every pan/zoom.

Net effect: the raster is drawn at full size, then masked to the union of the 13
polygons — visually, "the satellite fills the municipalities".

### 8.3 Controls

Three inputs drive `satState`:

- **radio** NO₂ / SO₂ / Off → switches layer and resets the date to that layer's archive
  end.
- **date** → sets the day, clamped between each layer's `from` / `to`.
- **range** → sets opacity (updated live with `satLayer.setOpacity`).

`renderSatellite()` is the single place that adds/removes the tile layer and swaps the
legend image, then calls `layer.setStyle(styleFeature)` so the polygons fade out when the
satellite comes on.

The legend PNGs are hosted by GIBS and swapped by `satLegend.src = cfg.legend`.

---

## 9. Accessibility and UX

- Semantic landmarks: `<main>`, `<header>`, `<section>`, `<footer>` in `index.html`.
- The theme tabs use `role="tablist"` / `role="tab"` with `aria-selected`.
- The satellite radios are wrapped in `role="radiogroup"` with a label.
- **All form controls have visible text labels**, and every image has an `alt`.
- `#detail` uses the `hidden` attribute for show/hide (not just CSS) — correct semantics.
- Custom checkboxes / radios get a `:focus-visible` outline.
- Figures are `<figure>` + `<figcaption>` with the source line and a link to the
  full-resolution PNG.
- Decorative SVG (the horizon sketch) and the colour bar are marked `aria-hidden="true"`.

---

## 10. Styling (`src/style.css`)

A single stylesheet organised as a **design system**, not ad-hoc rules:

- **Tokens** at the top: colours (`--ink`, `--rust`, `--palm`, `--gulf`, `--paper`…) and
  a spacing scale (`--s1`…`--s6`). Everything else references these, so the palette is
  changeable in one place.
- **Layout:** one scrolling document; `.map-section` is a CSS Grid with a 1.6fr/1fr split
  (map | controls).
- **Responsive:** a single breakpoint at 900 px stacks the map above its controls and
  shrinks the figures.
- **Leaflet theming:** the library's default look is overridden (square corners,
  paper-coloured popups, custom zoom bar) so it matches the editorial style.
- **Texture:** the paper grain is an inline SVG `feTurbulence` data-URI background — no
  image file needed.
- **The colour bar** at the top (`.inkbar`) is a CSS gradient reproducing the five score
  colours.

---

## 11. Data flow, end to end

```
map-tunisia (npm) ──extract-gabes.mjs──► public/data/*.geojson|json
                                                   │
                                      fetch on load (Promise.all)
                                                   ▼
                                            main.js  (state)
                    ┌──────────────────────────────┼──────────────────────────────┐
                 Leaflet map                    DOM panels                   satellite layer
        (choropleth via styleFeature)   (themes, legend, list, detail)   (GIBS tiles + SVG clip)
                                                   │
                                        user click / toggle → state →
                                        render functions → repaint
```

---

## 12. Extending the project

**To add a new pressure (e.g. a second plant):** add a coordinate entry to `sites` in
`public/data/pollution.json`, add its distances per delegation, and point a theme's
`metric.sources` at it. No JavaScript changes — the list, legend and colours all derive
from the data.

**To change the scoring bands:** edit the `metric.thresholds` arrays in
`public/data/pollution.json`. The legend, the list labels and the colours all update
automatically.

---

## 13. Honest limitations

- Distances are **straight-line only** — no wind, currents or terrain (documented in
  `pollution.json` and on the page).
- Site coordinates for the outfall are **approximate stand-ins**, not surveyed pipe
  positions.
- The satellite layer is a **regional view** (~5.5 × 3.5 km footprint) and the GIBS tiles
  are **false-colour renders, not values**.
- No tests, no backend, no user accounts — appropriate for a static visualisation.

---

## 14. Data sources and attribution

- Administrative boundaries: `map-tunisia`, derived from OpenStreetMap (ODbL).
- Satellite imagery: ESA Copernicus Sentinel-5P TROPOMI, served by NASA GIBS.
- Base map: Esri — National Geographic.
- Pollution figures and sites: see the source list rendered in the page footer
  (`pollution.json` → `sources`).

---

## 15. Acknowledgments

Socio-Cultural Project — Manouba School of Engineering.
Supervisor: Pr. Imen Labid.
Work by Mohamed Achref KhasKhoussi and Louay Akkari, 1st year Geospatial Informatics.
