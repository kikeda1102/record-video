#!/usr/bin/env node
// 字幕の文を VOICEVOX で読み上げ音声（WAV）にし、長さの一覧（manifest.json）を書き出す。
// 録画の前に実行し、各場面の長さを「読み上げの長さ＋間」で決めるために使う。
//
// 使い方:
//   node voicevox-narrate.mjs --lines lines.json --out <出力フォルダ> [--speaker 春日部つむぎ] [--style ノーマル] [--speed 1.1] [--pause 0.5]
//   lines.json は読み上げる文の配列（例: ["曲のフォルダを登録すると、…", "..."]）。
//   字幕の文をそのまま使うと、英語の名前（BeatMist）、版の番号（1.5.0）、読みの分かれる漢字（黄色）を
//   VOICEVOX が意図しない読みや間で読むことがある。そういう語は読み上げの文だけカナで書く（ビートミスト、いってんごーてんぜろ、きいろ）。
//   manifest.json の kana に VOICEVOX の読み方が入るので、録画の前に確かめる（「、」は間が入る所）
//
// VOICEVOX のアプリは開かず、同梱の音声合成エンジンだけを画面なしで起動する。
// すでにエンジンが動いていればそれを使い、自分で起動したときだけ最後に止める。
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const ENGINE_PATH = '/Applications/VOICEVOX.app/Contents/Resources/vv-engine/run'
const ENGINE_URL = 'http://127.0.0.1:50021'
const ENGINE_PORT = '50021'
const ENGINE_START_TIMEOUT_MS = 60_000
const POLL_INTERVAL_MS = 500
// WAV の先頭 44 バイトのうち、バイトレートが入っている位置
const WAV_BYTE_RATE_OFFSET = 28
const WAV_HEADER_BYTES = 44

const { values } = parseArgs({
  options: {
    lines: { type: 'string' },
    out: { type: 'string' },
    speaker: { type: 'string', default: '春日部つむぎ' },
    style: { type: 'string', default: 'ノーマル' },
    speed: { type: 'string', default: '1.1' },
    // 読点で入る間の長さの倍率。既定の間（0.3〜0.5 秒）は動画の読み上げには長く、途切れて聞こえるため短くする
    pause: { type: 'string', default: '0.5' }
  }
})
if (!values.lines || !values.out) {
  console.error('usage: voicevox-narrate.mjs --lines lines.json --out <dir> [--speaker 名前] [--style スタイル] [--speed 1.1]')
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const isEngineUp = async () => {
  try {
    return (await fetch(`${ENGINE_URL}/version`)).ok
  } catch {
    return false
  }
}

const startEngine = async () => {
  const child = spawn(ENGINE_PATH, ['--host', '127.0.0.1', '--port', ENGINE_PORT], { stdio: 'ignore' })
  const deadline = Date.now() + ENGINE_START_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (await isEngineUp()) return child
    await sleep(POLL_INTERVAL_MS)
  }
  child.kill()
  throw new Error(`VOICEVOX のエンジンが ${ENGINE_START_TIMEOUT_MS / 1000} 秒以内に起動しませんでした`)
}

const findStyleId = async (speakerName, styleName) => {
  const speakers = await (await fetch(`${ENGINE_URL}/speakers`)).json()
  const speaker = speakers.find((s) => s.name === speakerName)
  if (!speaker) throw new Error(`話者「${speakerName}」が見つかりません: ${speakers.map((s) => s.name).join(', ')}`)
  const style = speaker.styles.find((s) => s.name === styleName) ?? speaker.styles[0]
  return style.id
}

const synthesize = async (text, styleId, speed, pause) => {
  const q = new URLSearchParams({ text, speaker: String(styleId) })
  const query = await (await fetch(`${ENGINE_URL}/audio_query?${q}`, { method: 'POST' })).json()
  query.speedScale = speed
  query.pauseLengthScale = pause
  // 読み方（カナ）を manifest に残し、数字や英語の名前、読みの分かれる漢字を正しく読んでいるかを確かめられるようにする
  const kana = query.kana
  const res = await fetch(`${ENGINE_URL}/synthesis?speaker=${styleId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query)
  })
  if (!res.ok) throw new Error(`音声の合成に失敗しました（${res.status}）: ${text}`)
  return { wav: Buffer.from(await res.arrayBuffer()), kana }
}

const wavDurationSec = (buf) => (buf.length - WAV_HEADER_BYTES) / buf.readUInt32LE(WAV_BYTE_RATE_OFFSET)

const main = async () => {
  const lines = JSON.parse(readFileSync(values.lines, 'utf8'))
  mkdirSync(values.out, { recursive: true })
  const engine = (await isEngineUp()) ? null : await startEngine()
  try {
    const styleId = await findStyleId(values.speaker, values.style)
    const manifest = []
    for (const [i, text] of lines.entries()) {
      const { wav, kana } = await synthesize(text, styleId, Number(values.speed), Number(values.pause))
      const file = join(values.out, `narration-${String(i).padStart(2, '0')}.wav`)
      writeFileSync(file, wav)
      manifest.push({ text, kana, file, durationSec: Number(wavDurationSec(wav).toFixed(3)) })
    }
    const result = { speaker: values.speaker, credit: `VOICEVOX:${values.speaker}`, lines: manifest }
    writeFileSync(join(values.out, 'manifest.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
  } finally {
    engine?.kill()
  }
}

await main()
