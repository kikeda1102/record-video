// 録画用の重ね表示（字幕の帯、タイトルカードと終わりの画面、残り秒数の円形カウントダウン）を、
// 文書の作成と同時に入れる。Playwright の `context.addInitScript` で、設定を渡したあとに読み込む:
//
//   await ctx.addInitScript((cfg) => { window.__REC_CFG = cfg }, { bandH: 88, bg: '#1f2937', ... })
//   await ctx.addInitScript({ path: '<このファイルの絶対パス>' })
//
// なぜ初期化スクリプトで入れるのか: リンクのクリックなどでページが遷移すると document が作り直され、
// 後から evaluate で入れた帯は、遷移後の最初の 1 フレームに間に合わない。そのフレームだけ、帯のない
// 縮んでいない画面が映り、画面がガクッと動いて見える。初期化スクリプトなら、最初の描画の前に
// 帯が作られているので、遷移をまたいでも帯の位置と画面の縮み方が変わらない。字幕の文字と進行中の
// 状態は sessionStorage に残し、遷移後の文書が同じ状態から始める。
//
// ページ側の操作は window.__rec で行う（Playwright から p.evaluate で呼ぶ）:
//   __rec.setCaption(text)   字幕の文字を、薄く消してから新しい文字に差し替える。帯そのものは動かない。
//                            文節の切れ目で折り返す（word-break:auto-phrase）。英数字と日本語の間の空白（「1 つ」など）では折り返さない
//   __rec.getCaptionLines()  いま表示している字幕の、折り返したあとの各行の文字を返す（折り返しの点検用）
//   __rec.showCard(html)     タイトルカードや終わりの画面を、最初から不透明で全面に出す
//   __rec.hideCard()         カードを薄く消す
//   __rec.startCountdown(sec) 次の場面に切り替わるまでの残り秒数を、円の中の数字と、減っていく弧で出す
//   __rec.stopCountdown()    カウントダウンを消す
//   __rec.setBusy(on)        長さが分からない待ちの間に、数字のない回る弧を出す（カウントダウンの最中は何もしない）
;(() => {
  if (window.top !== window) return
  if (window.__rec) return

  const DEFAULTS = {
    bandH: 88, // 字幕の帯の高さ。30px の文字が 2 行まで入る
    bg: '#1f2937', // 帯の背景
    dark: '#111827', // カードの背景
    accent: '#ea580c', // 円形のカウントダウンの弧
    font: "system-ui, -apple-system, 'Hiragino Sans', 'Helvetica Neue', Arial, sans-serif",
    pageBg: '#ffffff', // アプリの背景色が分かるまでの仮の色
    // place: 'band' は字幕の帯の右端の中に置く（アプリの操作部品と絶対に重ならない）。'top-right' は画面の右上（top / right を使う）
    ring: { size: 56, place: 'band', top: 12, right: 16, delayMs: 800, opacity: 1, digits: false }
  }
  const cfg = { ...DEFAULTS, ...(window.__REC_CFG || {}) }
  cfg.ring = { ...DEFAULTS.ring, ...(cfg.ring || {}) }

  const FADE_MS = 200 // 字幕の文字の差し替え
  const CARD_FADE_MS = 300 // カードを消すとき（出すときは薄くしない）
  const SPIN_SEC = 0.9
  const RING_VIEW = 56 // 円の SVG の座標系の大きさ
  const RING_R = 24
  const RING_STROKE = 6
  const RING_CIRC = 2 * Math.PI * RING_R
  const RING_DIGIT_RATIO = 0.42 // 数字の大きさ（円の直径に対する比）
  const CAPTION_SIDE_PAD = 96 // 帯の左右の余白。ring が帯の中にあっても、字幕の文字と重ならない幅（右の 56px＋余白）
  // 英数字と日本語の間の空白では折り返さない。「1 つ」「form-sales は」が行をまたいで分かれるため
  const NBSP = '\u00A0'
  const NO_BREAK_SPACE_RE = /([A-Za-z0-9%])[ ]+(?=[\u3040-\u30FF\u3400-\u9FFF])/g
  const KEY_TEXT = '__rec_caption'
  const KEY_BG = '__rec_html_bg'
  const KEY_BUSY = '__rec_busy'
  const KEY_COUNT = '__rec_countdown'
  const Z = 2147483647

  const store = {
    get: (k) => { try { return sessionStorage.getItem(k) } catch (e) { return null } },
    set: (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v) } catch (e) {} }
  }

  // 初期化スクリプトは <html> が作られる前に走ることがある。<html> が作られた直後（最初の描画の前）に組み立てる
  const build = (root) => {
    const scale = (window.innerHeight - cfg.bandH) / window.innerHeight
    const htmlBg = store.get(KEY_BG) || cfg.pageBg

    const style = document.createElement('style')
    style.id = 'rec-band-style'
    // body を縦だけ縮めて、帯の分の高さを空ける。固定位置の子孫も一緒に縮む。幅は変えない
    style.textContent =
      `html{background:${htmlBg}}` +
      `body{transform-origin:top center;transform:scaleY(${scale})}` +
      `@keyframes rec-spin{to{transform:rotate(360deg)}}`
    root.appendChild(style)

    const caption = document.createElement('div')
    caption.id = 'rec-caption'
    caption.style.cssText =
      `position:fixed;bottom:0;left:0;right:0;height:${cfg.bandH}px;box-sizing:border-box;z-index:${Z};` +
      `background:${cfg.bg};color:#fff;font:700 30px/1.3 ${cfg.font};text-align:center;pointer-events:none;` +
      `display:flex;align-items:center;justify-content:center;padding:0 ${CAPTION_SIDE_PAD}px;`
    const span = document.createElement('span')
    // auto-phrase は、要素の言語が日本語のときだけ文節の辞書を使う（ブラウザの言語が英語だと、語の途中で折り返す）。
    // そのため、ページの言語に関わらず lang を指定する
    span.lang = 'ja'
    // auto-phrase: 日本語を文節の切れ目で折り返す。balance: 2 行のとき行の長さをそろえる。
    // line-break:strict: 行頭に句読点・小さい仮名・伸ばす棒を置かない
    span.style.cssText =
      `transition:opacity ${FADE_MS / 1000}s;word-break:auto-phrase;text-wrap:balance;line-break:strict;overflow-wrap:normal;`
    const shown = (text) => text.replace(NO_BREAK_SPACE_RE, `$1${NBSP}`)
    span.textContent = shown(store.get(KEY_TEXT) || '')
    caption.appendChild(span)
    root.appendChild(caption)

    // アプリの背景色が分かったら、html の背景も同じ色にする。短いページで下に別の色が見えないようにするため
    const syncHtmlBg = () => {
      if (!document.body) return
      const c = getComputedStyle(document.body).backgroundColor
      if (!c || c === 'rgba(0, 0, 0, 0)' || c === 'transparent') return
      root.style.background = c
      store.set(KEY_BG, c)
    }
    document.addEventListener('DOMContentLoaded', syncHtmlBg)
    window.addEventListener('load', syncHtmlBg)

    const ring = document.createElement('div')
    ring.id = 'rec-ring'
    const r = cfg.ring
    const pos = r.place === 'top-right'
      ? `top:${r.top}px;right:${r.right}px;`
      : `bottom:${Math.round((cfg.bandH - r.size) / 2)}px;right:${r.right}px;`
    ring.style.cssText =
      `position:fixed;${pos}width:${r.size}px;height:${r.size}px;z-index:${Z};` +
      `pointer-events:none;display:none;opacity:${r.opacity};font:800 ${Math.round(r.size * RING_DIGIT_RATIO)}px/${r.size}px ${cfg.font};` +
      'color:#fff;text-align:center;font-variant-numeric:tabular-nums;'
    // 背景の円で、明るい画面の上でも数字と弧が読めるようにする。弧は 12 時の位置から時計回りに減る
    const mid = RING_VIEW / 2
    ring.innerHTML =
      `<svg viewBox="0 0 ${RING_VIEW} ${RING_VIEW}" width="${r.size}" height="${r.size}" style="position:absolute;inset:0">` +
      `<circle cx="${mid}" cy="${mid}" r="${mid}" fill="${cfg.bg}" fill-opacity=".92"/>` +
      '<g id="rec-ring-spin" style="transform-origin:50% 50%">' +
      `<circle cx="${mid}" cy="${mid}" r="${RING_R}" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="${RING_STROKE}"/>` +
      `<circle id="rec-ring-arc" cx="${mid}" cy="${mid}" r="${RING_R}" fill="none" stroke="${cfg.accent}" stroke-width="${RING_STROKE}" ` +
      `stroke-linecap="round" stroke-dasharray="${RING_CIRC} ${RING_CIRC}" transform="rotate(-90 ${mid} ${mid})"/>` +
      '</g></svg><span id="rec-ring-num" style="position:relative"></span>'
    root.appendChild(ring)
    const spin = ring.querySelector('#rec-ring-spin')
    const arc = ring.querySelector('#rec-ring-arc')
    const num = ring.querySelector('#rec-ring-num')

    // 残り秒数（カウントダウン）。終了時刻を sessionStorage に残し、遷移した新しい文書でも続きから出す
    let count = null // { end, total }
    let raf = 0
    let busy = false
    const SPIN_ARC_RATIO = 0.3
    const tick = () => {
      if (!count) return
      const left = count.end - Date.now()
      if (left <= 0) { stopCountdown(); return }
      arc.style.strokeDashoffset = String(RING_CIRC * (1 - left / count.total))
      if (r.digits) num.textContent = String(Math.ceil(left / 1000)) // 既定は弧だけ。数字は ring.digits: true のときだけ
      raf = requestAnimationFrame(tick)
    }
    const showSpinner = () => {
      num.textContent = ''
      arc.style.strokeDashoffset = String(RING_CIRC * (1 - SPIN_ARC_RATIO))
      spin.style.animation = `rec-spin ${SPIN_SEC}s linear infinite`
      ring.style.display = 'block'
    }
    const beginCountdown = (end, total) => {
      cancelAnimationFrame(raf)
      clearTimeout(busyTimer)
      count = { end, total }
      spin.style.animation = 'none'
      ring.style.display = 'block'
      tick()
    }
    const startCountdown = (sec) => {
      const total = sec * 1000
      if (!(total > 0)) return
      const end = Date.now() + total
      store.set(KEY_COUNT, `${end}|${total}`)
      beginCountdown(end, total)
    }
    const stopCountdown = () => {
      cancelAnimationFrame(raf)
      count = null
      store.set(KEY_COUNT, null)
      if (busy) showSpinner(); else ring.style.display = 'none'
    }

    let busyTimer = null
    const setBusy = (on) => {
      clearTimeout(busyTimer)
      busy = on
      store.set(KEY_BUSY, on ? '1' : null)
      if (count) return // カウントダウンの最中は、残り秒数を優先する
      if (!on) { ring.style.display = 'none'; return }
      // 短い待ちでは表示しない。表示と非表示を繰り返すと、それ自体が画面のちらつきになるため
      busyTimer = setTimeout(showSpinner, r.delayMs)
    }
    // 遷移の前の状態を引き継ぐ。待ち時間はすでに過ぎているので、すぐ出す
    const saved = (store.get(KEY_COUNT) || '').split('|').map(Number)
    if (saved.length === 2 && saved[0] > Date.now()) beginCountdown(saved[0], saved[1])
    else if (store.get(KEY_BUSY) === '1') { busy = true; showSpinner() }

    let current = store.get(KEY_TEXT) || ''
    const setCaption = (text) => {
      if (current === text) return
      current = text
      store.set(KEY_TEXT, text)
      span.style.opacity = '0'
      setTimeout(() => { span.textContent = shown(text); span.style.opacity = '1' }, FADE_MS)
    }

    // 折り返したあとの各行の文字。1 文字ずつの位置を調べ、縦の位置が変わったところで行を分ける
    const getCaptionLines = () => {
      const node = span.firstChild
      if (!node) return []
      const range = document.createRange()
      const lines = []
      let top = null
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const rect = range.getBoundingClientRect()
        if (rect.width === 0) continue
        if (top === null || Math.abs(rect.top - top) > rect.height / 2) { lines.push(''); top = rect.top }
        lines[lines.length - 1] += node.data[i]
      }
      return lines.map((l) => l.replaceAll(NBSP, ' '))
    }

    let card = null
    const showCard = (html) => {
      card?.remove()
      card = document.createElement('div')
      card.id = 'rec-card'
      // 最初から不透明にする。フェードインにすると、最初のフレームで後ろの画面が透けて見える
      card.style.cssText =
        `position:fixed;inset:0;z-index:${Z};background:${cfg.dark};color:#fff;display:flex;flex-direction:column;` +
        `align-items:center;justify-content:center;font-family:${cfg.font};opacity:1;`
      card.innerHTML = html
      root.appendChild(card)
    }
    const hideCard = () => {
      const c = card
      if (!c) return
      card = null
      c.style.transition = `opacity ${CARD_FADE_MS / 1000}s`
      c.style.opacity = '0'
      setTimeout(() => c.remove(), CARD_FADE_MS)
    }

    window.__rec = { setCaption, getCaptionLines, showCard, hideCard, setBusy, startCountdown, stopCountdown }
  }

  if (document.documentElement) {
    build(document.documentElement)
  } else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return
      observer.disconnect()
      build(document.documentElement)
    })
    observer.observe(document, { childList: true })
  }
})()
