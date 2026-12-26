#!/usr/bin/env node
// 字幕の文を VOICEVOX で読み上げ音声（WAV）にし、長さの一覧（manifest.json）を書き出す。
// 録画の前に実行し、各場面の長さを「読み上げの長さ＋間」で決めるために使う。
//
// 使い方:
//   node voicevox-narrate.mjs --lines lines.json --out <出力フォルダ> [--speaker 春日部つむぎ] [--style ノーマル] [--speed 1.1] [--pause 0.5] [--accents accents.json]
//   lines.json は読み上げる文の配列（例: ["曲のフォルダを登録すると、…", "..."]）。
//   字幕の文をそのまま使うと、英語の名前（BeatMist）、版の番号（1.5.0）、読みの分かれる漢字（黄色）を
//   VOICEVOX が意図しない読みや間で読むことがある。そういう語は読み上げの文だけカナで書く（ビートミスト、いってんごーてんぜろ、きいろ）。
//   manifest.json の kana に VOICEVOX の読み方が入るので、録画の前に確かめる（「、」は間が入る所、「'」は音が下がる所）
//
// アクセントは accent.mjs の辞書の語を直してから合成する。語を足すときは --accents で JSON を渡す:
//   [{ "word": "FooCloud", "readings": ["フークラウド"], "accent": "フークラ'ウド" }]
//   readings は manifest.json の kana から ' と _ を除いた形で書く。
//
// VOICEVOX のアプリは開かず、同梱の音声合成エンジンだけを画面なしで起動する。
// すでにエンジンが動いていればそれを使い、自分で起動したときだけ最後に止める。
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { applyAccents, DEFAULT_ACCENTS, findSuspects, isValidEntry } from './accent.mjs'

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
    pause: { type: 'string', default: '0.5' },
    accents: { type: 'string' }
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

// --accents の語は、同じ語の既定より優先する
const loadAccents = () => {
  if (!values.accents) return DEFAULT_ACCENTS
  const custom = JSON.parse(readFileSync(values.accents, 'utf8'))
  if (!Array.isArray(custom) || !custom.every(isValidEntry)) {
    throw new Error("--accents は { word, readings: [...], accent } の配列にしてください（accent には ' を 1 つ書き、' を除いた形を readings のどれかと同じにします）")
  }
  return [...custom, ...DEFAULT_ACCENTS.filter((d) => !custom.some((c) => c.word === d.word))]
}

const synthesize = async (text, styleId, speed, pause, accents) => {
  const q = new URLSearchParams({ text, speaker: String(styleId) })
  const query = await (await fetch(`${ENGINE_URL}/audio_query?${q}`, { method: 'POST' })).json()
  query.speedScale = speed
  query.pauseLengthScale = pause
  // 読み方（カナ）を manifest に残し、数字や英語の名前、読みの分かれる漢字とアクセントを確かめられるようにする
  const { kana, warnings, matched } = applyAccents(query.kana, accents)
  if (kana !== query.kana) {
    const params = new URLSearchParams({ text: kana, speaker: String(styleId), is_kana: 'true' })
    const phrases = await fetch(`${ENGINE_URL}/accent_phrases?${params}`, { method: 'POST' })
    if (!phrases.ok) throw new Error(`アクセントを直した読み方を解釈できませんでした（${phrases.status}）: ${kana}`)
    query.accent_phrases = await phrases.json()
  }
  const suspects = findSuspects(kana, accents)
  warnings.push(...suspects.map((p) => `下がる所が助詞のうしろにしかありません。アクセントを確かめてください: ${p}`))
  const res = await fetch(`${ENGINE_URL}/synthesis?speaker=${styleId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query)
  })
  if (!res.ok) throw new Error(`音声の合成に失敗しました（${res.status}）: ${text}`)
  return { wav: Buffer.from(await res.arrayBuffer()), kana, warnings, matched }
}

const wavDurationSec = (buf) => (buf.length - WAV_HEADER_BYTES) / buf.readUInt32LE(WAV_BYTE_RATE_OFFSET)

const main = async () => {
  const lines = JSON.parse(readFileSync(values.lines, 'utf8'))
  mkdirSync(values.out, { recursive: true })
  const accents = loadAccents()
  const engine = (await isEngineUp()) ? null : await startEngine()
  try {
    const styleId = await findStyleId(values.speaker, values.style)
    const manifest = []
    const matchedWords = new Set()
    for (const [i, text] of lines.entries()) {
      const { wav, kana, warnings, matched } = await synthesize(text, styleId, Number(values.speed), Number(values.pause), accents)
      for (const word of matched) matchedWords.add(word)
      for (const w of warnings) console.error(`警告（${i + 1} 文目）: ${w}`)
      const file = join(values.out, `narration-${String(i).padStart(2, '0')}.wav`)
      writeFileSync(file, wav)
      manifest.push({ text, kana, warnings, file, durationSec: Number(wavDurationSec(wav).toFixed(3)) })
    }
    // 書いた読みが VOICEVOX の読み方と違うと、何も直さずに終わるので知らせる
    for (const { word } of accents.filter((e) => !DEFAULT_ACCENTS.includes(e) && !matchedWords.has(e.word))) {
      console.error(`警告: --accents の「${word}」はどの文にも一致しませんでした。readings を manifest.json の kana と比べてください`)
    }
    const result = { speaker: values.speaker, credit: `VOICEVOX:${values.speaker}`, lines: manifest }
    writeFileSync(join(values.out, 'manifest.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
  } finally {
    engine?.kill()
  }
}

await main()
