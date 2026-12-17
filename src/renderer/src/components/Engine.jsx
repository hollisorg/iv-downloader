import { useEffect, useRef, useState } from 'react'
import NewsletterDialog from './NewsletterDialog'

// Bottom status strip + first-run engine install.
export default function Engine({ engine, onEngine }) {
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  const started = useRef(false)

  const [update, setUpdate] = useState(null)
  const [newsletter, setNewsletter] = useState(false)
  // A newer official yt-dlp on GitHub: { installed, latest, available }.
  const [engineUpdate, setEngineUpdate] = useState(null)
  const [later, setLater] = useState(() => localStorage.getItem(LATER_KEY))

  useEffect(() => {
    window.iv.engine.update().then(setEngineUpdate)
    return window.iv.engine.onUpdate(setEngineUpdate)
  }, [])

  useEffect(() => window.iv.engine.onProgress(setProgress), [])
  useEffect(() => {
    window.iv.app.update().then(setUpdate)
    return window.iv.app.onUpdate(setUpdate)
  }, [])

  const install = async (isUpdate = false) => {
    setError(null)
    setNote(null)
    setProgress({ phase: 'checking', percent: 0 })
    const before = engine?.ytdlp
    try {
      const status = await window.iv.engine.install()
      onEngine(status)
      if (isUpdate) setNote(status.ytdlp === before ? 'Already current' : `Updated to ${status.ytdlp}`)
      setEngineUpdate(await window.iv.engine.update())
    } catch (err) {
      setError(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setProgress(null)
    }
  }

  // First run: fetch the engine automatically.
  useEffect(() => {
    if (engine && !engine.ytdlp && !started.current) {
      started.current = true
      install()
    }
  }, [engine])

  const missing = engine && !engine.ytdlp
  const newEngine = engineUpdate?.available && engine?.ytdlp ? engineUpdate.latest : null
  const showPrompt = newEngine && (later !== newEngine || progress || error)
  const notNow = () => {
    localStorage.setItem(LATER_KEY, newEngine)
    setLater(newEngine)
    setError(null)
  }

  return (
    <>
      {missing && (
        <div className="engine-gate">
          <div className="engine-card">
            <p className="mono label">00 · The engine</p>
            <h2 className="title">Warming up.</h2>
            <p className="dim">
              Fetching the latest official yt-dlp build and verifying its checksum. This happens once.
            </p>
            {progress && (
              <div className="bar">
                <span style={{ width: `${progress.percent || 2}%` }} />
              </div>
            )}
            {error && (
              <>
                <p className="qerror">{error}</p>
                <button className="btn btn-primary" onClick={() => install()}>
                  Try again
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showPrompt && !missing && (
        <aside className="engine-nudge" role="status" aria-live="polite">
          <p className="mono label">New engine</p>
          <p className="engine-nudge-title">yt-dlp {newEngine} is out.</p>
          <p className="engine-nudge-body">
            You have {engine.ytdlp}. The engine gets fixes for YouTube and other sites almost every week. Update it
            to keep links working and get the newest site support. It takes a few seconds.
          </p>
          {progress && (
            <div className="bar">
              <span style={{ width: `${progress.percent || 2}%` }} />
            </div>
          )}
          {error && <p className="qerror">{error}</p>}
          <div className="engine-nudge-actions">
            <button className="btn btn-primary" onClick={() => install(true)} disabled={Boolean(progress)}>
              {progress ? 'Updating…' : 'Update engine'}
            </button>
            {!progress && (
              <button className="link-btn mono" onClick={notNow}>
                Later
              </button>
            )}
          </div>
        </aside>
      )}

      <footer className="statusbar mono">
        <AppVersion update={update} />
        <span>
          Engine <b>{engine?.ytdlp ? `yt-dlp ${engine.ytdlp}` : '—'}</b>
        </span>
        <span className={engine?.ffmpeg ? '' : 'warn'}>ffmpeg {engine?.ffmpeg ? '✓' : '✕'}</span>
        <span className={engine?.deno ? '' : 'warn'}>deno {engine?.deno ? '✓' : '✕'}</span>
        <span className="spacer" />
        {note ? (
          <span className="dim">{note}</span>
        ) : (
          <span className="dim rights">Only download what you have the right to</span>
        )}
        <button className="link-btn mono" onClick={() => setNewsletter(true)}>
          Newsletter
        </button>
        <button className="link-btn mono" onClick={() => window.iv.openLicenses()}>
          Licenses
        </button>
        {engine?.ytdlp && (
          <button
            className={`link-btn mono ${newEngine ? 'update-ready' : ''}`}
            onClick={() => install(true)}
            disabled={Boolean(progress)}
            title={newEngine ? `yt-dlp ${newEngine} is out` : undefined}
          >
            {progress ? 'Checking…' : newEngine ? `Update engine to ${newEngine}` : 'Update engine'}
          </button>
        )}
      </footer>
      <NewsletterDialog api={window.iv.newsletter} open={newsletter} onClose={() => setNewsletter(false)} />
    </>
  )
}

// "Later" hides the prompt until the next yt-dlp version; the status bar button stays lit.
const LATER_KEY = 'iv-engine-later'

function AppVersion({ update }) {
  if (!update) return null
  if (update.status === 'available') {
    return (
      <button className="link-btn mono update-ready" onClick={() => window.iv.app.installUpdate()}>
        Get v{update.available} ↗
      </button>
    )
  }
  if (update.status === 'ready') {
    return (
      <button className="link-btn mono update-ready" onClick={() => window.iv.app.installUpdate()}>
        Restart to update to v{update.available}
      </button>
    )
  }
  return (
    <span title={update.status === 'error' ? update.error : undefined}>
      App <b>v{update.version}</b>
      {update.status === 'downloading' && update.percent != null && (
        <span className="dim"> · getting v{update.available} {Math.round(update.percent)}%</span>
      )}
    </span>
  )
}
