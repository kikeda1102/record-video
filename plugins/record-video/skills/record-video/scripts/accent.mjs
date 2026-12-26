// VOICEVOX の読み方（AquesTalk 風の記法）の下がり目（'）を、語ごとに決めた位置へ直す。
// VOICEVOX のユーザー辞書は、アプリで使っている人の設定を書き換えてしまうので使わない。

// readings は VOICEVOX が返すモーラの並び（' と _ を除いたもの）。同じ語でも文脈で長音の表記が変わる
export const DEFAULT_ACCENTS = [
  // 東京大学の OJAD（韻律読み上げチュータ）の推定でもクラのあとで下がる。VOICEVOX の既定は平板になる
  { word: 'SoundCloud', readings: ['サウンドクラウド'], accent: "サウンドクラ'ウド" },
  // ジェのあとで下げ、イを上げない
  { word: 'CDJ', readings: ['シイディイジェエ', 'シイディイジェイ'], accent: "シイディイジェ'エ" },
  { word: 'DJ', readings: ['ディイジェエ', 'ディイジェイ'], accent: "ディイジェ'エ" }
]

// 語のうしろに続いていても、語のアクセントを変えない助詞や文末の形
const FUNCTION_WORDS = /^(?:カラ|マデ|ヨリ|デス|マス|[ガオニワノデトモエヤカヨネサ])*$/
// VOICEVOX の読み方は長音を母音で書くので、辞書の「ー」も直前の母音に置き換えて照合する
const VOWEL_ROWS = {
  ア: 'アァカガサザタダナハバパマヤャラワヮ',
  イ: 'イィキギシジチヂニヒビピミリ',
  ウ: 'ウゥクグスズツヅヌフブプムユュルヴ',
  エ: 'エェケゲセゼテデネヘベペメレ',
  オ: 'オォコゴソゾトドノホボポモヨョロヲ'
}
const vowelOf = (kana) => Object.keys(VOWEL_ROWS).find((v) => VOWEL_ROWS[v].includes(kana)) ?? 'ー'
const expandLongVowels = (s) =>
  [...s].reduce((out, c) => out + (c === 'ー' ? vowelOf(out.replaceAll("'", '').slice(-1)) : c), '')

const normalizeEntry = (entry) => ({ ...entry, readings: entry.readings.map(expandLongVowels), accent: expandLongVowels(entry.accent) })

export const isValidEntry = (e) =>
  typeof e?.word === 'string' &&
  Array.isArray(e.readings) &&
  e.readings.length > 0 &&
  e.readings.every((r) => typeof r === 'string') &&
  typeof e.accent === 'string' &&
  /^[^']+'[^']*$/.test(e.accent) &&
  e.readings.map(expandLongVowels).includes(expandLongVowels(e.accent.replace("'", '')))

const PHRASE_SEPARATOR = /([/、])/
const marks = /['_？]/g
const bare = (s) => s.replace(marks, '')

// ' と _ を数えずに、先頭から count 文字目の直後の位置を返す
const indexAfter = (s, count) => {
  let seen = 0
  for (let i = 0; i < s.length; i++) {
    if (!"'_？".includes(s[i]) && ++seen === count) return i + 1
  }
  return s.length
}

const fixPhrase = (phrase, entry, warnings) => {
  const plain = bare(phrase)
  // 長い語の中の一部（シイディイジェエの中のディイジェエなど）は、長い語の側で扱う
  const reading = entry.readings.find((r) => plain.startsWith(r))
  if (!reading) {
    if (entry.readings.some((r) => plain.includes(r))) {
      warnings.push(`「${entry.word}」が区切りの途中にあるため直していません: ${phrase}`)
    }
    return phrase
  }
  if (!FUNCTION_WORDS.test(plain.slice(reading.length))) {
    warnings.push(`「${entry.word}」のうしろに別の語が続くため直していません（複合語は辞書に足す）: ${phrase}`)
    return phrase
  }
  const downAfter = entry.accent.indexOf("'")
  const stripped = phrase.replaceAll("'", '')
  const at = indexAfter(stripped, downAfter)
  return `${stripped.slice(0, at)}'${stripped.slice(at)}`
}

// 1 つの語が 2 つ以上の区切りに分かれて読まれた場合は、先に 1 つにまとめる
const joinSplitWords = (tokens, entry) => {
  for (let i = 0; i + 2 < tokens.length; i += 2) {
    if (tokens[i + 1] !== '/') continue
    const joined = bare(tokens[i]) + bare(tokens[i + 2])
    const split = entry.readings.some((r) => joined.startsWith(r) && !bare(tokens[i]).startsWith(r) && r.startsWith(bare(tokens[i])))
    if (split) tokens.splice(i, 3, tokens[i].replaceAll("'", '') + tokens[i + 2])
  }
  return tokens
}

export const applyAccents = (kana, entries) => {
  const warnings = []
  const matched = new Set()
  // 長い語を先に当てる
  const sorted = entries.map(normalizeEntry).sort((a, b) => b.readings[0].length - a.readings[0].length)
  let tokens = kana.split(PHRASE_SEPARATOR)
  const done = new Set()
  for (const entry of sorted) {
    tokens = joinSplitWords(tokens, entry)
    for (let i = 0; i < tokens.length; i += 2) {
      if (done.has(tokens[i])) continue
      if (!entry.readings.some((r) => bare(tokens[i]).includes(r))) continue
      matched.add(entry.word)
      tokens[i] = fixPhrase(tokens[i], entry, warnings)
      done.add(tokens[i])
    }
  }
  return { kana: tokens.join(''), warnings, matched }
}

// 辞書にない長いカタカナ語で、下がり目が助詞のうしろにしかないものは、平板か誤りかを人が確かめる
const PARTICLE_TAIL = /[ガオニワノデトモエヤ]'$/
const SUSPECT_MIN_LENGTH = 6

export const findSuspects = (kana, entries) =>
  kana
    .split(PHRASE_SEPARATOR)
    .filter((_, i) => i % 2 === 0)
    .filter((p) => PARTICLE_TAIL.test(p.replace(/[_？]/g, '')) && bare(p).length >= SUSPECT_MIN_LENGTH)
    .filter((p) => !entries.map(normalizeEntry).some((e) => e.readings.some((r) => bare(p).startsWith(r))))
