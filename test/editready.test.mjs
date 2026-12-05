// Premiere-ready conversion against real files made with the bundled ffmpeg.
// Run: node --test test/editready.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ffmpegTools, makeEditorReady, plan, probe } from '../src/main/editready.js'

const { ffmpegPath } = createRequire(import.meta.url)('ffmpeg-ffprobe-static')
const dir = dirname(ffmpegPath)
const { ffmpeg, ffprobe } = ffmpegTools(dir)
const work = mkdtempSync(join(tmpdir(), 'iv-editready-'))
test.after(() => rmSync(work, { recursive: true, force: true }))

// 2 s 640x360 test pattern with a tone, encoded as the given codecs.
function make(name, video, audio, extra = []) {
  const out = join(work, name)
  execFileSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', ...video, '-c:a', ...audio, ...extra, out
  ])
  return out
}

const codecs = async (file) => {
  const info = await probe(ffprobe, file)
  return { v: info.video.map((s) => `${s.codec_name}/${s.pix_fmt}`), a: info.audio.map((s) => s.codec_name), d: info.duration, cover: info.cover.length }
}

test('AV1 + Opus .mp4 (the Facebook case) becomes H.264 + AAC under the same name', async () => {
  const src = make('fb [123].mp4', ['libsvtav1', '-pix_fmt', 'yuv420p10le'], ['libopus'])
  assert.deepEqual((await codecs(src)).v, ['av1/yuv420p10le'])
  let last = 0
  const r = await makeEditorReady(src, { ffmpegDir: dir, onProgress: (p) => (last = p) })
  assert.equal(r.file, src)
  assert.equal(r.converted, true)
  assert.equal(r.from, 'av1')
  const c = await codecs(r.file)
  assert.deepEqual(c.v, ['h264/yuv420p'])
  assert.deepEqual(c.a, ['aac'])
  assert.ok(Math.abs(c.d - 2) < 0.2, `duration ${c.d}`)
  assert.ok(last > 90, `progress reached ${last}`)
  assert.ok(!existsSync(src.replace('.mp4', '.premiere-ready.tmp.mp4')))
})

test('VP9 + Opus .webm becomes .mp4 and the .webm is removed', async () => {
  const src = make('yt [abc].webm', ['libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime'], ['libopus'])
  const r = await makeEditorReady(src, { ffmpegDir: dir })
  assert.equal(r.file, join(work, 'yt [abc].mp4'))
  assert.ok(!existsSync(src))
  const c = await codecs(r.file)
  assert.deepEqual(c.v, ['h264/yuv420p'])
  assert.deepEqual(c.a, ['aac'])
})

test('H.264 + Opus .mkv keeps the video stream as is (copy) and only fixes audio and container', async () => {
  const src = make('mix.mkv', ['libx264', '-pix_fmt', 'yuv420p'], ['libopus'])
  const info = await probe(ffprobe, src)
  assert.deepEqual(plan(info, 'mkv'), { reencodeVideo: false, reencodeAudio: true, from: 'h264' })
  const r = await makeEditorReady(src, { ffmpegDir: dir })
  const c = await codecs(r.file)
  assert.deepEqual(c.v, ['h264/yuv420p'])
  assert.deepEqual(c.a, ['aac'])
})

test('H.264 + AAC .mp4 is left alone', async () => {
  const src = make('ok.mp4', ['libx264', '-pix_fmt', 'yuv420p'], ['aac'])
  const r = await makeEditorReady(src, { ffmpegDir: dir })
  assert.deepEqual(r, { file: src, converted: false })
})

test('an embedded cover picture survives conversion', async () => {
  const src = make('cover-src.mp4', ['libsvtav1'], ['aac'])
  const jpg = join(work, 'cover.jpg')
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:size=320x180', '-frames:v', '1', jpg])
  const withCover = join(work, 'cover.mp4')
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-i', jpg, '-map', '0', '-map', '1', '-c', 'copy', '-disposition:v:1', 'attached_pic', withCover])
  assert.equal((await codecs(withCover)).cover, 1)
  const r = await makeEditorReady(withCover, { ffmpegDir: dir })
  const c = await codecs(r.file)
  assert.deepEqual(c.v, ['h264/yuv420p'])
  assert.equal(c.cover, 1)
})

test('audio-only files are never touched', async () => {
  const out = join(work, 'song.m4a')
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'aac', out])
  const r = await makeEditorReady(out, { ffmpegDir: dir })
  assert.equal(r.converted, false)
})

test('a cancel stops ffmpeg and leaves the original and no temp file', async () => {
  const src = make('cancel.mp4', ['libsvtav1'], ['libopus'])
  const controller = new AbortController()
  const p = makeEditorReady(src, { ffmpegDir: dir, signal: controller.signal })
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(p, /Canceled/)
  assert.ok(existsSync(src))
  assert.ok(!existsSync(src.replace('.mp4', '.premiere-ready.tmp.mp4')))
  assert.deepEqual((await codecs(src)).v.map((v) => v.split('/')[0]), ['av1'])
})
