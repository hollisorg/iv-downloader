// Sign-in that can't be read (Chrome and Edge on Windows): fall back to no sign-in, and say so plainly.
// Run: node --test test/signin.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isCookieReadError,
  missingBrowser,
  withoutSignIn,
  readWithSignIn,
  afterDownloadError,
  SIGN_IN_UNREADABLE
} from '../src/shared/signin.js'
import { explain } from '../src/renderer/src/errors.js'

// Exact lines yt-dlp printed on this PC on 2026-12-17 (after lastError strips "ERROR: ").
const DPAPI = 'Failed to decrypt with DPAPI. See  https://github.com/yt-dlp/yt-dlp/issues/10927  for more info'
const NO_BRAVE = 'could not find brave cookies database in "C:\\Users\\someone\\AppData\\Local\\BraveSoftware\\Brave-Browser\\User Data"'
const COPY = 'Could not copy Chrome cookie database. See  https://github.com/yt-dlp/yt-dlp/issues/7271  for more info'
const LOGIN = 'Sign in to confirm your age. This video may be inappropriate for some users.'
const NETWORK = 'Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>'
const URL = 'https://www.youtube.com/watch?v=KglrqqwQMgE'

test('spots sign-in that could not be read, and nothing else', () => {
  for (const m of [DPAPI, NO_BRAVE, COPY, `${SIGN_IN_UNREADABLE}: ${DPAPI}`]) assert.equal(isCookieReadError(m), true, m)
  for (const m of [LOGIN, NETWORK, 'Video unavailable', '', null]) assert.equal(isCookieReadError(m), false, String(m))
  assert.equal(missingBrowser(NO_BRAVE), 'brave')
  assert.equal(missingBrowser(DPAPI), null)
})

test('takes either kind of sign-in out of the arguments', () => {
  assert.deepEqual(withoutSignIn(['-J', '--cookies-from-browser', 'chrome', '--', URL]), ['-J', '--', URL])
  assert.deepEqual(withoutSignIn(['--cookies', 'C:\\c.txt', '-J']), ['-J'])
  assert.deepEqual(withoutSignIn(['-J']), ['-J'])
})

// A stand-in yt-dlp: answers by whether sign-in arguments were passed.
function standIn({ withSignIn, without }) {
  const calls = []
  const read = async (url, args) => {
    calls.push(args)
    return args.length ? withSignIn : without
  }
  return { read, calls }
}
const CHROME = ['--cookies-from-browser', 'chrome']

test('a readable sign-in is used as it is, with one read', async () => {
  const s = standIn({ withSignIn: { stdout: '{"id":"a"}' }, without: { error: 'should not run' } })
  assert.deepEqual(await readWithSignIn(URL, CHROME, s.read), { stdout: '{"id":"a"}', signInSkipped: null })
  assert.equal(s.calls.length, 1)
})

test('locked Chrome sign-in: a public video is read again without it', async () => {
  const s = standIn({ withSignIn: { error: DPAPI }, without: { stdout: '{"id":"b"}' } })
  const out = await readWithSignIn(URL, CHROME, s.read)
  assert.deepEqual(out, { stdout: '{"id":"b"}', signInSkipped: DPAPI })
  assert.deepEqual(s.calls, [CHROME, []])
})

test('locked sign-in on a video that needs a login says the sign-in could not be read', async () => {
  const s = standIn({ withSignIn: { error: DPAPI }, without: { error: LOGIN } })
  await assert.rejects(readWithSignIn(URL, CHROME, s.read), (err) => {
    assert.equal(err.message, `${SIGN_IN_UNREADABLE}: ${DPAPI}`)
    assert.equal(explain(err.message, URL).kind, 'cookies')
    return true
  })
})

test('locked sign-in, then a different failure: the real failure is shown', async () => {
  const s = standIn({ withSignIn: { error: DPAPI }, without: { error: NETWORK } })
  await assert.rejects(readWithSignIn(URL, CHROME, s.read), { message: NETWORK })
})

test('other errors, or no sign-in set, never trigger a second read', async () => {
  const a = standIn({ withSignIn: { error: LOGIN }, without: { stdout: '{}' } })
  await assert.rejects(readWithSignIn(URL, CHROME, a.read), { message: LOGIN })
  assert.equal(a.calls.length, 1)
  const b = standIn({ withSignIn: { stdout: '{}' }, without: { error: DPAPI } })
  await assert.rejects(readWithSignIn(URL, [], b.read), { message: DPAPI })
  assert.equal(b.calls.length, 1)
})

test('downloads: retry once without sign-in, then name the cause', () => {
  assert.equal(afterDownloadError({ error: DPAPI, usedSignIn: true, triedPlain: false }), 'plain')
  assert.equal(afterDownloadError({ error: DPAPI, usedSignIn: false, triedPlain: false }), null)
  assert.equal(afterDownloadError({ error: DPAPI, usedSignIn: true, triedPlain: true }), null)
  assert.equal(afterDownloadError({ error: LOGIN, usedSignIn: false, triedPlain: true }), 'unreadable')
  assert.equal(afterDownloadError({ error: NETWORK, usedSignIn: false, triedPlain: true }), null)
  assert.equal(afterDownloadError({ error: LOGIN, usedSignIn: true, triedPlain: false }), null)
})

test('the window explains it in plain words', () => {
  const locked = explain(DPAPI, URL)
  assert.equal(locked.kind, 'cookies')
  assert.match(locked.title, /YouTube wants you signed in/)
  assert.match(locked.body, /Chrome and Edge on Windows lock their sign-in/)
  assert.equal(locked.detail, DPAPI)
  assert.match(explain(NO_BRAVE, URL).body, /Brave, which isn’t on this computer/)
  // Unchanged rules
  assert.equal(explain(LOGIN, URL).kind, 'login')
  assert.equal(explain(NETWORK, URL).kind, 'network')
  assert.equal(explain('something odd', URL).kind, 'other')
})
