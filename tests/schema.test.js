import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildRaceRecord } from '../src/build.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function typeMatches(value, type) {
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => {
    if (t === 'null') return value === null;
    if (t === 'array') return Array.isArray(value);
    if (t === 'object') return typeof value === 'object' && value !== null && !Array.isArray(value);
    if (t === 'integer') return Number.isInteger(value);
    if (t === 'number') return typeof value === 'number';
    if (t === 'boolean') return typeof value === 'boolean';
    if (t === 'string') return typeof value === 'string';
    return false;
  });
}

test('Morocco record with runners null validates against dataset_schema.json', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(root, '.actor', 'dataset_schema.json'), 'utf8'));
  const properties = schema.fields.properties;
  const record = buildRaceRecord({
    date: '2026-12-23',
    country: 'MA',
    venue: 'Khémisset',
    race_number: null,
    race_name: '',
    discipline: '',
    distance: null,
    going: '',
    race_time: '2026-12-23T17:45:00.000Z',
    runners: null,
    arrival: [{ place: 1, number: 13, name: '' }],
    payouts: [],
    consensus: [],
    sources: [{ name: 'CasaCourses (casacourses.com)', url: 'https://casacourses.com/rapports-cpc/1' }],
    fetched_at: '2026-12-23T09:00:00.000Z',
    missing_runners: true,
    missing_odds: true,
    missing_jockey: true,
    missing_trainer: true,
    missing_consensus: true,
  });
  for (const [key, spec] of Object.entries(properties)) {
    assert.ok(Object.prototype.hasOwnProperty.call(record, key), `record missing field ${key}`);
    assert.equal(typeMatches(record[key], spec.type), true, `${key} has wrong type: ${JSON.stringify(record[key])}`);
  }
  assert.equal(record.runners, null);
  assert.equal(record.missing_runners, true);
});
