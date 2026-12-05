// Premiere-ready: after a download, make sure the video opens in editors like Premiere Pro.
// Sites often serve their sharpest stream as AV1 or VP9 (Facebook, YouTube), and audio as Opus;
// Premiere rejects those ("unsupported video compression type av01") and imports only the sound.
// This converts anything that isn't H.264 video + AAC/MP3 audio in an .mp4 into exactly that,
// keeping the resolution, frame rate, cover picture, subtitles and metadata.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const EDIT_VIDEO = ['h264']
const EDIT_AUDIO = ['aac', 'mp3']
const TEXT_SUBS = ['mov_text', 'subrip', 'webvtt', 'ass', 'ssa', 'text']

export function ffmpegTools(dir) {
  const exe = process.platform === 'win32' ? '.exe' : ''
  return { ffmpeg: path.join(dir, `ffmpeg${exe}`), ffprobe: path.join(dir, `ffprobe${exe}`) }
}

function run(cmd, args, { signal, onStdout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true })
    if (signal) {
      if (signal.aborted) child.kill()
      signal.addEventListener('abort', () => child.kill(), { once: true })
    }
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c) => {
      if (onStdout) onStdout(c)
      else out += c
    })
    child.stderr.on('data', (c) => {
      err += c
      if (err.length > 32_000) err = err.slice(-16_000)
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, out, err }))
  })
}

export async function probe(ffprobe, file) {
  const { code, out, err } = await run(ffprobe, [
    '-v', 'error',
    '-show_entries', 'format=duration:stream=index,codec_type,codec_name,pix_fmt:stream_disposition=attached_pic',
    '-of', 'json',
    file
  ])
  if (code !== 0) throw new Error(`Could not read the file (${lastLine(err)})`)
  const data = JSON.parse(out)
  const streams = data.streams || []
  return {
    duration: Number(data.format?.duration) || null,
    video: streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic),
    cover: streams.filter((s) => s.codec_type === 'video' && s.disposition?.attached_pic),
    audio: streams.filter((s) => s.codec_type === 'audio'),
    subs: streams.filter((s) => s.codec_type === 'subtitle')
  }
}

// What needs to change for this file to open in an editor. null = nothing, it's fine as it is.
export function plan(info, ext) {
  if (info.video.length === 0) return null // audio-only download
  const v = info.video[0]
  const videoOk = EDIT_VIDEO.includes(v.codec_name) && /^yuvj?420p$/.test(v.pix_fmt || 'yuv420p')
  const audioOk = info.audio.every((a) => EDIT_AUDIO.includes(a.codec_name))
  const subsOk = info.subs.every((s) => s.codec_name === 'mov_text')
  const containerOk = ['mp4', 'mov', 'm4v'].includes(String(ext).toLowerCase())
  if (videoOk && audioOk && subsOk && containerOk) return null
  return { reencodeVideo: !videoOk, reencodeAudio: !audioOk, from: v.codec_name }
}

export function ffmpegArgs(info, p, input, output) {
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input, '-map', `0:${info.video[0].index}`]
  for (const a of info.audio) args.push('-map', `0:${a.index}`)
  const subs = info.subs.filter((s) => TEXT_SUBS.includes(s.codec_name))
  for (const s of subs) args.push('-map', `0:${s.index}`)
  const cover = info.cover.find((c) => ['mjpeg', 'png'].includes(c.codec_name))
  if (cover) args.push('-map', `0:${cover.index}`)

  if (p.reencodeVideo) {
    // CRF 18 is visually lossless for web sources; yuv420p (8-bit) is what every editor reads.
    args.push('-c:v:0', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v:0', 'high')
  } else {
    args.push('-c:v:0', 'copy')
  }
  if (info.audio.length) args.push('-c:a', p.reencodeAudio ? 'aac' : 'copy', ...(p.reencodeAudio ? ['-b:a', '256k'] : []))
  if (subs.length) args.push('-c:s', 'mov_text')
  if (cover) args.push('-c:v:1', 'copy', '-disposition:v:1', 'attached_pic')
  args.push('-map_metadata', '0', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', output)
  return args
}

// Converts `file` in place (same name, .mp4). Returns the new path, or the same path if nothing was needed.
export async function makeEditorReady(file, { ffmpegDir, signal, onProgress } = {}) {
  if (!ffmpegDir) throw new Error('The bundled ffmpeg is missing')
  const { ffmpeg, ffprobe } = ffmpegTools(ffmpegDir)
  const ext = path.extname(file).slice(1)
  const info = await probe(ffprobe, file)
  const p = plan(info, ext)
  if (!p) return { file, converted: false }

  const base = file.slice(0, file.length - path.extname(file).length)
  const finalPath = `${base}.mp4`
  const tmp = `${base}.premiere-ready.tmp.mp4`
  const total = info.duration ? info.duration * 1e6 : null
  let buf = ''
  const { code, err } = await run(ffmpeg, ffmpegArgs(info, p, file, tmp), {
    signal,
    onStdout: (chunk) => {
      buf += chunk
      const lines = buf.split(/\r?\n/)
      buf = lines.pop()
      for (const line of lines) {
        const m = /^out_time_us=(\d+)/.exec(line)
        if (m && total && onProgress) onProgress(Math.min(100, (Number(m[1]) / total) * 100))
      }
    }
  })
  if (signal?.aborted || code !== 0) {
    fs.rmSync(tmp, { force: true })
    if (signal?.aborted) throw new Error('Canceled')
    throw new Error(lastLine(err) || `ffmpeg exited with ${code}`)
  }
  fs.renameSync(tmp, finalPath) // replaces an .mp4 original
  if (finalPath !== file) fs.rmSync(file, { force: true }) // .mkv / .webm original
  return { file: finalPath, converted: true, from: p.from, video: p.reencodeVideo }
}

function lastLine(text = '') {
  return text.trim().split(/\r?\n/).filter(Boolean).pop() || ''
}
