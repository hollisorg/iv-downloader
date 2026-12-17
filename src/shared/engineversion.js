// yt-dlp versions are dates, sometimes with a build number: 2026.12.12, 2026.12.12.1, 2026.12.12.232541.
// Compared part by part as numbers; anything that isn't a version never counts as newer.
const parts = (v) => (/^\d+(\.\d+)*$/.test(String(v || '').trim()) ? String(v).trim().split('.').map(Number) : null)

export function compareVersions(a, b) {
  const pa = parts(a)
  const pb = parts(b)
  if (!pa || !pb) return 0
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return Math.sign(d)
  }
  return 0
}

// True when GitHub's latest yt-dlp is newer than the one installed.
export const isNewerEngine = (latest, installed) => Boolean(latest && installed) && compareVersions(latest, installed) > 0

// How often the app asks GitHub (60 anonymous API calls an hour per IP are shared with installs).
export const ENGINE_CHECK_EVERY_MS = 6 * 60 * 60 * 1000
