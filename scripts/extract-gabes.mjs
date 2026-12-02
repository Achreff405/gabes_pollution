import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules', 'map-tunisia', 'dist');
const outDir = join(root, 'public', 'data');

const GOV = 'TN-81';

const delegations = JSON.parse(readFileSync(join(pkg, 'geojson', 'tunisia-delegations-medium.geojson'), 'utf8'));
const attributes = JSON.parse(readFileSync(join(pkg, 'data', 'delegations.json'), 'utf8'));
const cities = JSON.parse(readFileSync(join(pkg, 'data', 'cities.json'), 'utf8'));
const governorates = JSON.parse(readFileSync(join(pkg, 'data', 'governorates.json'), 'utf8'));

const byId = new Map(attributes.map((row) => [row.id, row]));

const features = delegations.features
  .filter((feature) => feature.properties.governorate === GOV)
  .map((feature) => {
    const row = byId.get(feature.properties.id);
    return {
      type: 'Feature',
      properties: {
        id: feature.properties.id,
        name_en: feature.properties.name_en,
        name_fr: feature.properties.name_fr,
        name_ar: feature.properties.name_ar,
        population_2024: Number(feature.properties.population_2024),
        area_km2: feature.properties.area_km2,
        label_lon: row ? Number(row.label_lon) : null,
        label_lat: row ? Number(row.label_lat) : null,
      },
      geometry: feature.geometry,
    };
  });

mkdirSync(outDir, { recursive: true });

writeFileSync(
  join(outDir, 'gabes-delegations.geojson'),
  JSON.stringify({ type: 'FeatureCollection', features }),
);

writeFileSync(
  join(outDir, 'gabes-cities.json'),
  JSON.stringify(
    cities
      .filter((city) => city.governorate === GOV)
      .map((city) => ({
        id: city.id,
        name_en: city.name_en,
        name_fr: city.name_fr,
        name_ar: city.name_ar,
        place: city.place,
        lon: Number(city.lon),
        lat: Number(city.lat),
        delegation: city.delegation,
      })),
    null,
    2,
  ),
);

const gabes = governorates.find((row) => row.id === GOV);
writeFileSync(
  join(outDir, 'gabes-governorate.json'),
  JSON.stringify(
    {
      id: gabes.id,
      name_en: gabes.name_en,
      name_fr: gabes.name_fr,
      name_ar: gabes.name_ar,
      population_2024: Number(gabes.population_2024),
      area_km2: Number(gabes.area_km2),
    },
    null,
    2,
  ),
);

console.log(`Wrote ${features.length} delegations and Gabès cities to public/data`);
