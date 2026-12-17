// The "new engine" prompt: when is GitHub's yt-dlp newer than the installed one?
// Run: node --test test/engineversion.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersions, isNewerEngine, ENGINE_CHECK_EVERY_MS } from '../src/shared/engineversion.js'

test('compares yt-dlp date versions as numbers', () => {
  assert.equal(compareVersions('2026.12.12', '2026.12.06'), 1)
  assert.equal(compareVersions('2026.12.06', '2026.12.12'), -1)
  assert.equal(compareVersions('2026.12.12', '2026.12.12'), 0)
  assert.equal(compareVersions('2026.12.12.1', '2026.12.12'), 1) // hotfix build
  assert.equal(compareVersions('2026.12.12', '2026.12.12.0'), 0)
  assert.equal(compareVersions('2027.01.02', '2026.12.31'), 1)
  assert.equal(compareVersions('2026.9.1', '2026.10.1'), -1) // not a text compare
})

test('only a real newer version lights the prompt', () => {
  assert.equal(isNewerEngine('2026.12.12', '2026.12.06'), true)
  assert.equal(isNewerEngine('2026.12.12', '2026.12.12'), false)
  assert.equal(isNewerEngine('2026.12.06', '2026.12.12'), false) // nightly or newer local build
  assert.equal(isNewerEngine(null, '2026.12.12'), false) // offline, or GitHub not asked yet
  assert.equal(isNewerEngine('2026.12.12', null), false) // engine not installed yet (first run installs it)
  assert.equal(isNewerEngine('v2026.12.12', '2026.12.06'), false)
  assert.equal(isNewerEngine('2026.12.12', 'garbage'), false)
})

test('checks GitHub every few hours, not constantly', () => {
  assert.equal(ENGINE_CHECK_EVERY_MS, 6 * 60 * 60 * 1000)
})
