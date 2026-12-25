import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildMoroccoRaceRecord, buildRaceRecord } from '../src/build.js';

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

function assertValidAgainstSchema(record, schemaFile) {
  const schema = JSON.parse(fs.readFileSync(path.join(root, schemaFile), 'utf8'));
  const properties = schema.fields.properties;
  for (const [key, spec] of Object.entries(properties)) {
    assert.ok(Object.prototype.hasOwnProperty.call(record, key), `record missing field ${key}`);
    assert.equal(
      typeMatches(record[key], spec.type),
      true,
      `${key} has wrong type: ${JSON.stringify(record[key])}`,
    );
  }
}

test('Morocco record with runners null validates against dataset_schema.json', () => {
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
  for (const schemaFile of ['.actor/dataset_schema.json', 'dataset_schema.json']) {
    assertValidAgainstSchema(record, schemaFile);
  }
  assert.equal(record.runners, null);
  assert.equal(record.missing_runners, true);
});

test('Morocco race with no runners keeps runners null, missing_runners true and real dividends', () => {
  const sourceUrl = 'https://casacourses.com/rapports-cpc/12419491';
  const record = buildMoroccoRaceRecord({
    race: {
      source_url: sourceUrl,
      date: '2026-12-24',
      venue: 'Meknès',
      race_number: 8,
      race_name: '',
      discipline: '',
      distance: null,
      going: '',
      race_time: '2026-12-24T18:00:00.000Z',
      runners: null,
      arrival: [
        { place: 1, number: 7, name: '' },
        { place: 2, number: 12, name: '' },
        { place: 3, number: 14, name: '' },
      ],
      payouts: [
        {
          bet_type: 'GAGNANT',
          label: 'Gagnant',
          dividend: 4,
          dividend_per_euro: null,
          stake_base: 1,
          dividend_unit: 'Dhs',
          dividend_per_1_dh: 4,
          combination: '7',
        },
      ],
    },
    runDate: '2026-12-24',
    fetchedAt: '2026-12-25T02:00:00.000Z',
    isProgramme: false,
  });
  assert.equal(record.country, 'MA');
  assert.equal(record.date, '2026-12-24');
  assert.equal(record.venue, 'Meknès');
  assert.equal(record.race_number, 8);
  assert.equal(record.runners, null);
  assert.equal(record.missing_runners, true);
  assert.equal(record.missing_odds, true);
  assert.equal(record.missing_jockey, true);
  assert.equal(record.missing_trainer, true);
  assert.equal(record.missing_consensus, true);
  assert.equal(record.missing_final_odds, true);
  assert.equal(record.missing_dividends, false);
  assert.deepEqual(record.arrival, [
    { place: 1, number: 7, name: '' },
    { place: 2, number: 12, name: '' },
    { place: 3, number: 14, name: '' },
  ]);
  assert.equal(record.dividends.length, 1);
  assert.equal(record.dividends[0].source, 'CasaCourses (casacourses.com)');
  assert.equal(record.dividends[0].source_url, sourceUrl);
  assert.equal(record.dividends[0].raw_value, 4);
  assert.equal(record.dividends[0].confidence, 1);
  assert.equal(record.source, 'CasaCourses (casacourses.com)');
  assert.equal(record.source_url, sourceUrl);
  assert.equal(record.confidence, 0.8);
  assert.equal(record.sources[0].name, 'CasaCourses (casacourses.com)');
  assert.deepEqual(record.consensus, []);
  assert.deepEqual(record.press_articles, []);
  for (const schemaFile of ['.actor/dataset_schema.json', 'dataset_schema.json']) {
    assertValidAgainstSchema(record, schemaFile);
  }
});

test('Morocco race with no runners and no dividends keeps flags honest', () => {
  const record = buildMoroccoRaceRecord({
    race: {
      source_url: 'https://casacourses.com/rapports-cpc/2',
      date: '2026-12-24',
      venue: 'Rabat',
      race_number: 1,
      runners: null,
      arrival: [],
      payouts: [],
    },
    runDate: '2026-12-24',
    fetchedAt: '2026-12-25T02:00:00.000Z',
  });
  assert.equal(record.runners, null);
  assert.equal(record.missing_runners, true);
  assert.equal(record.missing_dividends, true);
  assert.equal(record.confidence, 0.4);
  assert.deepEqual(record.dividends, []);
});
