import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';

const LEVELS = [
  { max: 0, label: 'Outside the record', color: '#efe6d4' },
  { max: 1, label: 'Limited', color: '#d4bc6a' },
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

function scoreOf(id) {
  const row = pollution.delegations[id];
  if (!row) return 0;
  return row.scores[state.theme] ?? 0;
}

function styleFeature(feature) {
  const selected = feature.properties.id === state.selectedId;
  const level = levelFor(scoreOf(feature.properties.id));
  return {
    color: selected ? '#1c1915' : '#fffaf3',
    weight: selected ? 2.4 : 1,
    fillColor: level.color,
    fillOpacity: 0.78,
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
  panel.themeText.textContent = pollution.themes.find((theme) => theme.id === state.theme).text;
}

function renderLegend() {
  const title = document.createElement('p');
  title.className = 'legend-title';
  title.textContent = 'Pressure';
  const list = document.createElement('ol');
  list.className = 'scale';
  for (const level of LEVELS) {
    const item = document.createElement('li');
    item.innerHTML = `<i class="swatch" style="background:${level.color}"></i><span>${level.label}</span>`;
    list.append(item);
  }
  const caption = document.createElement('p');
  caption.className = 'legend-note';
  caption.textContent = 'Pale means the published record does not place this pressure here.';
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
  panel.detail.hidden = false;
  panel.detail.innerHTML = `
    <p class="kind">${theme.label} · ${level.label}</p>
    <h2>${feature.properties.name_fr}</h2>
    <p class="meta">${feature.properties.name_ar} · ${feature.properties.area_km2.toLocaleString('en')} km² · ${feature.properties.population_2024.toLocaleString('en')} inhabitants (2024 census, map-tunisia)</p>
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
    <p>Edit scores and sites in <code>public/data/pollution.json</code>, then refresh. Boundaries come from map-tunisia / OpenStreetMap.</p>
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
