#!/usr/bin/env node
// 仕上げた mp4 が「きれいにつながった 1 本の動画」になっているかを、フレームを調べて検査する。
// 問題が見つかったら終了コード 1 で終わる。納品の前に必ず通し、問題があれば原因を修正し、もう一度書き出す。
//
// 使い方:
//   node inspect-video.mjs --video final.mp4 [--sheet-dir <出力先>] [--band-h 88] [--card-sec 3] [--fade-out 1]
//                          [--ring-place band|top-right] [--caption-lines caption-lines.json] [--json]
//
// 検査する項目（フレームは 320×200 の白黒に縮めて比べる。差は 0〜255 の平均）:
//   1. 最初のフレームの透け: 最初の 0.8 秒のうちに、最初のフレームから画面が変わっていないか（フェードインで後ろの画面が透けると変わる）
//   2. 真っ白・真っ黒のフレーム（最後の暗転は除く）
//   3. 字幕の帯が欠けたフレーム: 帯の左端の余白（文字が来ない部分）が暗い単色であるか
//   4. 1〜2 フレームだけ画面が変わって戻る瞬き（一瞬だけ背景だけが見える、白い画面が挟まる、など）
//   5. 一瞬だけ縦にずれるフレーム（レイアウトがガクッと動く）
//   6. 進行中の表示がない静止区間: 画面が 1.5 秒以上変わらないのに、円形のカウントダウン（または回る弧）が動いていない時間
//   7. 字幕の折り返し（--caption-lines を渡したときだけ）: 録画のスクリプトが __rec.getCaptionLines() で集めた各行の文字を調べる。
//      行頭の句読点・閉じ括弧・小さい仮名・助詞、数字と助数詞（「1 / つ」）や英数字の語と助詞の分断、行末の開き括弧、3 行以上、
//      2 行の長さが大きく違う、を指摘する（映像からは行の切れ目が分からないので、DOM から集めた文字で調べる）
//   --sheet-dir を付けると、場面の切り替わりの前後 5 フレームを並べた画像と、最初の 8 フレームの画像を書き出す。目で確かめるのに使う

import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const W = 320
const H = 200
const FRAME_BYTES = W * H
const FIRST_FRAME_WINDOW_SEC = 0.8
// 最初のフレームから、この値（平均の差）以上変わったら「透けている」とみなす
const FIRST_FRAME_DIFF_LIMIT = 1.0
const BLANK_WHITE_MEAN = 235
const BLANK_BLACK_MEAN = 6
const BLANK_STD_LIMIT = 6
const BAND_STRIP_PX = 24
const BAND_DARK_MEAN = 90
const BAND_STD_LIMIT = 10
// 隣り合うフレームの差がこれを超え、前後のフレームは似ているとき「瞬き」とみなす
const FLICKER_DIFF_LIMIT = 5
const FLICKER_RETURN_RATIO = 0.4
const SHIFT_MAX_ROWS = 12
const SHIFT_IMPROVE_RATIO = 0.5
const STATIC_DIFF_LIMIT = 0.08
const MIN_STALL_SEC = 1.5
const RING_BOX_PX = 88 // 円形の表示（直径 56px）と余白を含む四方の大きさ。band のときは帯の高さを使う
// 円形のカウントダウンが動いているとみなす、0.5 秒前のフレームとの差（ring の枠の平均）と、その割合の下限。
// 弧は 1 フレームでわずかしか減らないので、少し間をあけて比べる
const RING_MOTION_SPAN_SEC = 0.5
const RING_FRAME_MOTION = 0.2
const RING_MOVING_RATIO = 0.7
// 静止が始まってから円形のプログレスが出るまでに許す秒数（短い待ちで出たり消えたりしないよう、出す前に待つため）
const RING_DELAY_SEC = 1.0
const TRANSITION_DIFF_LIMIT = 4
const MAX_SHEETS = 40
const SHEET_FRAMES = 5

const { values } = parseArgs({
  options: {
    video: { type: 'string' },
    'sheet-dir': { type: 'string' },
    'band-h': { type: 'string', default: '88' },
    'card-sec': { type: 'string', default: '3' },
    'ring-place': { type: 'string', default: 'band' },
    'caption-lines': { type: 'string' },
    'fade-out': { type: 'string', default: '1' },
    json: { type: 'boolean', default: false }
  }
})
if (!values.video) {
  console.error('usage: inspect-video.mjs --video final.mp4 [--sheet-dir dir] [--band-h 88] [--card-sec 3] [--fade-out 1] [--ring-place band|top-right] [--caption-lines file.json] [--json]')
  process.exit(1)
}

const probe = () => {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate',
    '-show_entries', 'format=duration', '-of', 'json', values.video
  ]).toString()
  const j = JSON.parse(out)
  const [num, den] = j.streams[0].r_frame_rate.split('/').map(Number)
  return { width: j.streams[0].width, height: j.streams[0].height, fps: num / den, duration: Number(j.format.duration) }
}
const info = probe()
const sx = W / info.width
const sy = H / info.height

const raw = execFileSync(
  'ffmpeg',
  ['-v', 'error', '-i', values.video, '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  { maxBuffer: 2 ** 31 - 1 }
)
const n = Math.floor(raw.length / FRAME_BYTES)
const at = (i) => i * FRAME_BYTES

// 円形のカウントダウンを置く場所は、差の計算から外す（動いていて当然のため）。
// band は字幕の帯の右端（画面の下端）、top-right は画面の右上
const ringInBand = values['ring-place'] !== 'top-right'
const ringBoxH = ringInBand ? Number(values['band-h']) : RING_BOX_PX
const ringCols = Math.ceil(RING_BOX_PX * sx)
const ringRows = Math.ceil(ringBoxH * sy)
const inRing = (x, y) => x >= W - ringCols && (ringInBand ? y >= H - ringRows : y < ringRows)

const meanAbsDiff = (a, b) => {
  let sum = 0
  let count = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (inRing(x, y)) continue
      sum += Math.abs(raw[at(a) + y * W + x] - raw[at(b) + y * W + x])
      count++
    }
  }
  return sum / count
}

const frameStats = (i) => {
  let sum = 0
  let sq = 0
  for (let k = 0; k < FRAME_BYTES; k++) {
    const v = raw[at(i) + k]
    sum += v
    sq += v * v
  }
  const mean = sum / FRAME_BYTES
  return { mean, std: Math.sqrt(Math.max(0, sq / FRAME_BYTES - mean * mean)) }
}

const bandRows0 = Math.floor((info.height - Number(values['band-h'])) * sy) + 2
const stripCols = Math.max(1, Math.floor(BAND_STRIP_PX * sx))
const bandStripStats = (i) => {
  let sum = 0
  let sq = 0
  let count = 0
  for (let y = bandRows0; y < H; y++) {
    for (let x = 0; x < stripCols; x++) {
      const v = raw[at(i) + y * W + x]
      sum += v
      sq += v * v
      count++
    }
  }
  const mean = sum / count
  return { mean, std: Math.sqrt(Math.max(0, sq / count - mean * mean)) }
}

const rowProfile = (i) => {
  const p = new Float64Array(bandRows0)
  for (let y = 0; y < bandRows0; y++) {
    let s = 0
    for (let x = 0; x < W - ringCols; x++) s += raw[at(i) + y * W + x] // 右上の ring は除く
    p[y] = s / (W - ringCols)
  }
  return p
}
const profileDiff = (a, b, dy) => {
  let s = 0
  let c = 0
  for (let y = Math.max(0, -dy); y < Math.min(a.length, a.length - dy); y++) {
    s += Math.abs(a[y] - b[y + dy])
    c++
  }
  return c > 0 ? s / c : Infinity
}

const sec = (i) => i / info.fps
const fmt = (t) => t.toFixed(2)
const issues = []
const add = (kind, time, message) => issues.push({ kind, time: Number(time.toFixed(2)), message })

// 前のフレームとの差（最初のフレームは 0）
const dPrev = new Float64Array(n)
for (let i = 1; i < n; i++) dPrev[i] = meanAbsDiff(i - 1, i)

// 1. 最初のフレームの透け
const windowEnd = Math.min(n - 1, Math.round(FIRST_FRAME_WINDOW_SEC * info.fps))
let firstMax = 0
for (let k = 1; k <= windowEnd; k++) firstMax = Math.max(firstMax, meanAbsDiff(0, k))
if (firstMax > FIRST_FRAME_DIFF_LIMIT) {
  // 画面が落ち着く最初のフレームを探す。先頭の切り落としが足りないときは、その秒数だけ足せばよい
  const settled = (k) => {
    for (let j = 1; j <= windowEnd && k + j < n; j++) if (meanAbsDiff(k, k + j) > FIRST_FRAME_DIFF_LIMIT) return false
    return true
  }
  let settleFrame = 0
  while (settleFrame < n - windowEnd - 1 && !settled(settleFrame)) settleFrame++
  const hint = settleFrame > 0 && settleFrame < n - windowEnd - 1
    ? `先頭を ${fmt(sec(settleFrame))} 秒さらに切り落とすと、最初のフレームが安定します。フェードインでなく最初から不透明なカードかも確かめてください`
    : 'タイトルカードがフェードインして、後ろの画面が透けている可能性があります'
  add('first-frame', 0, `最初のフレームが最初の ${FIRST_FRAME_WINDOW_SEC} 秒のあいだに変わっています（差 ${firstMax.toFixed(1)}）。${hint}`)
}

// 2. 真っ白・真っ黒、3. 字幕の帯の欠け
const fadeStartSec = info.duration - Number(values['fade-out']) - 0.3
const group = (frames, kind, text) => {
  let start = null
  frames.forEach((flag, i) => {
    if (flag && start === null) start = i
    if ((!flag || i === frames.length - 1) && start !== null) {
      const end = flag ? i : i - 1
      add(kind, sec(start), `${text}（${fmt(sec(start))}〜${fmt(sec(end + 1))} 秒、${end - start + 1} フレーム）`)
      start = null
    }
  })
}
const white = []
const black = []
const bandMissing = []
for (let i = 0; i < n; i++) {
  const s = frameStats(i)
  white.push(s.mean > BLANK_WHITE_MEAN && s.std < BLANK_STD_LIMIT)
  black.push(s.mean < BLANK_BLACK_MEAN && s.std < BLANK_STD_LIMIT && sec(i) < fadeStartSec)
  const b = bandStripStats(i)
  bandMissing.push(!(b.mean < BAND_DARK_MEAN && b.std < BAND_STD_LIMIT))
}
group(white, 'blank-white', '真っ白なフレームがあります')
group(black, 'blank-black', '最後の暗転以外で真っ黒なフレームがあります')
group(bandMissing, 'band-missing', '字幕の帯が欠けています（帯の位置に画面が見えています。遷移の途中で帯が作り直された可能性があります）')

// 4. 瞬き
for (let i = 1; i < n - 1; i++) {
  for (const span of [1, 2]) {
    const j = i + span - 1
    if (j + 1 >= n) continue
    const enter = dPrev[i]
    const leave = dPrev[j + 1]
    if (Math.min(enter, leave) <= FLICKER_DIFF_LIMIT) continue
    if (meanAbsDiff(i - 1, j + 1) < FLICKER_RETURN_RATIO * Math.min(enter, leave)) {
      add('flicker', sec(i), `${span} フレームだけ画面が変わってすぐ戻っています（${fmt(sec(i))} 秒、差 ${enter.toFixed(1)}）`)
      i = j
      break
    }
  }
}

// 5. 一瞬だけ縦にずれるフレーム
const profiles = new Map()
const profile = (i) => {
  if (!profiles.has(i)) profiles.set(i, rowProfile(i))
  return profiles.get(i)
}
const shiftAt = (i) => {
  if (i < 1 || dPrev[i] <= FLICKER_DIFF_LIMIT) return 0
  const a = profile(i)
  const b = profile(i - 1)
  const base = profileDiff(a, b, 0)
  let best = 0
  let bestScore = base
  for (let dy = -SHIFT_MAX_ROWS; dy <= SHIFT_MAX_ROWS; dy++) {
    if (dy === 0) continue
    const score = profileDiff(a, b, dy)
    if (score < bestScore) { best = dy; bestScore = score }
  }
  return best !== 0 && bestScore < SHIFT_IMPROVE_RATIO * base ? best : 0
}
const shifts = Array.from({ length: n }, (_, i) => shiftAt(i))
for (let i = 1; i < n; i++) {
  if (shifts[i] !== 0 && shifts[i - 1] === 0 && (i + 1 >= n || shifts[i + 1] === 0)) {
    add('jump', sec(i), `画面が一度だけ縦に約 ${Math.round(Math.abs(shifts[i]) / sy)}px ずれています（${fmt(sec(i))} 秒）`)
  }
}

// 6. 進行中の表示がない静止区間
const ringMotion = (() => {
  const x = info.width - RING_BOX_PX
  const y = ringInBand ? info.height - ringBoxH : 0
  const buf = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', values.video, '-vf', `crop=${RING_BOX_PX}:${ringBoxH}:${x}:${y},format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { maxBuffer: 2 ** 31 - 1 }
  )
  const size = RING_BOX_PX * ringBoxH
  const span = Math.max(1, Math.round(RING_MOTION_SPAN_SEC * info.fps))
  const motion = new Float64Array(n)
  for (let i = span; i < n && (i + 1) * size <= buf.length; i++) {
    let s = 0
    for (let k = 0; k < size; k++) s += Math.abs(buf[i * size + k] - buf[(i - span) * size + k])
    motion[i] = s / size
  }
  return motion
})()
const minStallFrames = Math.round(MIN_STALL_SEC * info.fps)
const cardSec = Number(values['card-sec'])
let stallStart = null
for (let i = 1; i <= n; i++) {
  const still = i < n && dPrev[i] < STATIC_DIFF_LIMIT
  if (still && stallStart === null) stallStart = i - 1
  if (!still && stallStart !== null) {
    const end = i - 1
    const length = end - stallStart
    const isCard = sec(stallStart) < 0.1 && sec(end) <= cardSec || sec(end) >= fadeStartSec - 0.3 && sec(stallStart) >= info.duration - cardSec - Number(values['fade-out'])
    if (length >= minStallFrames && !isCard) {
      const from = stallStart + 1 + Math.round(RING_DELAY_SEC * info.fps)
      let moving = 0
      for (let k = from; k <= end; k++) if (ringMotion[k] > RING_FRAME_MOTION) moving++
      if (moving / Math.max(1, end - from + 1) < RING_MOVING_RATIO) {
        add('stall-no-ring', sec(stallStart), `画面が ${fmt(sec(length))} 秒変わらず、円形のカウントダウンも動いていません（${fmt(sec(stallStart))}〜${fmt(sec(end))} 秒）`)
      }
    }
    stallStart = null
  }
}

// 7. 字幕の折り返し
const LINE_START_FORBIDDEN = /^[、。，．,.)）」』】〉》!?！？:：;；ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ・…%]/
const LINE_START_PARTICLE = /^(?:[はがをにへとでのもや](?![ぁ-ん])|から|まで|より|など|では|には|とは|でも|です|ます)/
const COUNTER_START = /^[つ個件回本枚人台日月年分秒円歳社名]/
const LINE_END_OPENING = /[「『（(【〈《]$/
const BALANCE_MIN_RATIO = 0.5
const MAX_CAPTION_LINES = 2
const lintCaption = ({ caption, lines }) => {
  const problems = []
  const lens = lines.map((l) => [...l.trim()].length)
  lines.forEach((raw, k) => {
    const line = raw.trim()
    const prev = k > 0 ? lines[k - 1].trim() : ''
    if (LINE_START_FORBIDDEN.test(line)) problems.push(`${k + 1} 行目の行頭に句読点・閉じ括弧・小さい仮名があります（「${line.slice(0, 6)}」）`)
    else if (k > 0 && LINE_START_PARTICLE.test(line)) problems.push(`${k + 1} 行目が助詞で始まっています（「${line.slice(0, 6)}」）`)
    if (k > 0 && /[0-9０-９]$/.test(prev) && COUNTER_START.test(line)) problems.push(`数字と助数詞が行をまたいで分かれています（「…${prev.slice(-3)}」と「${line.slice(0, 3)}…」）`)
    else if (k > 0 && /[A-Za-z0-9]$/.test(prev) && /^[ぁ-ん]/.test(line)) problems.push(`英数字の語と、続くひらがなが行をまたいで分かれています（「…${prev.slice(-4)}」と「${line.slice(0, 3)}…」）`)
    if (k < lines.length - 1 && LINE_END_OPENING.test(line)) problems.push(`${k + 1} 行目が開き括弧で終わっています`)
  })
  if (lines.length > MAX_CAPTION_LINES) problems.push(`${lines.length} 行に分かれています（${MAX_CAPTION_LINES} 行までにするため、文を短くしてください）`)
  if (lines.length === 2 && Math.min(...lens) < BALANCE_MIN_RATIO * Math.max(...lens)) problems.push(`2 行の長さが大きく違います（${lens[0]} 文字と ${lens[1]} 文字）`)
  return problems.map((m) => `字幕「${caption.slice(0, 16)}…」: ${m}`)
}
if (values['caption-lines']) {
  const captions = JSON.parse(readFileSync(values['caption-lines'], 'utf8'))
  for (const c of captions) for (const m of lintCaption(c)) add('caption-wrap', 0, m)
}

// 目で確かめるための画像
const sheets = []
if (values['sheet-dir']) {
  const dir = values['sheet-dir']
  mkdirSync(dir, { recursive: true })
  const tile = (name, startFrame, count) => {
    const file = join(dir, name)
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-ss', String(Math.max(0, startFrame) / info.fps), '-i', values.video,
      '-vf', `scale=384:-1,tile=${count}x1`, '-frames:v', '1', file
    ])
    sheets.push(file)
  }
  tile('first-frames.png', 0, 8)
  const events = []
  for (let i = 1; i < n; i++) {
    if (dPrev[i] > TRANSITION_DIFF_LIMIT && dPrev[i] >= dPrev[i - 1] && (i + 1 >= n || dPrev[i] >= dPrev[i + 1])) events.push(i)
  }
  events.sort((a, b) => dPrev[b] - dPrev[a])
  events.slice(0, MAX_SHEETS).sort((a, b) => a - b).forEach((i) => {
    tile(`transition-${sec(i).toFixed(2)}s.png`, i - Math.floor(SHEET_FRAMES / 2), SHEET_FRAMES)
  })
}

const result = {
  video: values.video, frames: n, fps: info.fps, duration: Number(info.duration.toFixed(2)),
  ok: issues.length === 0, issues, sheets
}
if (values.json) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log(`検査: ${values.video}（${n} フレーム、${info.fps} fps、${info.duration.toFixed(1)} 秒）`)
  if (issues.length === 0) console.log('問題は見つかりませんでした')
  for (const i of issues) console.log(`  [${i.kind}] ${i.message}`)
  if (sheets.length) console.log(`確認用の画像: ${values['sheet-dir']}（${sheets.length} 枚）`)
}
process.exit(issues.length === 0 ? 0 : 1)
