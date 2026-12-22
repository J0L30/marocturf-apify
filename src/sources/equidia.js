import { mapSex } from '../normalize.js';

export const EQUIDIA_SOURCE_NAME = 'Equidia (equidia.fr)';

export function equidiaUrl(dateIso, reunionNumber, raceNumber) {
  return `https://www.equidia.fr/courses/${dateIso}/R${reunionNumber}/C${raceNumber}`;
}

/**
 * Parse the runner list from the Equidia race page.
 * The page carries its data in a JSON script tag (#serverApp-state).
 * Only number, name, age, sex, jockey, trainer and form are read.
 * Returns [] when the page does not have the expected structure.
 */
export function parseEquidiaState(html) {
  const m = String(html ?? '').match(
    /<script[^>]*id=["']serverApp-state["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!m) return [];
  let state;
  try {
    state = JSON.parse(m[1]);
  } catch {
    return [];
  }
  const key = Object.keys(state ?? {}).find((k) =>
    /^courses\/\d{4}-\d{2}-\d{2}\/R\d+\/C\d+\/pronostic$/.test(k),
  );
  const analyses = key ? state[key]?.pronostic_analyses : null;
  if (!Array.isArray(analyses)) return [];
  return analyses
    .map((a) => {
      const partant = a?.partant ?? {};
      const number = Number.isFinite(partant.num_partant)
        ? partant.num_partant
        : Number.isFinite(a?.num_partant)
          ? a.num_partant
          : null;
      return {
        number,
        name: partant?.cheval?.nom_cheval ?? a?.cheval?.nom_cheval ?? '',
        age: Number.isFinite(partant?.age_cheval)
          ? partant.age_cheval
          : Number.isFinite(partant?.cheval?.age_cheval)
            ? partant.cheval.age_cheval
            : null,
        sex: mapSex(partant?.sexe_cheval ?? partant?.cheval?.sexe_cheval),
        weight: null,
        jockey: partant?.monte?.nom_monte ?? partant?.jockey?.nom_jockey ?? '',
        trainer:
          partant?.entraineur?.nom_entraineur ?? partant?.cheval?.entraineur?.nom_entraineur ?? '',
        form: partant?.musique ?? partant?.cheval?.musique ?? '',
        odds: null,
      };
    })
    .filter((r) => r.name && r.number !== null)
    .sort((a, b) => a.number - b.number);
}
