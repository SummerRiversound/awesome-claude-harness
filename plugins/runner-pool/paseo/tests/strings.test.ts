import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host'
import { strings } from '../client/strings'

/** The strings as Paseo resolves them, in one app language. */
function inLocale(locale: string) {
  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} })
  return (key: string, args?: Record<string, unknown>) => runtime.resolve((strings.message as (k: string, a?: object) => never)(key, args))
}

test('a count of one reads in the singular in English: "1 run", not "1 runs"', () => {
  const t = inLocale('en')
  assert.equal(t('runs.count', { count: 1 }), '1 run')
  assert.equal(t('runs.count', { count: 2 }), '2 runs')
  assert.equal(t('m.cores', { count: 1 }), '1 core')
  assert.equal(t('procs.nProcs', { count: 1 }), '1 process')
  assert.equal(t('eta.basis.cmd', { count: 1 }), 'From 1 run of this command')
})

test('counted strings follow each language’s plural rules', () => {
  assert.equal(inLocale('de')('runs.count', { count: 1 }), '1 Lauf')
  assert.equal(inLocale('de')('runs.count', { count: 5 }), '5 Läufe')
  assert.equal(inLocale('fr')('tip.slots', { count: 0 }), '0 place')
  assert.equal(inLocale('ko')('runs.count', { count: 1 }), '1건')
})

test('every language has every string, with the same placeholders as English', () => {
  // defineTranslations already throws on a key English lacks or a placeholder that differs; this checks the other way.
  const flat = (o: object, p = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [`${p}${k}`] : flat(v, `${p}${k}.`)))
  const resources = strings.resources as Record<string, object>
  const en = flat(resources.en).sort()
  for (const [lang, r] of Object.entries(resources)) assert.deepEqual(flat(r).sort(), en, lang)
})

test('the setup guidance names runner-pool in every language without leaving a placeholder', () => {
  for (const lang of Object.keys(strings.resources)) {
    const t = inLocale(lang)
    assert.match(t('setup.title'), /runner-pool/, lang)
    assert.match(t('setup.bin'), /RUNNER_POOL_BIN/, lang)
    assert.match(t('setup.env'), /"BASH_MAX_TIMEOUT_MS": "7200000"/, lang)
    assert.doesNotMatch(t('read.slow', { host: 'wsl' }), /\{\{/, lang)
  }
})
