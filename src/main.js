import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';

const LEVELS = [
  { max: 0, label: 'Distant', color: '#efe6d4' },
  { max: 1, label: 'Peripheral', color: '#d4bc6a' },
  { max: 2, label: 'Notable', color: '#c47a3a' },
  { max: 3, label: 'High', color: '#a33b2a' },
  { max: 4, label: 'Severe', color: '#4e1e28' },
];

const SITE_COLORS = {
  industry: '#4e1e28',
  discharge: '#1a4650',
  port: '#3a342c',
  oasis: '#1d4a32',
  storage: '#8a5a12',
};

const panel = {
  intro: document.querySelector('#intro'),
  themes: document.querySelector('#themes'),
  themeText: document.querySelector('#theme-text'),
  legend: document.querySelector('#legend'),
  list: document.querySelector('#list'),
  detail: document.querySelector('#detail'),
  sources: document.querySelector('#sources'),
};

const state = {
  theme: 'overall',
  selectedId: null,
  selectedSite: null,
  satelliteOn: false,
};

const [boundaries, cities, governorate, pollution] = await Promise.all([
  fetch('/data/gabes-delegations.geojson').then((response) => response.json()),
  fetch('/data/gabes-cities.json').then((response) => response.json()),
  fetch('/data/gabes-governorate.json').then((response) => response.json()),
  fetch('/data/pollution.json').then((response) => response.json()),
]);

panel.intro.textContent = pollution.about;

const map = L.map('map', { zoomControl: true, minZoom: 8 }).setView([33.9, 10.05], 9);

L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}', {
  attribution: 'Map &copy; Esri &mdash; National Geographic',
  maxZoom: 16,
}).addTo(map);

function levelFor(score) {
  return LEVELS.find((level) => score <= level.max) ?? LEVELS[0];
}

function themeOf() {
  return pollution.themes.find((theme) => theme.id === state.theme);
}

function distanceOf(id) {
  return pollution.delegations[id]?.distance?.[state.theme] ?? null;
}

// Score = which proximity band the measured distance falls into. Bands live in
// the theme's metric (public/data/pollution.json), so the rule is visible there.
function scoreOf(id) {
  const d = distanceOf(id);
  if (d == null) return 0;
  const bands = themeOf().metric.thresholds;
  const index = bands.findIndex((band) => d <= band);
  return index === -1 ? 0 : 4 - index;
}

function styleFeature(feature) {
  const selected = feature.properties.id === state.selectedId;
  const level = levelFor(scoreOf(feature.properties.id));
  return {
    color: selected ? '#1c1915' : '#fffaf3',
    weight: selected ? 2.4 : 1,
    fillColor: level.color,
    fillOpacity: state.satelliteOn ? 0 : 0.78,
  };
}

const layer = L.geoJSON(boundaries, {
  style: styleFeature,
  onEachFeature(feature, leafletLayer) {
    leafletLayer.on('click', () => selectDelegation(feature.properties.id));
    leafletLayer.on('mouseover', () => {
      if (feature.properties.id !== state.selectedId) leafletLayer.setStyle({ weight: 2.2, color: '#1c1915' });
    });
    leafletLayer.on('mouseout', () => leafletLayer.setStyle(styleFeature(feature)));
  },
}).addTo(map);

map.fitBounds(layer.getBounds(), { padding: [28, 28] });

const labels = L.layerGroup();
const places = L.layerGroup();
const sites = L.layerGroup().addTo(map);

for (const feature of boundaries.features) {
  const { label_lat: lat, label_lon: lon, name_fr: name } = feature.properties;
  if (lat == null || lon == null) continue;
  L.marker([lat, lon], {
    interactive: false,
    icon: L.divIcon({ className: 'map-label', html: name, iconSize: [80, 16], iconAnchor: [40, 8] }),
  }).addTo(labels);
}

for (const city of cities) {
  L.circleMarker([city.lat, city.lon], {
    radius: city.place === 'city' ? 5 : 3.5,
    color: '#1c1915',
    weight: 1,
    fillColor: '#fbf7f1',
    fillOpacity: 1,
  })
    .bindTooltip(`${city.name_fr} · ${city.name_ar}`, { direction: 'top', offset: [0, -4] })
    .addTo(places);
}
places.addTo(map);

function renderSites() {
  sites.clearLayers();
  for (const site of pollution.sites) {
    const color = SITE_COLORS[site.kind] ?? '#1c1915';
    const marker = L.marker([site.lat, site.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="site-pin" style="background:${color}"></div>`,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        }),
    });
    marker.bindPopup(`<strong>${site.name}</strong><br>${site.summary}`);
    marker.on('click', () => selectSite(site.id));
    marker.addTo(sites);
  }
}
renderSites();

function renderThemes() {
  panel.themes.replaceChildren(
    ...pollution.themes.map((theme) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = theme.label;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(theme.id === state.theme));
      button.addEventListener('click', () => {
        state.theme = theme.id;
        renderThemes();
        renderLegend();
        renderList();
        layer.setStyle(styleFeature);
        if (state.selectedId) showDelegation(state.selectedId);
      });
      return button;
    }),
  );
  const theme = themeOf();
  panel.themeText.textContent = `${theme.text} Scored by ${theme.metric.label} \u2014 the straight-line distance, in kilometres, from the delegation to that source.`;
}

function renderLegend() {
  const theme = themeOf();
  const bands = theme.metric.thresholds;
  const unit = theme.metric.unit;
  const title = document.createElement('p');
  title.className = 'legend-title';
  title.textContent = `Distance to ${theme.metric.label}`;
  const list = document.createElement('ol');
  list.className = 'scale';
  for (const level of LEVELS) {
    const range = level.max === 0 ? `> ${bands[3]} ${unit}` : `\u2264 ${bands[4 - level.max]} ${unit}`;
    const item = document.createElement('li');
    item.innerHTML = `<i class="swatch" style="background:${level.color}"></i><span>${level.label} <em>${range}</em></span>`;
    list.append(item);
  }
  const caption = document.createElement('p');
  caption.className = 'legend-note';
  caption.textContent = `Proximity band of the measured distance to the ${theme.metric.label.toLowerCase()}. ${theme.metric.note} The exact value is shown for each delegation.`;
  panel.legend.replaceChildren(title, list, caption);
}

function renderList() {
  const features = [...boundaries.features].sort((a, b) => scoreOf(b.properties.id) - scoreOf(a.properties.id));
  panel.list.replaceChildren(
    ...features.map((feature) => {
      const { id, name_fr: nameFr, name_ar: nameAr, population_2024: population } = feature.properties;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = id === state.selectedId ? 'active' : '';
      const level = levelFor(scoreOf(id));
      button.innerHTML = `<i class="dot" style="background:${level.color}"></i>
        <span><b>${nameFr}</b><span class="name-ar">${nameAr}</span></span>
        <span class="score-label">${level.label}<br>${population.toLocaleString('en')} people</span>`;
      button.addEventListener('click', () => selectDelegation(id));
      return button;
    }),
  );
}

function selectDelegation(id) {
  state.selectedId = id;
  state.selectedSite = null;
  layer.setStyle(styleFeature);
  renderList();
  showDelegation(id);
  const feature = boundaries.features.find((item) => item.properties.id === id);
  const bounds = L.geoJSON(feature).getBounds();
  map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
}

function showDelegation(id) {
  const feature = boundaries.features.find((item) => item.properties.id === id);
  const row = pollution.delegations[id];
  const level = levelFor(scoreOf(id));
  const theme = pollution.themes.find((item) => item.id === state.theme);
  const distance = distanceOf(id);
  panel.detail.hidden = false;
  panel.detail.innerHTML = `
    <p class="kind">${theme.label} · ${level.label}</p>
    <h2>${feature.properties.name_fr}</h2>
    <p class="meta">${feature.properties.name_ar} · ${feature.properties.area_km2.toLocaleString('en')} km² · ${feature.properties.population_2024.toLocaleString('en')} inhabitants (2024 census, map-tunisia)</p>
    <p class="metric">${theme.metric.label}: <b>${distance == null ? '—' : `${distance} ${theme.metric.unit}`}</b> — ${level.label.toLowerCase()} band.</p>
    <p>${row?.note ?? 'No note yet. Add one in public/data/pollution.json.'}</p>`;
}

function selectSite(id) {
  const site = pollution.sites.find((item) => item.id === id);
  state.selectedSite = id;
  state.selectedId = null;
  layer.setStyle(styleFeature);
  renderList();
  panel.detail.hidden = false;
  panel.detail.innerHTML = `
    <p class="kind">${site.kind}</p>
    <h2>${site.name}</h2>
    <p>${site.summary}</p>
    <ul>${site.impacts.map((impact) => `<li>${impact}</li>`).join('')}</ul>`;
}

function renderSources() {
  panel.sources.innerHTML = `<p><b>${governorate.name_fr}</b> · ${governorate.name_ar} · ${governorate.population_2024.toLocaleString('en')} inhabitants · ${governorate.area_km2.toLocaleString('en')} km²</p>
    <p><b>How the scores are derived.</b> ${pollution.scoring.method}</p>
    <p><b>Inputs.</b> ${pollution.scoring.inputs.join(' ')}</p>
    <p>Edit the sites, sources and thresholds in <code>public/data/pollution.json</code>, then refresh.</p>
    <ul>${pollution.sources.map((source) => `<li><a href="${source.url}" target="_blank" rel="noreferrer">${source.title}</a></li>`).join('')}</ul>`;
}

document.querySelector('#toggle-sites').addEventListener('change', (event) => {
  if (event.target.checked) sites.addTo(map);
  else map.removeLayer(sites);
});

document.querySelector('#toggle-places').addEventListener('change', (event) => {
  if (event.target.checked) places.addTo(map);
  else map.removeLayer(places);
});

renderThemes();
renderLegend();
renderList();
renderSources();
labels.addTo(map);

// ---------- Sentinel-5P TROPOMI tropospheric columns (NASA GIBS, no key) ----------
// from/to are the real archive range of each layer on NASA GIBS (the last day
// is not always usable: NO₂ stops at 2026-12-02 and SO₂'s final day is blank,
// so SO₂ defaults to its last day that actually carries data).
const SAT = {
  no2: {
    id: 'TROPOMI_L2_Nitrogen_Dioxide_Tropospheric_Column',
    label: 'NO₂ tropospheric column',
    from: '2023-09-01',
    to: '2026-12-02',
    legend: 'https://gibs.earthdata.nasa.gov/legends/OMI_Nitrogen_Dioxide_Tropo_Column_H.png',
  },
  so2: {
    id: 'TROPOMI_L2_Sulfur_Dioxide_Total_Vertical_Column',
    label: 'SO₂ total vertical column',
    from: '2018-05-07',
    to: '2026-11-12',
    legend: 'https://gibs.earthdata.nasa.gov/legends/OMI_SO2_Lower_Troposphere_H.png',
  },
};
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

const satState = { choice: 'none', time: SAT.no2.to, opacity: 0.8 };
const satDate = document.querySelector('#sat-date');
const satOpacity = document.querySelector('#sat-opacity');
const satLegend = document.querySelector('#sat-legend');
let satLayer = null;

// The raster sits in its own pane just below the delegation outlines, and the
// pane is clipped to the delegation polygons, so the satellite colour reads as
// the fill of those polygons and nothing else on the map changes.
map.createPane('satellite');
const satPane = map.getPane('satellite');
satPane.style.zIndex = 390;
satPane.style.pointerEvents = 'none';

// The clip path is written in the pane's own coordinates, which equal Leaflet
// layer points (the pane sits at the origin of the map pane), so the tiles and
// the clip stay aligned at every zoom and pan.
const SVG_NS = 'http://www.w3.org/2000/svg';
const clipSvg = document.createElementNS(SVG_NS, 'svg');
clipSvg.setAttribute('aria-hidden', 'true');
Object.assign(clipSvg.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0', pointerEvents: 'none' });
const clipShape = document.createElementNS(SVG_NS, 'clipPath');
clipShape.setAttribute('id', 'delegation-clip');
clipShape.setAttribute('clipPathUnits', 'userSpaceOnUse');
const clipPath = document.createElementNS(SVG_NS, 'path');
clipShape.append(clipPath);
clipSvg.append(clipShape);
map.getContainer().append(clipSvg);
satPane.style.clipPath = 'url(#delegation-clip)';

function ringPath(ring) {
  let d = '';
  ring.forEach(([lng, lat], index) => {
    const point = map.latLngToLayerPoint([lat, lng]);
    d += `${index === 0 ? 'M' : 'L'}${Math.round(point.x)} ${Math.round(point.y)}`;
  });
  return `${d}Z`;
}

function geometryPath(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map(ringPath).join('')).join('');
}

function drawClip() {
  clipPath.setAttribute('d', boundaries.features.map((feature) => geometryPath(feature.geometry)).join(''));
}
drawClip();
map.on('move zoomend resize viewreset', drawClip);

function renderSatellite() {
  if (satLayer) { map.removeLayer(satLayer); satLayer = null; }
  state.satelliteOn = satState.choice !== 'none';
  layer.setStyle(styleFeature);
  if (satState.choice === 'none') { satLegend.removeAttribute('src'); return; }
  const cfg = SAT[satState.choice];
  const url = `${GIBS}/${cfg.id}/default/${satState.time}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`;
  satLayer = L.tileLayer(url, {
    pane: 'satellite',
    maxNativeZoom: 6,
    maxZoom: 16,
    opacity: satState.opacity,
    attribution: 'Sentinel-5P TROPOMI &copy; ESA (modified Copernicus data) &middot; NASA GIBS',
  }).addTo(map);
  satLegend.src = cfg.legend;
}

satDate.min = SAT.no2.from;
satDate.max = SAT.no2.to;
satDate.value = satState.time;

for (const input of document.querySelectorAll('input[name="sat-layer"]')) {
  input.addEventListener('change', () => {
    satState.choice = input.value;
    if (input.value !== 'none') {
      const cfg = SAT[input.value];
      satState.time = cfg.to;
      satDate.min = cfg.from;
      satDate.max = cfg.to;
      satDate.value = satState.time;
    }
    renderSatellite();
  });
}

satDate.addEventListener('change', () => {
  if (!satDate.value) return;
  satState.time = satDate.value;
  renderSatellite();
});

satOpacity.addEventListener('input', () => {
  satState.opacity = Number(satOpacity.value);
  if (satLayer) satLayer.setOpacity(satState.opacity);
});

renderSatellite();
