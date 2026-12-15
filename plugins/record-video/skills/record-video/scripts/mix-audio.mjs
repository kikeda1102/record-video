#!/usr/bin/env node
// 仕上げた映像に、読み上げと BGM を重ね、最後を黒と無音へ落とす。
//
// 使い方:
//   node mix-audio.mjs --video in.mp4 --out out.mp4 \
//     --manifest narration/manifest.json --cues cues.json \
//     [--bgm ~/Music/record-video-bgm/xxx.mp3] [--bgm-db=-18] [--fade-out 1]
//
//   manifest.json は voicevox-narrate.mjs の出力。cues.json は読み上げを始める時刻（秒）の配列で、
//   manifest の lines と同じ順にする。時刻は「仕上げた映像（冒頭を切り落としたあと）」の 0 秒からの秒数。
//   --bgm を省くと、読み上げだけを重ねる。
//   --bgm-db は負の数なので、--bgm-db=-18 のように = でつないで渡す（空白で区切るとオプションと見なされて失敗する）。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

// BGM を上げ始めてから所定の音量に届くまでの秒数
const BGM_FADE_IN_SEC = 1
// 読み上げの間、BGM をどれだけ下げるか（sidechaincompress の強さ）
const DUCK_THRESHOLD = 0.02
const DUCK_RATIO = 8
const DUCK_ATTACK_MS = 50
const DUCK_RELEASE_MS = 400
const AUDIO_SAMPLE_RATE = 48000
const MS_PER_SEC = 1000

const { values } = parseArgs({
  options: {
    video: { type: 'string' },
    out: { type: 'string' },
    manifest: { type: 'string' },
    cues: { type: 'string' },
    bgm: { type: 'string' },
    'bgm-db': { type: 'string', default: '-18' },
    'fade-out': { type: 'string', default: '1' }
  }
})
if (!values.video || !values.out || !values.manifest || !values.cues) {
  console.error('usage: mix-audio.mjs --video in.mp4 --out out.mp4 --manifest manifest.json --cues cues.json [--bgm file] [--bgm-db=-18] [--fade-out 1]')
  process.exit(1)
}

const probeDuration = (file) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim())

const { lines } = JSON.parse(readFileSync(values.manifest, 'utf8'))
const cues = JSON.parse(readFileSync(values.cues, 'utf8'))
if (cues.length !== lines.length) {
  throw new Error(`cues（${cues.length} 件）と読み上げ（${lines.length} 件）の数が合いません`)
}

const duration = probeDuration(values.video)
const fadeOut = Number(values['fade-out'])
const fadeStart = Math.max(0, duration - fadeOut)

const inputs = ['-i', values.video, ...lines.flatMap((l) => ['-i', l.file])]
const narrationLabels = lines.map((_, i) => `n${i}`)
const filters = lines.map((_, i) => {
  const delayMs = Math.round(cues[i] * MS_PER_SEC)
  return `[${i + 1}:a]aresample=${AUDIO_SAMPLE_RATE},aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs}[n${i}]`
})
filters.push(
  `${narrationLabels.map((l) => `[${l}]`).join('')}amix=inputs=${lines.length}:normalize=0,apad,atrim=0:${duration}[narr]`
)

let finalAudio = 'narr'
if (values.bgm) {
  // BGM が動画より短いときは繰り返す
  inputs.push('-stream_loop', '-1', '-i', values.bgm)
  const bgmIndex = lines.length + 1
  filters.push(
    '[narr]asplit=2[narrmix][narrkey]',
    `[${bgmIndex}:a]aresample=${AUDIO_SAMPLE_RATE},aformat=channel_layouts=stereo,atrim=0:${duration},volume=${values['bgm-db']}dB,afade=t=in:d=${BGM_FADE_IN_SEC}[bgmraw]`,
    `[bgmraw][narrkey]sidechaincompress=threshold=${DUCK_THRESHOLD}:ratio=${DUCK_RATIO}:attack=${DUCK_ATTACK_MS}:release=${DUCK_RELEASE_MS}[bgmduck]`,
    '[bgmduck][narrmix]amix=inputs=2:normalize=0[mixed]'
  )
  finalAudio = 'mixed'
}
filters.push(`[${finalAudio}]afade=t=out:st=${fadeStart}:d=${fadeOut}[aout]`)
filters.push(`[0:v]fade=t=out:st=${fadeStart}:d=${fadeOut}[vout]`)

execFileSync(
  'ffmpeg',
  [
    '-y', '-loglevel', 'error', ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(duration),
    values.out
  ],
  { stdio: 'inherit' }
)
console.log(`mix-audio: ${values.out}（${duration.toFixed(1)} 秒、最後の ${fadeOut} 秒で暗転）`)
