import { test } from 'node:test';
import assert from 'node:assert/strict';
import en from '../src/i18n/en.ts';
import sv from '../src/i18n/sv.ts';
import { createTranslator, detectLocale } from '../src/lib/i18n.ts';
import { fieldKey } from '../src/lib/model.ts';
import { fixtureParams } from './sim.ts';

// Every status/code heimdall-helm's cfg interface can send (.docs/cli.md),
// plus the client-side transport errors.
const CODES = [
  'range', 'order', 'bool', 'choice', 'format', 'port_missing', 'port_claimed',
  'unknown_param', 'unknown_command', 'flash_write', 'busy', 'timeout', 'closed', 'bad_reply',
];

test('every catalog has exactly the English keys', () => {
  assert.deepEqual(Object.keys(sv).sort(), Object.keys(en).sort());
});

test('placeholders match between locales', () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(en) as (keyof typeof en)[]) assert.deepEqual(vars(sv[k]), vars(en[k]), k);
});

test('every error code has a message', () => {
  for (const code of CODES) assert.ok(`error.${code}` in en, code);
});

test('every visible param in the fixture has a display name', () => {
  for (const p of fixtureParams) {
    if (p.hidden) continue;
    assert.ok(`param.${fieldKey(p.name)}` in en, p.name);
  }
});

test('detectLocale: stored choice, then browser languages, then en', () => {
  assert.equal(detectLocale('sv', ['en-US']), 'sv');
  assert.equal(detectLocale(null, ['sv-SE', 'en']), 'sv');
  assert.equal(detectLocale(null, ['de-DE']), 'en');
  assert.equal(detectLocale('xx', []), 'en');
});

test('t fills placeholders, falls back to English, then to the fallback', () => {
  const { t, has } = createTranslator('sv');
  assert.equal(t('error.range', { min: 500, max: 2500 }), 'Utanför intervallet: 500–2500');
  assert.equal(t('no.such.key', {}, 'raw'), 'raw');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(has('error.range'), true);
  assert.equal(has('no.such.key'), false);
});
