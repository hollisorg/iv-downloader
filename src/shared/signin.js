// Sign-in that yt-dlp could not read at all (as opposed to a site saying no).
// Used by the main process (to retry without sign-in) and the window (to explain it).

// Chrome and Edge on Windows lock their cookies with app-bound encryption, which yt-dlp cannot open
// ("Failed to decrypt with DPAPI", yt-dlp issue 10927). The other lines cover a browser that is not
// installed, a cookie file another program holds open, and keyrings yt-dlp cannot use.
const COOKIE_READ = [
  /failed to decrypt with dpapi/i,
  /could not copy .*cookie database/i,
  /could not find \S+ cookies database/i,
  /failed to decrypt cookie/i,
  /unsupported (browser|keyring)/i
]

export const isCookieReadError = (message) => COOKIE_READ.some((re) => re.test(String(message || '')))

// The browser named in "could not find brave cookies database", if it simply isn't on this computer.
export function missingBrowser(message) {
  return String(message || '').match(/could not find (\S+) cookies database/i)?.[1]?.toLowerCase() || null
}

// Browsers whose sign-in yt-dlp cannot read on Windows (checked on Windows 11, Chrome and Edge, 2026-12-17).
export const LOCKED_ON_WINDOWS = ['chrome', 'edge']

// The same yt-dlp arguments with any sign-in taken out.
export function withoutSignIn(args) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cookies-from-browser' || args[i] === '--cookies') {
      i++ // skip its value too
      continue
    }
    out.push(args[i])
  }
  return out
}

export const SIGN_IN_UNREADABLE = 'This link needs a sign-in, and the one in Sign-in settings could not be read'

// Read a link with sign-in. If the browser's sign-in can't be read at all, read it again without one:
// public videos then still work. A video that really needs the login fails with SIGN_IN_UNREADABLE,
// so the window can point to Firefox or a cookies.txt file. `read(url, args)` resolves to
// { stdout } or { error }.
export async function readWithSignIn(url, extraArgs, read) {
  const first = await read(url, extraArgs)
  if (!first.error) return { stdout: first.stdout, signInSkipped: null }
  if (!extraArgs.length || !isCookieReadError(first.error)) throw new Error(first.error)

  const plain = await read(url, withoutSignIn(extraArgs))
  if (!plain.error) return { stdout: plain.stdout, signInSkipped: first.error }
  if (needsLogin(plain.error)) throw new Error(`${SIGN_IN_UNREADABLE}: ${first.error}`)
  throw new Error(plain.error)
}

// What the queue does when a download fails: 'plain' = run it again without sign-in,
// 'unreadable' = it needed the sign-in that can't be read, null = keep the error as it is.
export function afterDownloadError({ error, usedSignIn, triedPlain }) {
  if (usedSignIn && !triedPlain && isCookieReadError(error)) return 'plain'
  if (triedPlain && needsLogin(error)) return 'unreadable'
  return null
}

// A site that wants a login, said in any of the ways yt-dlp words it.
export const needsLogin = (message) =>
  /sign in|log ?in|logged-in|private video|members[- ]only|join this channel|age[- ](restricted|gated)|confirm your age|inappropriate|account credentials/i.test(
    String(message || '')
  )
