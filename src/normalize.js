export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (UTC) as YYYY-MM-DD. */
export function todayISO(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** True when the value is a real calendar date in YYYY-MM-DD format. */
export function isValidISODate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** YYYY-MM-DD -> DDMMYYYY (PMU API date format). */
export function compactDate(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}${m}${y}`;
}

/** Input country: MA, FR or ALL. Unknown values fall back to ALL. */
export function normalizeCountryInput(value) {
  const s = String(value ?? 'ALL').trim().toUpperCase();
  return ['MA', 'FR', 'ALL'].includes(s) ? s : 'ALL';
}

/** Map a PMU "pays" object to FR or MA. Returns '' for other countries. */
export function mapPmuCountry(pays) {
  const code = String(pays?.code ?? '').toUpperCase();
  if (code === 'FRA' || code === 'FR') return 'FR';
  if (code === 'MAR' || code === 'MA' || code === 'MOR') return 'MA';
  return '';
}

/** plat / trot / obstacle, or '' when the source does not tell. */
export function normalizeDiscipline(discipline, specialite) {
  const d = String(discipline ?? '').toUpperCase();
  const s = String(specialite ?? '').toUpperCase();
  if (/TROT|ATTELE/.test(s) || /ATTELE|TROT/.test(d)) return 'trot';
  if (/HAIE|STEEPLE|CROSS|OBSTACLE/.test(s) || /HAIE|STEEPLE|CROSS|OBSTACLE/.test(d)) return 'obstacle';
  if (/PLAT/.test(s) || /PLAT/.test(d)) return 'plat';
  // "MONTE" alone in PMU means trot monté.
  if (s === 'MONTE' || d === 'MONTE') return 'trot';
  return '';
}

/** Normalize a sex label to male / female / gelding, or '' when unknown. */
export function mapSex(label) {
  const s = String(label ?? '').trim().toUpperCase();
  if (!s) return '';
  if (['H', 'HONGRE', 'HONGRES'].includes(s)) return 'gelding';
  if (['M', 'MALE', 'MALES', 'ENTIER', 'ENTIERS'].includes(s)) return 'male';
  if (['F', 'FEMELLE', 'FEMELLES'].includes(s)) return 'female';
  return s.toLowerCase();
}

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalizeForMatch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Epoch milliseconds -> ISO 8601 UTC string, or '' when missing. */
export function toIso(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
