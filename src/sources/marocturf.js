export const MAROCTURF_SOURCE_NAME = 'MarocTurf (marocturf.fly.dev)';

export function marocturfBaseUrl() {
  const v = process.env.MAROCTURF_BASE_URL;
  return (v && v.trim()) ? v.trim().replace(/\/+$/, '') : 'https://marocturf.fly.dev';
}

export function marocturfRacesUrl(base, date) {
  const b = (base || marocturfBaseUrl()).replace(/\/+$/, '');
  return `${b}/api/v1/morocco/races?date=${encodeURIComponent(date)}`;
}

export function parseMarocturfRaces(json) {
  if (!json) return [];
  if (Array.isArray(json)) return json;
  if (Array.isArray(json.data)) return json.data;
  if (Array.isArray(json.races)) return json.races;
  return [];
}
EOF