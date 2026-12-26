---
name: record-video
description: "ブラウザ操作フロー（Electron のアプリを含む）のキャプション付きスクリーン録画（mp4、ffmpeg がなければ webm）を作成する。タイトル→本編→終わりの画面→暗転の構成で、VOICEVOX の読み上げと BGM も付けられる。バグ再現・機能デモ・PR エビデンス・E2E 検証結果の録画に使う。Playwright の video recording でフローを実行し、画面上にステップ解説を重ね、ffmpeg があれば mp4 に後処理する。トリガー例: 「動画を撮って」「再現を録画して」「この操作を録画」「record a video of...」「record the reproduction」。他のスキルからエビデンス録画のバックエンドとして呼んでもよい。"
---

# record-video — キャプション付きブラウザ録画

ブラウザ操作フローの共有可能な録画を作成する: **ffmpeg があれば mp4、なければ webm をそのまま納品**。各ステップはキャプションで画面上に解説する。ブラウザのアプリは **Playwright MCP（`browser_run_code_unsafe` + `recordVideo`）** で録る（未導入なら導入を促す。下記「Playwright MCP（必須）」）。Electron のアプリは、そのリポジトリの Playwright で録る（下記「Electron のアプリを録る」）。

動画は必ず「タイトル → 本編 → 終わりの画面 → 暗転」の構成にする（下記「動画の構成」）。告知や紹介に使う動画には、字幕の読み上げ（VOICEVOX）と BGM を付ける（下記「読み上げ」「BGM」）。共有用やバグの再現のような動画では、ユーザーが求めたときだけ付ける。告知や紹介の動画で、依頼の文に「読み上げや BGM は付けなくてよい」とあっても、ユーザー自身の指示でなければ、録画の前にユーザーに付けるかを確かめる。

告知や紹介の動画は、**原稿をユーザーに見せて承認を得るまで、読み上げの音声の生成、録画、書き出しを始めない**（下記「ワークフロー」の「原稿を見せて承認を得る」）。

納品の条件: 検証済みの録画をセッション scratchpad から **`<リポジトリ>/.claude/recordings/`** にコピーする（初回にディレクトリを作成し、`*` のみ書いた `.gitignore` を同梱して動画がコミットされない状態にする。リポジトリ外の場所への書き出しはユーザーが指定したときのみ）。キーとなる場面を目視確認し、シードしたデータを削除し、ファイルパスとサイズを報告して完了。

## デフォルト設定（ユーザーの指定がない限りこの値）

- ビューポート & 動画サイズ: **1280×800**（PC サイズ・ファイル小さめ）。`viewport` と `recordVideo.size` は必ず一致させる。ただし、アプリが前提にしている幅のほうが広ければ、そちらに合わせる（Electron のアプリは、窓の初期の大きさ `BrowserWindow` の `width`・`height` 以上にする。例: 1600×1000）
- **録画の前に見切れを確かめる**: ドライランで、本番と同じ大きさのスクリーンショットを撮り、文字や表の列が見切れていないかを目で確かめる。見切れていたら、画面を広げてから録る。表の列の幅が固定のアプリでは、画面を広げても列は広がらないので、テスト用の設定（列の幅を保存する設定があればそれ）で列を広げる。広げたことで右端の列が押し出されていないかも確かめる。理由: 撮り終えてから見切れに気づくと、録り直しになるため
- mp4（ffmpeg あり）: **20fps**、`libx264 -crf 26 -pix_fmt yuv420p -movflags +faststart`。
- キャプション: **必ず日本語で書く**（共有向け。クリック対象のボタン名だけ原文の英語ラベルを「」で引用してよい）。**画面最下部に専用の帯（バンド）を確保し、アプリ全体をその上に縮めて表示する**（スケルトンの `ensureCaption`）— 固定オーバーレイ方式と違い下部の要素（固定フッタやモーダルのボタン等）を一切隠さない。字幕は上ではなく下に置く。バーは `pointer-events:none`（バンド注入が遷移途中で失敗してもクリックを奪わない保険）。文字は太字 30px、帯の高さは 88px にし、長い字幕は 2 行に折り返す（24px と 56px では小さかった）。字幕は、その場面で何をしているかを文で説明する（下の「字幕と読み上げの書き方」）。
- **字幕は文節の切れ目で折り返す**: 字幕の要素に `lang="ja"`、`word-break: auto-phrase`、`text-wrap: balance`、`line-break: strict` を付けてある（`overlay-init.js`）。`auto-phrase` は Chromium 119 以降で使え、日本語の文節の辞書で折り返し位置を決める。ただし要素の言語が日本語でないと辞書が使われず、語の途中で折り返す（ブラウザの言語が英語だと「自動送/信」のように割れた）ので、`lang="ja"` を必ず付ける。`balance` は 2 行のとき行の長さをそろえ、`strict` は行頭に句読点・小さい仮名・伸ばす棒を置かない。数字や英数字と日本語の間の空白（「1 つ」「Foo は」）は、折り返せない空白に置き換えて、「1」と「つ」が行をまたがないようにしている。BudouX は、これで足りないときの候補として検討したが、ブラウザ組み込みの `auto-phrase` で文節の切れ目と助数詞の分断を確かめられたので入れていない（「…確認までを、1」「つの画面で…」で折り返していたため）
- 字幕は 2 行に収める。3 行になる長さは文を短くする。折り返したあとの各行は `__rec.getCaptionLines()` で取れるので、場面ごとに集めて検査に渡す（「検証・納品・後片付け」の節）
- **配色・フォントはスケルトンの `BRAND` 定数に集約する**: 既定はどのアプリにもなじむ中立の配色で、キャプションバー背景 = 濃いグレー `#1f2937`、タイトルカード = `#111827`、フォント = システムフォント。録画するアプリにブランドの色やフォントがあれば、`BRAND` だけを書き換えて合わせる（アプリが読み込んでいるフォントなら、注入したキャプションにもそのまま使える。`document.fonts.check("700 24px <フォント名>")` で確かめられる）。クリックのリップル／強調枠は、背景に埋もれないよう注意喚起色のオレンジ `#ea580c` を保つ。
- **字幕の帯は、文書が作られるときに入れる**: 帯は `scripts/overlay-init.js` を `ctx.addInitScript` で読み込み、最初の描画の前に作る（スケルトンの冒頭）。以降は `__rec.setCaption` で文字だけを差し替える（0.2 秒で薄く消してから差し替える）。理由: 以前は遷移のあとに evaluate で帯を入れていたため、リンクのクリックなどで document が作り直されるたびに、帯のない縮んでいない画面が 1 フレームだけ映り、画面がガクッと動いて見えた。途中で初めて帯を作る場合も、アプリの画面が上に縮んで同じように動いて見える
- クリックリップル: 録画中のクリックはすべて ON（スケルトンの `rippleClick`）— ないと視聴者はどこをクリックしたか分からない。
- **アプリの表示言語: 現在の設定のまま操作する（勝手に切り替えない）。** ユーザーが言語を指定したときのみ切り替える。セレクタは **アクセシブルな role / text を最優先**し、`getByRole('textbox')` のような **role 単独は言語非依存**、`getByRole({name})` / `getByText` は **言語依存**（現在の言語に合わせるか EN/JA 両方を候補に）。アプリ別のセレクタ方針・ラベル対応表・環境差は、そのアプリのナビゲーション地図のスキルがあればそれに従う。※キャプションは別（共有先=日本語なので日本語で書く。アプリ UI の言語とは独立）。

## Playwright MCP（必須）

本スキルは **Playwright MCP（`browser_run_code_unsafe` + `recordVideo`）専用**。シングルパス制御・25fps・ステップ間遅延ゼロで最良の品質が出る。他バックエンド（agent-browser CLI / Claude in Chrome `gif_creator` 等）は**サポートしない** — 品質が劣り未検証で、分岐を増やすだけなので意図的に外した。

- **未導入なら導入を促して待つ**（MCP 設定を勝手に変えない）: `claude mcp add playwright -- npx @playwright/mcp@latest`（セッション再起動が必要）。導入されるまで録画はしない — フォールバックはない。
- **対象外**: auth vault が必要なフロー（旧 agent-browser 専用。Playwright では不可）。Electron デスクトップアプリは MCP ではなく、下記「Electron のアプリを録る」の方法で録る。
- webm/mp4 の別（ffmpeg の有無）はブラウザバックエンドとは無関係 — 下記「前提条件」参照（recordVideo は webm 出力、システム ffmpeg は後処理のみ）。

## 前提条件

録画前に両方確認する（`which ffmpeg`）:

- **Playwright 同梱の ffmpeg ヘルパー** — `recordVideo` 自体に必須。ないと `ctx.newPage()` が `Executable doesn't exist at .../ffmpeg-<N>/ffmpeg-mac` を投げる。対処: `npx playwright install ffmpeg`（約1MB、システムインストール不要）。エラーが要求するバージョンと違うディレクトリに入った場合はバイナリをコピーする（`mkdir -p .../ffmpeg-<N> && cp .../ffmpeg-<M>/ffmpeg-mac .../ffmpeg-<N>/`）。
- **システムの ffmpeg**（PATH 上）— 任意。後処理（CFR 変換・トリム・mp4 エンコード・フレーム抽出）にのみ使う。Playwright 同梱バイナリでは代用不可（最小ビルドで libx264 なし）。

**ブラウザ起動のデッドロック（重要）:** `browser_navigate` が `Target page, context or browser has been closed`（MCP がページハンドルを喪失）や `Browser is already in use ... use --isolated`（前インスタンスがプロファイルの `SingletonLock` を保持）で失敗することがある。両者が連鎖すると「MCP に生きたページが無い＋新規起動もできない」ハードデッドロックになる。

- **ロック保持 PID の特定は grep しない** — `readlink <user-data-dir>/SingletonLock` が `<host>-<PID>` を返す（例 `host.local-12345`）。ロック所有ブラウザ PID が一意に分かり、その PID が生存中か（stale か live か）も判定できる。`ps aux | grep mcp-chrome` は 1 ブラウザ＋多数の `--type=*` ヘルパーで曖昧。
- **kill はオートモードで拒否される前提** — 権限分類器は mcp-chrome を「共有ブラウザ」と見なし、エージェントが今セッションで作っていない PID の kill を `[Interfere With Workloads]` で拒否する（stale/live を区別できないため共有側に倒す）。サブエージェントでもメインコンテキストでも拒否された（実測）。**リトライせず、ユーザーに委ねる。**
- **非破壊の回復（優先順）:** (1) MCP サーバを再起動してもらう、または `--isolated`／使い捨て user-data-dir で起動し直してもらう（再発防止の本命。cookie は再注入）。(2) ユーザーに PID を提示し、セッション内で `! kill <PID>` を実行してもらう（`!` プレフィックスはユーザー環境で走る）か、スコープ付き Bash 許可を足してもらう。(3) `SingletonLock` を**手動削除しない**（所有プロセスが生存中ならプロファイル破損）。
- **検知したら即中断** — `Target ... closed` に続く `Browser is already in use` はハードデッドロック。同一エラーでループせず、診断（`readlink` 結果＋該当 PID）を添えてテイクをクリーンに中断し、上記回復をユーザーに求める。

**システム ffmpeg なし → 自動的に webm モード**（何もインストールしない・確認もしない — 録画品質は同一で、ffmpeg が影響するのはパッケージングだけ）: `.webm` をそのまま納品する。Chrome/VLC で再生でき、Notion/Slack へのアップロードも問題ない — QuickTime だけ不可。納品時にその旨と、`brew install ffmpeg` で次回から mp4 とトリムが可能になることを一度だけ伝える。webm モードの制約: テイクは必ずシングルパス（静止区間を後からトリムできない）、検証は ffmpeg のフレーム抽出の代わりに録画中の `p.screenshot()` で行う。

## 動画の構成（必ずこの順）

1. タイトルカード（約 2 秒。長くても 3 秒まで）: 終わりの画面と同じ形（アプリのアイコン、名前と版、一言の説明）にそろえる。文字だけのタイトルにはしない。字幕の帯はこの前から確保しておく。カードは `__rec.showCard` で、最初のフレームから不透明（不透明度 100%）で全面に出す。フェードインにしない。理由: 不透明度を 0 から上げると、動画の最初のフレームでカードの後ろのアプリの画面が透けて見える
2. 本編: 各場面に字幕を出し、操作する。読み上げを付けるときは、場面の長さを読み上げの長さに合わせる。最初の場面は操作を待たせない。画面を映したまま長く説明せず、字幕と読み上げは 1 文（読み上げ 4 秒ほど）にして、すぐに最初の操作へ進む。説明が長くなるときは、あとの操作の場面に分ける（最初の 10 秒に何も操作が起きない動画は、見る人が退屈するため）
   - 操作を見せる場面には見出しを置かず、操作画面だけを中央に大きく見せる。何をしている場面かは、字幕と読み上げで伝える。操作している部分の文字と、押したあとの変化が、スマートフォンで見ても楽に読み取れる大きさまで寄る。何の画面かがわかるように、場面の最初に画面全体を一度見せてから寄る。スマートフォンの画面も、端末の全体を見せるのは場面の最初だけにする。寄っても粗くならないように、撮影の倍率（`deviceScaleFactor`）を、いちばん寄ったときに画像を引き伸ばさずに済む値にする。理由: 画面の名前の見出し（「設定画面」など）は見る人には意味がなく、見てほしい操作画面が小さくなるため。横長の動画に縦長の端末を全部入れると画面が小さくなり、何が起きているかがわからない
3. 終わりの画面（3 秒）: アプリのアイコン、名前、URL を中央に出す（タイトルカードと同じく `__rec.showCard` で、フェードインなしの不透明で出す）。クレジットは、規約で動画内に書くことが求められるもの（BGM の規約で求められる表記など）だけを下に出す。`VOICEVOX:<キャラクター名>` のように、動画内か概要欄のどちらかに書けばよいものは、終わりの画面には出さず、投稿文や概要欄に書く。スケルトンに足す関数の例:

```js
const cardHtml = ({ icon, title, sub, credit = "" }) =>
  `<img src="${icon}" style="width:120px;height:120px;border-radius:24px"><div style="margin-top:24px;font:800 52px ${BRAND.font}">${title}</div><div style="margin-top:12px;font:600 24px ${BRAND.font};color:#cbd5e1">${sub}</div><div style="position:absolute;bottom:24px;font:500 16px ${BRAND.font};color:#94a3b8">${credit}</div>`;
const showCard = (o) => safeEval((h) => window.__rec.showCard(h), cardHtml(o)); // タイトルカードも終わりの画面も同じ関数
```

   アイコンは、アプリのリポジトリの画像（例: `resources/icon.png`）を base64 の data URL にして渡す
4. 暗転（1 秒）: 後処理で、映像を黒へ、音を無音へ一緒に落とす（「後処理」の節）

## 字幕と読み上げの書き方

- 字幕は、その場面で何をしているかを文で説明する。「ヒアリング内容の登録」のような短いラベルだけで済ませない。字幕がないと何をしているかがわかりにくい。「利用者が〇〇を押すと、△△が表示されます」のように、操作と結果を述べる文にする。帯は 2 行までなので、1 つの字幕は 80 文字ほどに収め、長くなるときは場面を分ける
- 最初の場面で結論を言う。「今回の変更で何ができるようになったか」を 1 文で示し、そのあとの場面で操作と結果を説明する
- 各場面は「〜すると、〜になります」「〜には、〜が付きます」のように、操作と結果をつなげて書く
- 字幕、読み上げ、見出しは、1 文だけを取り出して読んでも何の話かがわかるように、主語（利用者か、相手か、アプリか）と目的語（何を、何に）を省かずに書く（NG:「曲ごとに選べます」「操作するとすぐに表示されます」、OK:「曲ごとに公開の範囲を選べます」「利用者が Google カレンダーを読み込むと、予定が一覧に表示されます」）。「フォルダを登録します」のように「〜します」だけで終えると、利用者がする操作なのか、アプリが自動でしてくれることなのかがわからない。理由: 主語や目的語を省いた文は、動画を途中から見た人や文だけを読んだ人には何の話かがわからず、雑に書いた文に見えるため
- 録画の前に、字幕、読み上げ、見出しを 1 文ずつ取り出して並べ、前後の文や画面がなくても「誰が」「何を」「何に」がわかるかを点検する
- 読み上げを付けるときは、タイトルカードの上で導入（「<アプリ名> <版> のアップデートをご紹介します」など）を読み、終わりの画面で締め（「アプリを起動すると、自動で更新されます」など、入手や更新の方法）を読む。タイトルカードの導入は 2 秒ほどで読める 1 文にし、カードは 2 秒ほどで終える（読み上げが長くなるときは導入の文を削る。カードを延ばさない）。終わりの画面は、読み上げの長さに合わせて表示を延ばす
- 字幕と読み上げは同じ文にする。記号（「:」など）は使わず、声に出して自然な文にする（読みを直すために、読み上げの文だけカナにするのは構わない。「読み上げ」の節）
- 新しい機能の範囲を限定する文は、その機能の話だとわかるように書く。「このアプリは調べるだけで、ファイルを書き換えません」は、アプリ全体がそうだと読める。「この確認では曲を読み込むだけで、ファイルは書き換えません」のように範囲を書く
- 字幕の文は、録画の前に yomiyasu スキルで推敲する
- 機能の条件は、「末尾が欠けている」「エラーが少しある」のようにぼかさず、専門用語を使って、アプリが実際に何を判定し何を表示するかを書く（「WAV・AIFF で、ヘッダーのデータサイズよりファイルが短い曲」「デコードエラーが 1〜9 件の曲」）。書く前にコードで判定の条件を確かめる。更新の方法のような説明も、コードで実際の動作を確かめてから書く（例: 起動時に新しい版をダウンロードし、「再起動して更新」を押すと更新される。「起動すると自動で更新されます」は不正確だった）
- 字幕が述べる条件と、画面に映すデータを合わせる。「デコードエラーが 10 件以上」と言う場面で、別の理由で赤くなった曲（エラーは 1 件）を映さない。見本のデータは、字幕の条件どおりの結果になることをドライランで確かめる
- 「マウスを重ねると〜が表示されます」と言う場面では、表示されたものが動画で見えるようにする（下の「カーソルとホバーの表示」）
- 締めの読み上げ（更新の方法など）も、アプリの画面の上で字幕と一緒に流す。終わりの画面の上で読むと、説明の間に画面が映らないため。終わりの画面は読み上げなしで 3 秒出す
- タイトルカードと終わりの画面の、名前の下の一文は、アプリの一言の説明（キャッチコピー）にする。例: 「DJのためのプロフェッショナルな音源ライブラリ管理ツール」
- 見本データの名前（曲名、アーティスト名、プロジェクト名、ファイル名など）は、見出し、字幕、読み上げ、サムネイルの文字に使わない。アプリの画面の中に映るのはかまわない。理由: 見る人は見本の名前を製品や機能の名前だと思い、何の話かがわからず混乱するため。見出しを置いてよいのは、冒頭、新機能の紹介、話題の切り替わりのように、操作を見せていない場面に限る。見出しには、その場面で伝える内容を書く（NG:「Summer Mix の書き出し」、OK:「アプリで曲をまとめて書き出せるようになりました」）
- 利用者がすることは、何をするのかがその 1 文だけでわかる言葉で書く。「許可する」「認証する」のような仕組みの側の言葉も、「操作する」「手続きする」のような中身のわからない言葉も使わない（NG:「利用者が許可すると、予定が一覧に表示されます」「利用者が Google の画面で操作すると、予定が一覧に表示されます」、OK:「利用者が Google カレンダーを読み込むと、予定が一覧に表示されます」）。理由: 見る人には、何をすればよいのかがわからないため
- 字幕と読み上げの文は、録画の前に原稿としてユーザーに見せ、承認を得る（「ワークフロー」の「原稿を見せて承認を得る」）

## 残り秒数の円形カウントダウン

画面が変化しないまま止まっている時間は、見る人にはストレスになる。場面ごとに、次の場面に切り替わるまでの残り時間を、時計回りに減っていく弧で出す。円の中の数字は出さない（22px の円では数字が小さすぎて読めないため）。数字を出したいときだけ `ring: { digits: true }` にする。

- 出し方: 場面の関数（`scene`）が、字幕を出すと同時に `__rec.startCountdown(その場面の秒数)` を呼ぶ。場面の長さは録画のスクリプトから渡す（読み上げを付けるなら「読み上げの長さ＋0.7 秒」以上）。場面の終わりに `__rec.stopCountdown()` を呼ぶ。弧は 12 時の位置から時計回りに連続して減る（`digits: true` のときは、円の中に切り上げの秒数も出る）。クリックなどの操作を含む場面も、場面の長さ全体を数える。ページが遷移しても、終了時刻を `sessionStorage` に残してあるので、新しいページで続きから出る
- 長さが分からない待ち（送信やアップロードの完了待ち）は `busy(fn)` で包む。数字のない回る弧が、0.8 秒を超えると出る。カウントダウンの最中は、カウントダウンを優先する
- 大きさ: 直径 56px。1280×800 の動画で弧の減り方が見えることを、見本の動画のフレームで確かめた（22px では小さすぎた）。背景に帯の色の円を敷き、弧は `BRAND.accent`、背景の円は白の薄い線にして、明るい画面の上でも暗い画面の上でも読める
- 位置: 既定は字幕の帯の右端の中（`ring.place: 'band'`）。アプリの右上や下の固定部品（ユーザー名、ログアウト、保存ボタンなど）とは絶対に重ならない。字幕の左右の余白を 96px にして、文字とも重ならない。帯の外に出したいときだけ `ring: { place: 'top-right', top, right }` にし、ドライランのスクリーンショットで重なりを確かめる（検査にも `--ring-place top-right` を渡す）
- 場面の間の固定待ち、読み上げの待ち、処理の完了待ちは、すべて `scene`（カウントダウン）か `busy`（回る弧）を通す。素の `p.waitForTimeout` で 1.5 秒以上止めない（検査が「進行中の表示がない静止区間」として指摘する）
- タイトルカードと終わりの画面では出さない（カードは全面を覆うため）

## カーソルとホバーの表示

録画には本物のマウスカーソルが映らない。ホバーで出る説明（ツールチップや状態の欄）も、小さいと動画では見えない。そのままだと「マウスを重ねると〜」と言っても何も起きていないように見える。

- カーソル: 矢印の SVG を `<html>` 直下に `position:fixed` で置き、クリックやホバーの前に、対象の中心へ 0.45 秒ほどで動かしてから `page.mouse.move` と操作をする。リップルもその位置に出す
- ホバーで出た表示: 表示された要素の `boundingBox` を取り、オレンジ（`BRAND.accent`）の枠で囲み、同じ文を 26px ほどの吹き出しにして、その上に重ねる。次の場面に移るときに消す
- どちらも、本番の前にドライランのスクリーンショットで見えることを確かめる

## 読み上げ（VOICEVOX）

字幕の文を VOICEVOX で読み上げる。VOICEVOX のアプリは開かず、同梱の音声合成エンジン（`/Applications/VOICEVOX.app/Contents/Resources/vv-engine/run`）を画面なしで起動して使う。`scripts/voicevox-narrate.mjs` がエンジンの起動、音声の作成、長さの計測、エンジンの停止までを行う。

1. 使う前に、キャラクターの公式の規約で、商用での利用の可否とクレジットの書き方を確かめる。既定の声は春日部つむぎ（[公式サイトのルール](https://tsumugi-official.studio.site/rule)で、商用可、クレジット「VOICEVOX:春日部つむぎ」を動画内か概要欄に書く、VOICEVOX 本体の利用規約も守る、と確かめた。2026-12-15 時点。規約は予告なく変わるので、使う前に最新の規約を確かめること）
2. 読み上げる文（導入と締めを含む）を JSON の配列にして、録画の前に音声を作る:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/record-video/scripts/voicevox-narrate.mjs" --lines lines.json --out <scratchpad>/narration [--speaker 春日部つむぎ] [--speed 1.1]
```

3. 出力の `manifest.json` の `kana` で、VOICEVOX の読み方とアクセントを 1 文ずつ確かめる。`kana` の `'` は、そこで音が下がる印である。アクセントは次のように扱う
   - `scripts/accent.mjs` の辞書にある語（`SoundCloud`、`DJ`、`CDJ`）は、下がる位置を自動で直してから合成する。VOICEVOX のユーザー辞書は、アプリで使っている人の設定が変わるので使わない
   - 辞書にない固有名詞とカタカナの複合語は、下がる位置を 1 語ずつ確かめる。「フークラウドノ'」のように、`'` が助詞のうしろにだけ付いている語は、語の中で下がらず平らに読まれて不自然に聞こえることがあるので、アクセント辞典や東京大学の [OJAD](https://www.gavo.t.u-tokyo.ac.jp/ojad/phrasing) の推定と比べて直す。平板で読むのが正しい語は直さない
   - 語を直すときは `--accents accents.json` を付ける。書き方は `[{ "word": "FooCloud", "readings": ["フークラウド"], "accent": "フークラ'ウド" }]` で、`readings` には `kana` から `'` と `_` を除いた形を書く。うしろに別の名詞が続く複合語は、複合語のまま 1 語として足す
   - スクリプトは、怪しい区切り（長い区切りで `'` が助詞のうしろにしかない）と、辞書の語を直せなかった区切りを「警告」として出す（`manifest.json` の `warnings` にも入る）。警告がなくても、短い語のアクセントは `kana` で確かめる
   - 直したあとは、`warnings` と `kana` をもう一度確かめる

   次の語は読み違えやすいので、読み上げの文だけカナで書く（字幕は元の表記のまま）
   - 英語の名前: 「FooApp」のような英語の名前は英語のまま読ませると、直後に不自然な間が入る。「フーアップ」のようにカナで書く
   - 版の番号: 「1.5.0」は「いってんご ぜろ」のように読まれる。「いってんごーてんぜろ」と書く
   - 読みの分かれる漢字: 「黄色」は「おうしょく」と読まれることがある。「きいろ」と書く
   - 形式の名前と数の範囲: 「WAV・AIFF」は「ウェーブやエーアイエフエフ」、「1〜9 件」は「いちからきゅうけん」、「10 件」は「じゅっけん」、画面の文言（「再起動して更新」）はひらがなで書く
   - 名前のすぐあとの読点: 「フーアップが、」のように読点を置くと間が入る。読み上げの文では外す
   読点で入る間は、`--pause`（`pauseLengthScale`、既定 0.5）で短くしてある。`ffmpeg -af silencedetect=n=-40dB:d=0.15` で、文の途中に 0.3 秒を超える無音がないかを確かめる（0.5 秒ほどの間は、なめらかでないと感じられるため）
4. 録画のスクリプトでは、出力の `manifest.json` の `durationSec` を読み、各場面の長さを「読み上げの長さ＋0.7 秒」以上にする。字幕を出した時刻（録画開始からの秒数。文字の差し替えの 0.2 秒を足す）を `cues` に記録して返す:

```js
const cues = [];
const captionLines = []; // 折り返しの点検用。caption-lines.json に書き出して検査に渡す
const scene = async (i, caption, action = async () => {}) => {
  const t0 = Date.now();
  const ms = NARRATION[i].durationSec * 1000 + 700; // この場面の長さ。円形のカウントダウンに渡す
  await ensureCaption(caption);
  await safeEval((sec) => window.__rec.startCountdown(sec), ms / 1000);
  cues.push((t0 - recStart) / 1000 + 0.2);
  await p.waitForTimeout(300); // 文字の差し替え（0.2 秒）が終わるのを待ってから、折り返しを読む
  captionLines.push({ caption, lines: await safeEval(() => window.__rec.getCaptionLines()) });
  await action();
  const rest = ms - (Date.now() - t0);
  if (rest > 0) await p.waitForTimeout(rest); // 読み上げを待つあいだ、残り秒数が数えられている
  await safeEval(() => window.__rec.stopCountdown());
};
```

5. 後処理で `scripts/mix-audio.mjs` が、各音声を cues の時刻に重ねる
6. クレジット `VOICEVOX:<キャラクター名>` は、投稿文や概要欄に入れる。終わりの画面には出さない（規約で動画内か概要欄のどちらかでよいとされているキャラクターの場合。動画内を求める規約なら、終わりの画面に出す）
7. 告知や紹介の動画では、読み上げと見せ方をずっと同じ調子にしない。台本を書いたら、場面ごとに注目してほしいことを 1 つ決める。読み上げは文ごとに話速、音高、抑揚、前後の間を変え、その語の前に短い間を置くなどして強調する。画面の拡大や強調の色も、その語を読む瞬間に合わせ、それ以外は控えめにする。理由: すべてが同じ調子だと、のっぺりして何を見てほしいのかが伝わらないため
   - 動きを付けるのは、その瞬間に見てほしいものだけにする。背景の画像や見本のジャケットのような飾りを、弾ませる、揺らす、波打たせるなどして動かさない。動きを付ける前に「これを見て、何をわかってほしいのか」を 1 文で書き、書けない動きは付けない。画面が単調に見えることは、動きを足す理由にしない。理由: 人の目は動くものに向くので、飾りが動くと、読んでほしい見出しや操作から注意がそれるため
   - 強調は、声を高くして文の後半だけゆっくり読む形にしない。不自然で心に響かないため。台本を書く前に、日本語の効果的な紹介動画（YouTube、Instagram のリールなど）を実際に複数見て、抑揚、間、つかみの作り方をまねる
   - 冒頭の 5 秒のうちに、画面で具体的な変化（実際の UI、タスクが積み上がって困る様子の再現など）を起こす。文字とナレーションだけの冒頭が 10 秒続くと、見る人が離れるため
   - 効果音は、同じ音を続けて鳴らさない。要素を次々に表示する場面では、最初か最後の 1 回だけにするか、音を付けない。理由: 短い間に何度も鳴ると、うるさく感じるため
   - 字幕の文字は、途中で一部の色を変えて強調しない。理由: 色の変わった文字に目が向き、画面の操作を見てもらえないため。強調は読み上げと画面の側で行う
   - 時刻や数字などの文字を演出として画面に置くときは、何の時刻や数字かが見てすぐわかる形にする。わからないなら置かない。理由: 説明のない「17:50」のような文字は、何を伝えたいのかが見る人に伝わらないため
   - 画面が変わる操作では、操作の前の画面、押す場所、変わったあとの画面をそれぞれ 1 秒以上止めて見せる。機能の説明を読み終えたら、次の文や場面へ進む前に 1 秒ほどの間を置く。理由: 遷移が速く間もないと、初めて見る人は何が起きたかを理解する前に置いていかれるため
   - 一度に見せる文字は、その場面で読んでほしいものだけにする。「たくさんある」ことを見せたいときは、読める文を並べず、文字の代わりに線を引いたカードなどで量を表す。理由: 文字が多いと見る人が全部を読もうとして、どれが重要なのかがわからなくなるため
   - 見る人の困りごとを語る文は、「〜になっています」と言い切らず、「〜になっていませんか？」「〜になっていますよね」のように見る人へ語りかける語尾にする。理由: 言い切ると、誰の視点の文なのかがわからないため
   - 同じことを、向きや言い方だけ変えて 2 回説明しない。「iPhone で変えると Web も変わります」と言ったら、逆向きの説明は足さない。理由: 同じ話の繰り返しに聞こえるため
   - 台本は 1 文ずつ、アプリを知らない人のつもりで読み直す。「も」「その場」「やること」のように、何を指すのかが文の中だけではわからない語は、画面にある名前や具体的な物に言い換える（NG:「予定もその場で足せます。」、OK:「「予定を追加」を押すと新しい予定を登録できます。」）。理由: 作った側には通じても、初めて聞く人は何の話かを考えているうちに次へ進んでしまうため
   - アプリを初めて見せる画面には、いろいろな種類と色の見本データを十分に入れる。理由: 中身が少ないと、アプリ自体が簡素で魅力がないように見えるため
   - 複数の端末を並べて見せるときは、端末の枠やブラウザのアドレスバーが見える範囲にとどめ、中身だけを切り出さない。理由: 切り出すと、どれが iPhone でどれが Web なのかがわからないため
   - 端末の枠に画面をはめるときは、画面の角の丸みを枠の内側に合わせ、いちばん拡大したフレームで四隅のはみ出しを確かめる。理由: 等倍では気づかないずれが、拡大すると目立つため
   - タップの印は、アプリのボタンやチェックボックスと違う色にする。強調の枠は太く鮮やかな色にし、書き出した動画でくすんでいないかを確かめる。理由: 同じ色や細い線では、どこを押したのかや、どこを見ればよいのかが見分けにくいため
   - 撮影した日の日付を、見出しや補足の文字に書かない。理由: 見る人の今日とは違い、何の日付なのかがわからないため
   - 追加や保存のような、どのアプリにもある操作を紹介の場面にしない。理由: 当たり前の説明は印象に残らないため
   - 困りごとを伝える場面は、図形や文字だけで済ませず、困っている人のイラストなど気持ちが伝わる絵を使う。理由: 図形だけでは画面が弱く、共感されにくいため
   - 冒頭は短くし、8 秒以内を目安に製品の名前と画面を見せる。困りごとの絵は 3〜4 秒までにする。理由: 何の動画かがわからない時間が長いと、見る人が離れるため
   - 最初の 1 文だけで、何の話かがわかるようにする（NG:「「あとでやろう」が増えていませんか？」、OK:「やることが多くて、つい後回しにしてしまうことはありませんか？」）。理由: 前置きのない言葉から始めると、いきなり何の話かと戸惑うため
   - 機能は遠回しに言わず、何ができるかを直接言う（NG:「「できた」と「できない」の二択ではありません。」、OK:「進行中も管理できます。」）。理由: 否定や言い回しから入ると、何が言いたいのかを考えさせるため
   - 強調の枠は、押すボタンや機能そのものに使い、1 つの場面で 1 回までにする。見本データの項目や予定を 1 つずつ囲まない。理由: 例にすぎないものを何度も囲むと、意味があると受け取られて混乱するため
   - 操作を見せていない場面で画面の端に置く見出しは、スマートフォンで見ても読める大きさにする。目線を向ける意味のない補足の表示は置かない。理由: 小さい見出しはインパクトがなく、余計な表示は見てほしい所から目線をそらすため
   - 話題が大きく変わるところに、暗い背景に見出しだけを見せる区切りの場面を 1 秒ほど入れる。80 秒ほどの動画で 2 枚までにし、機能ごとには入れない。見出しは本編より控えめな大きさと太さの 1 行にし、余白で見せる。理由: 区切りがないと話の切り替わりがわからないが、多いとテンポを損ね、文字が大きすぎると野暮ったく見えるため
   - 最後は、決めの一言と、次にすること（サイトの URL、アプリの探し方）を見せる画面を 5 秒以上置く。強く見せる要素は 1 つに絞り、書体、色、太さ、余白を本編とそろえる。理由: すっと終わると、見た人が次に何をすればよいかわからない。反対に、太字や塗りのボタンをいくつも並べると、けばけばしく見えるため

## BGM

- 規約を確かめた曲だけを `~/Music/record-video-bgm/` に置き、曲ごとに入手先の URL、規約、守る条件、クレジットの要否を `~/Music/record-video-bgm/tracks.md` に書く。曲はリポジトリに入れない
- 使う曲は `tracks.md` から選ぶ。ないときや動画に合わないときは、ユーザーに新しい曲を探すかを尋ねる
- 曲を探すときは、商用で使えて、作曲者ごとの条件も確かめられるサイトから選ぶ（例: [OpenTracks（旧 DOVA-SYNDROME）](https://opentracks.com/help/articles/license/)。商用可、クレジット不要。ただし作曲者ごとの条件が優先される。音源が主役の動画、Content ID への登録、配布は禁止）。OpenTracks の検索は JavaScript で動くので、Playwright のブラウザでトップの検索欄（`input[name="query"]`）に入れて Enter を押す（2026-12-05 に `#id_keywords` から変わった。変わっていたら `input` の一覧を取って探す）。12 月から無料アカウントの制度が始まったが、ログインしないままダウンロードできた（2026-12-05 時点）。ダウンロードも Playwright で行う。`https://opentracks.com/bgm/detail/<番号>/download` を開き、文字のない画像の送信ボタン（`button.trialL-DLbtnimg`）を押して、`download` のイベントでファイルを受け取る（ページにある「DOWNLOAD FILE」の文字は説明文で、押せる部品ではない）。同じファイルを続けてダウンロードすることはできない。うまくいかないときは、ユーザーに頼む前に、ボタンの要素と送られた通信を調べて原因を確かめる
- 後処理で `scripts/mix-audio.mjs` が、BGM を動画の長さに合わせ（足りなければ繰り返す）、最初の 1 秒で上げ、読み上げの間は下げ（`sidechaincompress`）、最後の暗転に合わせて下げる。音量の目安は `--bgm-db=-15`（-18 では小さかった）
- BGM は動画の最初から聞こえるようにする。曲の頭に無音や、だんだん大きくなる部分がないかを `ffmpeg -af silencedetect` や波形で確かめ、あれば曲の頭を切って使う。フェードインは 0.2 秒ほどにし、最初の読み上げは 0.7 秒ほど遅らせて、読み上げの前に BGM だけが聞こえる間を作る

## Electron のアプリを録る

Playwright MCP は Electron のアプリを起動できない。そのアプリのリポジトリに入っている Playwright で、E2E と同じ起動（`_electron.launch`）に `recordVideo` を付けて録る。

- 録画のスクリプトと Playwright の設定は scratchpad に置き、リポジトリには足さない。設定は `@playwright/test` を import せず、オブジェクトを export するだけにする（scratchpad からは依存パッケージを解決できないため）。テストのファイルからは、リポジトリの `node_modules/@playwright/test` を絶対パスで import する
- E2E の準備（一時フォルダのデータ、テスト用の外部サービスの置き場など）があれば、それを読み込んで使い、本物のデータには触れない
- 起動の例: `_electron.launch({ args: [<main の入口>], cwd: <リポジトリ>, env, recordVideo: { dir, size: { width: 1280, height: 800 } } })`。窓の大きさは `app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]?.setContentSize(s.width, s.height), size)` で録画の大きさに合わせる
- フォルダ選択などのダイアログは、`app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, dir)` で差し替える
- 実行は、リポジトリで `ELECTRON_RUN_AS_NODE=true ./node_modules/.bin/electron ./node_modules/@playwright/test/cli.js test --config <scratchpad>/xxx.config.ts`（そのリポジトリの E2E の実行方法に合わせる）。動画は `page.video().path()` で場所を取り、`app.close()` のあとに書き終わる
- 画面に映すデータは架空のものにする（実在の曲名や個人のデータを映さない）

## ワークフロー

### 0. 原稿を見せて承認を得る（告知や紹介の動画では必須）

読み上げの音声の生成、録画、書き出しのどれよりも先に、動画で使う文をすべて書いた原稿をユーザーに見せる。承認を得るまで、次の手順に進まない。理由: 文の指摘を書き出したあとに受けると、音声、場面の長さ、映像をすべて作り直すことになり、ユーザーも動画を何度も見直すことになるため。

1. 最初に、読み上げの文だけを、動画で流れる順に 1 文 1 行で続けて書く。上から声に出して読めば、そのまま動画のナレーションになる形にする
   - 文の間に、場面の名前、番号、「字幕」「読み上げ」のようなラベル、画面の説明、変更前の文を入れない。理由: 間に見出しやラベルがあると、文のつながりを追えず、すっと読めないため
   - 字幕は読み上げと同じ文なので、別に書かない。読みを直すためのカナの表記も書かない
   - 例:
     ```
     〇〇は、予定をまとめて管理できるアプリです。
     〇〇に、予定を色で分ける機能が追加されました。
     利用者は予定の編集画面で色を選んで保存します。
     予定の管理に〇〇をぜひご利用ください。
     ```
2. 読み上げの文がすべて終わったあとに、画面に置く文字（タイトル、見出し、終わりの画面）、サムネイルの文字、一緒に投稿する文をまとめて書く。直した原稿を見せるときは、どの文を変えたかもここに 1〜2 行で書く
3. 見せる前に、「字幕と読み上げの書き方」の節に沿って 1 文ずつ点検する。見本データの名前が入っていないかも点検する
4. 言い回しに迷う文には 2〜3 案を添え、おすすめを先頭に置く
5. 原稿の全文を、返答か質問の中に書いて見せる。ファイルのパスだけを示さない
6. 指摘を受けたら、直した原稿をもう一度見せる。承認を得てから次へ進む

- 書き出したあとに文を直すときも同じにする。1 文だけの直しでも、直した文を先に見せ、承認を得てから作り直す
- 承認を得た原稿から文を変える必要があるとき（場面の長さに収まらないなど）は、変えた文を見せて承認を得る
- ほかのエージェントから頼まれて動画を作るときは、原稿を依頼元に報告して止まり、ユーザーが承認したという返事を待つ。依頼の文にユーザーが承認した原稿が載っているときは、その原稿のまま進めてよい
- バグの再現、PR のエビデンス、検証の結果の録画では、原稿の承認は要らない

### 1. まずドライラン（録画なし）

壊れやすい操作（モーダル、ドロップダウン、日時入力）は通常の MCP ページでリハーサルして、動くセレクタを先に確認する。テイクの失敗は丸ごと録り直し、ドライランは数秒で済む。ドライランで作った状態は録画前に削除する。

- **まずブラウザ疎通を確認（上限付き）** — 何かする前に `about:blank` へ 1 回 navigate。`Target ... closed` なら 1 回だけ再試行、`Browser is already in use` なら即「起動デッドロック」回復パス（前提条件の節）へ。同一エラーでループしない。ここで詰まったら以降のドライランは無意味なので、診断を添えてユーザーに回復を求める。
- **アプリ疎通（バックエンド）も確認** — 最初のアプリページ読込後、主要コントロール（例: `Create a post`）が出るか＋ body に内容があるかを見る。空でハイドレートしない＋コンソール/ネットワークにコア API の 5xx（502 等）が出ているなら、それは**環境障害（バックエンドダウン）でアプリの不具合ではない**。各機能を回して偽の friction を量産せず、`browser_console_messages(level:error)` で 5xx を確認し、その診断を添えて中断してユーザーに知らせる（Sentry 429 等が続くなら叩き続けない）。録画中に発生したら中断し、環境回復後に録り直す。
  - **回復待ちの health-check はブラウザで行う（sandbox の `curl` は使わない）** — ローカルの開発用ホスト（`/etc/hosts` などで割り当てた独自ドメインを含む）は、Bash sandbox から到達できず `curl` が常に `000` を返すことがあり、アプリの実際の up/down を反映しない。回復確認は `browser_navigate` + 主要コントロール存在 + `browser_console_messages` で。curl ベースのポーラーは誤って「ずっとダウン」と判定する。
- **終端アクションが有効か必ず確認する** — Save / Submit / Schedule など最後の確定ボタンが disabled だと本編の山場が撮れない。権限ロール・必須項目の未入力・アカウント未接続などで無効化される。ドライランで確定ボタンが実際に押せる状態か（`isDisabled()` で）確認し、押せないならアカウント／フィクスチャを変えて到達可能にしてから録画する。「ボタンが存在する」だけでは不十分。
- **ドライランは全文スナップショットを避ける** — `browser_snapshot` はアクセシビリティツリー全体を吐く（毎回数千行）ので遅く高コスト。狙った要素だけを `browser_evaluate`／`getByRole(...).count()`／`isDisabled()` でプローブするほうが速く、反復も軽い。全文スナップショットは初回の全体把握に 1 回取れば十分。
- **アプリ別のナビゲーション地図を先に読む** — 既知アプリのセレクタ／モーダル構造／ブロッカーは専用スキルに蓄積する。録画するアプリにナビゲーション地図のスキルがあれば先に読む（role/`data-test` ベースの地図にし、アカウント/チーム/TZ 等の個人依存値は含めない＝実行時に発見）。トリップした再利用可能な発見はそのスキルに追記して次回のドライランを省く。

### 2. 状態の準備

フローに**どんな**状態が必要かは呼び出し側が決める — 呼び出し元のスキル（バグの再現条件、テスト範囲など）またはユーザーの依頼内容。本スキルが責任を持つのは録画まわりの衛生管理:

- シードは**テイクの前に** — セットアップ操作が映り込んだ録画は使えない。
- 再実行可能にする — テイク失敗 = 巻き戻して再シードなので、破棄・再作成しやすいシードにする（目印になるマーカーテキストを入れると削除が正確になる。削除はステップ 5 で実施）。
- **破壊的操作（削除・キャンセル・取り消し不能な変更）は「自分がこのテストで作成/シードしたデータ」にのみ行う。** 既存・実データは絶対に消さない/変更しない。削除フローを録画したいなら、まず新規に seed/作成 →その新規分だけを削除する。
- **不可逆・外部・課金系は手前で止める（実行しない）:** 決済/3Dセキュア/プラン購入/解約、アカウント削除、SNS の連携・再連携・解除（OAuth）、二要素認証、メール/プッシュ送信、チームメンバーへの実招待メール、パスワード変更（セッションを壊しうる）。導線は「実行直前の壁まで」を見せて止める。

リポジトリ固有 Tips（docker MySQL でのシード）: `docker compose exec` は `web/cheetah_docker` から実行する。**シェルの cwd は Bash 呼び出しごとにリセットされる**ため、`cd` と実行と件数確認を同一コマンド内で行う — cwd が違う `docker compose` は `2>/dev/null` の下で無言で失敗する。

### 3. シングルパスで録画

フロー全体を 1 回の `browser_run_code_unsafe` 呼び出しに収める。**`globalThis` は呼び出し間で保持されない** — 複数回に分けると `browser.contexts()` からページを探し直すことになり、その間の静止区間が動画に残る。シングルパスなら中盤の静止トリムは基本不要だが、**冒頭のデッドタイム（アプリのロード・遅延ポップアップ・ブロッカー解消）は後処理で必ず落とす**（ステップ 4。スクリプトが `leadTrimSec` を返す）。

スクリプトが長ければ `browser_run_code_unsafe` の `filename` 引数でファイルから読める。ただし**そのファイルは許可ルート（リポジトリまたは `.playwright-mcp/`）配下に置く** — scratchpad のパスは `File access denied ... outside allowed roots` で拒否される。`recordVideo.dir` の出力先は Playwright サーバが書くので scratchpad のままで問題ない。

**構文の落とし穴:** 渡すアロー関数は `await (<fn>)(page)` としてインライン実行されるため（`code` でも `filename` でも）、末尾は閉じ `}` のみ。閉じbrace の後ろに `;` を付けると `SyntaxError: Unexpected token ;` になり、原因特定前に試行を浪費する。

スケルトン（セレクタと手順は適宜変更、ヘルパーは維持）:

```js
async (page) => {
  const browser = page.context().browser();
  const cookies = await page.context().cookies("https://<host>"); // ログイン済みセッションを再利用
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: {
      dir: "<scratchpad>/video",
      size: { width: 1280, height: 800 },
    },
    ignoreHTTPSErrors: true,
  });
  await ctx.addCookies(cookies);

  // 配色とフォント。録画するアプリにブランドの色やフォントがあれば、ここだけを書き換えて合わせる
  const BRAND = {
    primary: "#1f2937", // キャプションバーの背景。どのアプリにもなじむ濃いグレー
    dark: "#111827",    // タイトルカードの背景
    accent: "#ea580c",  // リップル／強調枠／円形のカウントダウンの弧。背景に埋もれない注意喚起色として保持
    font: "system-ui, -apple-system, 'Hiragino Sans', 'Helvetica Neue', Arial, sans-serif", // 日本語のキャプションも崩れないシステムフォント
  };
  // 字幕の帯・カード・円形のカウントダウンは、文書の作成と同時に入れる（addInitScript）。
  // 遷移のたびに document が作り直されても、最初の描画の前に帯が入っているので、画面がガクッと動かない。
  // 仕組み（body を縦だけ縮めて帯の分の高さを空ける。バーは <html> 直下で変形を受けない。scaleY なので幅は保たれる）は
  // overlay-init.js の冒頭に書いてある。クリック座標は変形後の getBoundingClientRect に追従するのでズレない（本番前にドライランで確認）。
  // ring は円形のカウントダウンの設定。既定は字幕の帯の右端の中（place: 'band'）で、アプリの部品とは重ならない。帯の外（place: 'top-right'）に置くときだけ top / right を使う
  await ctx.addInitScript((cfg) => { window.__REC_CFG = cfg; },
    { bandH: 88, bg: BRAND.primary, dark: BRAND.dark, accent: BRAND.accent, font: BRAND.font,
      ring: { size: 56, place: "band", right: 16, delayMs: 800 } });
  await ctx.addInitScript({ path: "<プラグインのフォルダの絶対パス>/skills/record-video/scripts/overlay-init.js" }); // 絶対パスで書く（~ は展開されない）。`${CLAUDE_PLUGIN_ROOT}` を展開した値を使う
  const p = await ctx.newPage();

  // 遷移と競合して evaluate が throw することがあるので、少し待って数回やり直す
  const safeEval = async (fn, arg) => {
    for (let k = 0; k < 5; k++) { try { return await p.evaluate(fn, arg); } catch (e) { await p.waitForTimeout(150); } }
    throw new Error("safeEval: 5 回やり直しても evaluate が通らなかった（__rec が入っていない可能性）");
  };
  const ensureCaption = (text) => safeEval((t) => window.__rec.setCaption(t), text);
  // 画面が止まる固定の待ちは hold で包む。待ちの秒数を円形のカウントダウンで見せる（「残り秒数の円形カウントダウン」の節）。
  // 読み上げ付きの場面は、下の「読み上げ」の節の scene で場面の長さ全体を数える
  const hold = async (ms) => {
    await safeEval((sec) => window.__rec.startCountdown(sec), ms / 1000);
    try { await p.waitForTimeout(ms); } finally { await safeEval(() => window.__rec.stopCountdown()); }
  };
  // 長さが分からない処理（送信やアップロードの完了待ちなど）は busy で包む。数字のない回る弧が出る
  const busy = async (fn) => {
    await safeEval(() => window.__rec.setBusy(true));
    try { return await fn(); } finally { await safeEval(() => window.__rec.setBusy(false)); }
  };

  // rAF によるスムーズスクロール — mouse.wheel のカクつくジャンプは動画で見栄えが悪い
  // 32px/フレーム ≈ 1900px/秒。22 以下だと視聴者には遅く感じられる
  const smoothScrollTo = async (targetExpr) => {
    await p.evaluate(async (expr) => {
      const target =
        expr === "bottom"
          ? document.body.scrollHeight - innerHeight
          : (() => {
              const el = [...document.querySelectorAll("*")].find(
                (e) =>
                  e.children.length === 0 &&
                  new RegExp(expr).test(e.textContent),
              );
              return el ? el.getBoundingClientRect().top + scrollY - 200 : null;
            })();
      if (target === null) return;
      await new Promise((res) => {
        const step = () => {
          const d = target - scrollY;
          if (Math.abs(d) < 8) {
            scrollTo(0, target);
            res();
            return;
          }
          scrollTo(0, scrollY + Math.sign(d) * Math.min(32, Math.abs(d)));
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }, targetExpr);
  };

  // クリック位置の可視化 — 録画中のクリックはすべてこれを使う（スタイルは自己注入なのでページ遷移後も動く）
  const rippleClick = async (locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("rippleClick: target is not visible (boundingBox is null)");
    await p.evaluate(
      ({ x, y }) => {
        if (!document.getElementById("rec-ripple-style")) {
          const s = document.createElement("style");
          s.id = "rec-ripple-style";
          s.textContent =
            ".click-ripple{position:fixed;width:40px;height:40px;border-radius:50%;background:rgba(234,88,12,.5);pointer-events:none;z-index:999998;transform:translate(-50%,-50%) scale(0);animation:ripple .4s ease-out forwards}@keyframes ripple{to{transform:translate(-50%,-50%) scale(2);opacity:0}}";
          document.head.appendChild(s);
        }
        const r = document.createElement("div");
        r.className = "click-ripple";
        r.style.left = x + "px";
        r.style.top = y + "px";
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 400);
      },
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    await locator.click();
  };

  // 邪魔なモーダル（再接続バナー・プロモ・お知らせ等）を防御的に閉じる。バックドロップが pointer
  // イベントを奪ってクリックを失敗させる。**載せるのは「非破壊的な閉じる」ラベルだけ** — 自分で
  // 開いて操作する編集モーダル等と被るラベル（"Close" / "Dismiss" / "閉じる" / "×" / "OK" 等）は
  // 入れない（被ると本来のモーダルまで閉じる）。新しいブロッカーが出たらここにラベルを足していく。
  // ブロッカー自体を検証する録画では呼ばない（意図的に出したいものまで消える）。
  // EN/JA 両方を入れる（言語非依存化）。※「アカウント未接続」再接続バナーの閉じるは JA=「今はしない」/ EN="Not now"
  //   （"後で" ではない — 実測で判明。UI 言語で変わるので現在言語のラベルを必ず含める）。
  const BLOCKER_DISMISS = ["今はしない", "Not now", "後で", "あとで", "スキップ", "Skip", "Later", "No thanks", "Maybe later"];
  const dismissBlockers = async () => {
    let hit = false;
    for (const name of BLOCKER_DISMISS) {
      try {
        const b = p.getByRole("button", { name, exact: true });
        if (await b.count()) { await b.first().click({ timeout: 1200 }); await p.waitForTimeout(250); hit = true; }
      } catch (e) {}
    }
    return hit;
  };
  // 遷移直後はデータ取得後に**遅れて出る**ポップアップがある（例:「アカウント未接続」再接続バナーは
  // ロード数秒後に出る）。1 回きりの dismiss では取りこぼすので数秒ポーリングして閉じ続ける。
  // ページ遷移の直後・本編開始前など「自分のモーダルが開いていない安全な地点」でのみ呼ぶ。
  // 初回ロード時だけでなく、フロー途中で別ページへ遷移したあとにも再出現しうる（データ再取得のたびに
  // 再び出る）ので、後続ナビゲーションの後にも安全な地点で呼び直す。バックドロップがクリックを奪って
  // 「なぜか押せない」で嵌まる典型。
  const settleBlockers = async (rounds = 8) => {
    for (let i = 0; i < rounds; i++) { await dismissBlockers(); await p.waitForTimeout(500); }
  };

  // 自己修復クリック: 妨害要素を特定して状況別に回復し 1 回だけ再試行。録画中のクリックはこれを使う（リップルも出る）。
  // (a) 既知ブロッカー → dismissBlockers、(b) オーバーレイ/バックドロップ（class ~ /Overlay|Backdrop/、
  //     data-ignore-click、data-cypress*="overlay"）→ その要素自体をクリックして閉じる（“次の対象”を押しても奪われる）、
  //     (c) それ以外 → 妨害要素名を添えて即 fail（bare TimeoutError にせず診断可能に）。Escape は使わない。
  const safeClick = async (locator) => {
    try { await rippleClick(locator); return; } catch (e) {
      const box = await locator.boundingBox().catch(() => null);
      const info = box ? await p.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); if (!el) return null;
        const cls = (typeof el.className === "string" && el.className) || ""; return { cls, ignore: el.getAttribute("data-ignore-click"), cyp: el.getAttribute("data-cypress") || "" }; },
        { x: box.x + box.width / 2, y: box.y + box.height / 2 }).catch(() => null) : null;
      await dismissBlockers();
      if (box && info && (/Overlay|Backdrop/i.test(info.cls) || info.ignore || /overlay/i.test(info.cyp))) {
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {}); // オーバーレイ自体を閉じる
        await p.waitForTimeout(300);
      }
      await p.waitForTimeout(200);
      try { await rippleClick(locator); }
      catch (e3) { throw new Error(`safeClick: クリックが妨害されました interceptor=${JSON.stringify(info)} / ${String(e3).slice(0, 120)}`); }
    }
  };

  // 有効化を待ってからクリック。無効のままなら理由（周辺テキスト）を添えて投げる —
  // 「終端ボタンが disabled で山場が撮れない」を早期に検知するため（権限・必須未入力・未接続など）。
  const clickWhenEnabled = async (locator, timeoutMs = 8000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await locator.isEnabled().catch(() => false)) { await safeClick(locator); return; }
      await p.waitForTimeout(300);
    }
    const why = await locator.evaluate(el => (el.closest("footer,section,form,div")?.innerText || "").slice(0, 200)).catch(() => "");
    throw new Error(`clickWhenEnabled: ${timeoutMs}ms 経っても disabled。周辺文言: ${why}`);
  };

  // 自己修復メディア添付: 候補 input[type=file] を優先順（表示ボタン紐づけ＞その他＞ドロップ領域）で
  // 試し、attach 後に assertFn（例: サムネイル出現）で確認。ドロップ領域の input は onChange が
  // 発火しないことが多いので最後に回す。どれも通らなければ投げる。
  const attachFile = async (filePath, assertFn) => {
    const inputs = p.locator('input[type="file"]');
    const n = await inputs.count();
    const ranked = [];
    for (let i = 0; i < n; i++) {
      const cls = await inputs.nth(i).evaluate(el => { let e = el, s = ""; for (let d = 0; d < 6 && e; d++) { s += " " + (e.className || ""); e = e.parentElement; } return s; }).catch(() => "");
      const rank = /DropArea|Dropzone|drop/i.test(cls) ? 2 : /Toolbar|Label|Button/i.test(cls) ? 0 : 1;
      ranked.push({ i, rank });
    }
    ranked.sort((a, b) => a.rank - b.rank);
    for (const { i } of ranked) {
      try { await inputs.nth(i).setInputFiles(filePath); await p.waitForTimeout(2500); if (!assertFn || await assertFn()) return true; } catch (e) {}
    }
    throw new Error("attachFile: どの input もファイルを受け付けなかった／アサート不成立");
  };

  // getByRole({name}) が可視コントロールで 0 一致することがある（アイコンボタンが aria-label と可視テキストの
  // 両方を持つ／0x0 のカスタム radio／完全に無名）。“prefer role/text” のまま撃つとステップを無言で黙殺する
  // （回転など山場が落ちる）。逆に >1 一致もある（絵文字の char aria-label は履歴行と重複、同名の行アクション等）→
  // 素の strict .click() は strict-mode 違反で throw。候補を優先順で受け、最初に count>0 のものの .first() を返す
  // （0 でも >1 でも安全。可能一致するクリックは必ずこれ／明示 .first() を通し、素の strict .click() を撃たない）。
  const resolveClickable = async (candidates) => {
    for (const loc of candidates) { if (await loc.count().catch(() => 0)) return loc.first(); }
    throw new Error("resolveClickable: 候補すべて 0 一致（セレクタ誤りの可能性）");
  };
  // 無名アイコンボタンを位置で解決: scope 内の「svg 子あり・テキスト空・aria-label/title なし」を DOM 順で index 番目。
  // aria-label/title 付きボタン（例: カレンダーの Refresh）を除外しないと、無名の prev/next に紛れて過剰一致し誤爆する。
  const nthIconButton = (scope, index) => scope.locator("button:has(svg):not([aria-label]):not([title])").filter({ hasNotText: /\S/ }).nth(index);

  // #dialog の確認/ガードダイアログ専用（dismissBlockers とは別物）。可視内容を待ってから名前でクリック。
  // 破壊確認(Delete)・複製/破棄・内容ガード(OK) を 1 つでカバー。背景に残る同名トリガーを誤爆しないよう #dialog に限定。
  const confirmDialog = async (buttonName) => {
    const b = p.locator("#dialog").getByRole("button", { name: buttonName, exact: true });
    await b.waitFor({ timeout: 6000 }); await b.click();
  };

  // 自分で開いたモーダルを閉じる（BLOCKER_DISMISS は Dismiss/Close/x を意図的に除外しているため別途）。
  // 閉じるボタンは無名アイコンなので modal 内に限定して押し、続く「下書き保存しますか？」は Discard で閉じる
  // （未編集なら確認は出ない）。aria-label="Dismiss" は react-aria の隠しセンチネルで押しても効かない罠。
  const closeOwnModal = async (modalSelector) => {
    const m = p.locator(modalSelector).first();
    await nthIconButton(m, 0).click({ timeout: 4000 }).catch(async () => { await m.getByRole("button").first().click(); });
    await p.waitForTimeout(400);
    const discard = p.locator("#dialog").getByRole("button", { name: "Discard changes", exact: true });
    if (await discard.count().catch(() => 0)) await discard.click();
  };

  // 一過性トースト（数秒で消える: "Post scheduled." 等）を終端クリック直後に即捕捉。長い settle の前に呼ぶ。
  const waitForToast = async (text, timeoutMs = 6000) => { await p.getByText(text, { exact: false }).first().waitFor({ timeout: timeoutMs }); };

  // モーダル内テキストのクリア: そのコンテナに限定した native value-setter + input（背景ページは inert でないので
  // 無限定だと背景の入力に当たる）。キーボード全選択削除はこのエディタでは不安定。
  const clearText = async (modalSelector, textboxName) => {
    await p.locator(modalSelector).getByRole("textbox", { name: textboxName }).evaluate(el => {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value") ||
                Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value");
      d.set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  // 冒頭デッドタイム（ロード＋遅延ポップアップ＋タイトル前）を後処理で自動トリムするための計測。
  // recStart = 録画開始 ≒ ページ生成直後、contentStart = 実フロー開始直前。差分を leadTrimSec で返す。
  const recStart = Date.now(); // ここでは Date.now 可（不可なのは Workflow スクリプトのみ）
  let contentStart = recStart;

  // ... goto → waitForLoadState → settleBlockers()（遅延ポップアップを数秒消し続ける）→
  //     操作対象が出るまで waitFor → 〈帯は addInitScript で入っている〉→〈ここで contentStart = Date.now() を打つ〉→
  //     タイトルカードを showCard(...) で約 2 秒表示し、__rec.hideCard() で消す → 各場面を scene(i, '字幕', 操作) で進める
  //     （読み上げを付けるときは「読み上げ」の節の scene を使い、字幕を出した時刻を cues に記録して返す）→
  //     最後に showCard({...}) で終わりの画面を 3 秒出す（「動画の構成」の節）。
  //     以降 各ステップ ensureCaption('文で説明する字幕') + hold(2500-3500)、クリックは safeClick(...)
  //     （終端の確定ボタンは clickWhenEnabled(...)）、メディア添付は attachFile(path, assertFn)、
  //     確認/ガードダイアログは confirmDialog('Delete'|'OK'|...)、自分のモーダルを閉じるのは closeOwnModal(sel)、
  //     終端後のトーストは waitForToast('...')、入力欄クリアは clearText(sel, name)、
  //     入力 pressSequentially(text,{delay:55-60})、遷移のあとは settleBlockers() を打ち直す（帯と字幕の文字は遷移をまたいで残るので、打ち直さなくてよい）。
  //     アサーション結果は変数に集約（戻り値＝エビデンス）。
  // 原則: ユーザーと同じ経路を優先する — 表示されているコントロールをクリックし、ドロップダウン/タブから選ぶ。
  //     URL 直編集・DB・console 等のショートカットは避ける（録画では特に。忠実さと実 UI の検証を兼ねる）。
  //     ドライランでの診断的ショートカットは可だが、録画本番は必ずユーザー操作で再現する。
  // 禁止: Escape でポップオーバー／ドロップダウンを閉じない — 「変更を破棄しますか？」等の確認を誘発。
  //     オーバーレイ裏のポップオーバー（絵文字ピッカー等）は“次の対象”ではなくオーバーレイ自体をクリックして閉じる（safeClick が自動対応）。
  // セレクタは role/text（+ 必要なら xpath 兄弟指定）優先。styled-components の生成クラス
  //     （.Foo__Bar-sc-xxxxx）はリビルドで変わるので使わない。例: 分割ボタンのキャレットは
  //     p.getByRole('button',{name:'Save'}).locator('xpath=following-sibling::button[1]')。
  // メディア添付は上の attachFile(path, assertFn) を使う（候補 input を優先順で試し結果をアサート）。
  //     単発 setInputFiles をドロップ領域 input に撃つと onChange 不発で無言失敗する典型に嵌まらない。
  // アクション前に「解決できたか」を確かめる — getByRole({name}) が可視コントロールで 0 一致しうる（アイコンボタンが
  //     aria-label と可視テキスト両方を持つ／0x0 のカスタム radio／完全に無名）。0 なら resolveClickable([...候補]) で
  //     属性/data-test/位置(nthIconButton)へフォールバックし count>0 を保証してから押す。0x0 radio/checkbox は囲みの <label> を押す。
  // モーダルは背景ページを inert しない → role=textbox/input 等が背景要素に当たりうる。全クエリを modal コンテナに限定する。
  // リスト件数は行アクション（各行の Delete 数など）で数える。生のマーカーテキスト一致で数えない
  //     （モーダル表示中は本文＋プレビュー＋裏カードで 1 行が 3 カウントになる）。件数確認はモーダルを閉じてから。
  // 作成モーダルにターゲット選択（アカウント／送信先ドロップダウン等）があるなら、デフォルト任せにせず
  //     最初に意図したターゲットを明示選択する。作成物が想定どおりの場所に入り、検証/後片付けが確定的になる（下記の後追い解決を回避）。
  // 保存トースト＝「一覧のデフォルト表示に出る」ではない。一覧がスコープ（アカウント/フィルタ/ページング）を持つなら、
  //     作成モーダルを閉じる前に対象スコープ（例: どのアカウントに保存されるか）を控え、そのスコープで assert とクリーンアップを行う。
  //     デフォルト表示・先頭ページ・ナビの件数を当てにしない（作成物が別スコープに保存されデフォルトでは見えないことがある）。
  // 自由入力欄が無いレコード（時刻/数値スロット等）はマーカー文字列を埋められない → 珍しい値を使い、その値で削除・確認する。
  // 「面を開く」クリック後もその面が実際に出たかアサート。ガードトースト（過去日など）が出たら有効な対象で再試行。
  //     日付/面は実行時に解決する（'today' を実行時計算し厳密に未来のセルを選ぶ等。固定日を書かない）。

  const videoPath = await p.video().path(); // ctx.close() より前に取得
  await ctx.close(); // close で動画ファイルがフラッシュされる
  // タイトルカードは contentStart の直後に出る。マージンを引くとカード直前のアプリ画面が混入するので、引かない。
  // 切り落としが足りなければ、検査（inspect-video.mjs）が first-frame で指摘し、足すべき秒数を示す。
  const leadTrimSec = Math.max(0, (contentStart - recStart) / 1000);
  return { evidence, videoPath, leadTrimSec };
};
```

`.fill()` を受け付けない React 制御の入力（日時テキスト入力など）: `p.evaluate` 内で native の value setter + `input`/`change` イベント発火で設定する。

演出テクニック（任意。公開スキルから取り込み）:

- **待機**: アプリの速度に依存する待ちは条件待機（`waitForSelector`、`waitForLoadState('networkidle')`、`waitForURL`）を使う。固定の `waitForTimeout` は視聴者向けの意図的な間（キャプションの静止）にだけ使う。
- **タイトルカード** — タイトル + 概要 1 行の全画面オーバーレイを 約 2 秒。**アプリのロード＆ブロッカー解消の後**に出す（`<html>` 直下の全画面 div を追加 → 約 2 秒 → 削除。`setContent` はアプリを消すので使わない）。ロード前に出すと冒頭デッドタイムの自動トリム（下記）でタイトルまで一緒に落ちてしまう。ロード後に出せばトリム後もタイトル→本編で始まり、`contentStart` はこのタイトル表示の直前に打つ。配色は `BRAND` に合わせる: 背景 `BRAND.dark`、タイトル白、サブタイトルは `BRAND.primary` を明るくした色、フォント `BRAND.font`。
- **結末は主張を画面で裏取りする** — 最後のキャプションが結果状態を主張するなら（「下書きに戻った」「削除された」「エラーが消えた」等）、その状態が実際に見える画面へ遷移してからキャプションを出す。操作元の無関係な画面（例: 空の予約投稿一覧）の上に「下書きに戻った」と主張しない — 視聴者が結果を目視できて初めて証拠になる。
- **可読性ズーム** — 1280 幅では UI の小さい文字が読めないことがある。録画前の `document.body.style.zoom = 1.1〜1.25` が有効（レイアウト崩れがないか確認）。キャプションバンドの scale と併用すると相互作用するので、使うならドライランで確認する。

**落とし穴:** `p.evaluate()` は**ページ遷移中に throw する** — 遷移と競合しうる eval（リンク／送信クリック直後のキャプションなど）は try/catch で包み、ロード後にリトライする。テイクを失敗扱いにしない。

**テイク失敗時:** 孤児になった録画コンテキストを閉じ（`browser.contexts()` から MCP ページ以外のページを持つものを探す）、書きかけの webm を削除し、テイクが作った状態を巻き戻してから録り直す。

### 4. 後処理（ffmpeg がある場合のみ。webm モードではスキップして webm を納品）

Playwright の webm は**スパースな VFR**（ピクセルが変化したときだけフレームが打たれる）。そのままトリムや fps フィルタをかけるとタイムスタンプが潰れる（2 分のテイクが数秒になる）。**必ず先に CFR へ変換する:**

```bash
ffmpeg -y -i take.webm -vf fps=20 -c:v libx264 -crf 20 -preset fast -pix_fmt yuv420p cfr.mp4
```

**冒頭デッドタイムは必ずトリムする**（シングルパスでも）。アプリのロード・遅延ポップアップ・ブロッカー解消は本編ではなく、放置すると開始が数秒〜十数秒もたつく（実測: ロード＋遅延再接続バナーで約 15 秒）。スクリプトが返す `leadTrimSec`（＝実フロー開始までの秒数）で先頭を落とし、これを納品用の最終エンコードと兼ねる:

```bash
ffmpeg -y -ss <leadTrimSec> -i cfr.mp4 -c:v libx264 -crf 26 -preset medium -pix_fmt yuv420p -movflags +faststart out.mp4
```

`leadTrimSec` を計測していない／信用できない場合は、`ffmpeg -ss <t> -i cfr.mp4 -frames:v 1 f.png` でフレームを抽出し、**最初の本編フレーム**（ローディングスピナーやポップアップが消え、最初のキャプションが出ている画面）の時刻を目視で求めてその値で `-ss` する。末尾に意図しない静止があれば `-to <end>` で落とす。トリム不要（`leadTrimSec≈0`）なら `-ss` を省いて CFR を最終品質で再エンコードするだけ。

（任意）動画中盤の間延びした静止区間の除去: `freezedetect` で静止を探し、各キャプションの静止は約 3 秒残して残りをカットする:

```bash
ffmpeg -i cfr.mp4 -vf "freezedetect=n=-60dB:d=8" -f null - 2>&1 | grep freeze_
ffmpeg -y -i cfr.mp4 -vf "select='between(t,A,B)+between(t,C,D)',setpts=N/20/TB" -r 20 -c:v libx264 -crf 26 -preset medium -movflags +faststart out.mp4
```

**読み上げと BGM を重ね、最後を暗転させる**（ffmpeg が必要）。映像を仕上げたあと（冒頭を切り落としたあと）に、`scripts/mix-audio.mjs` で読み上げと BGM を重ね、最後の 1 秒で映像を黒へ、音を無音へ落とす。cues.json は、スクリプトが返した字幕の時刻から、切り落とした秒数を引いた値にする:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/record-video/scripts/mix-audio.mjs" --video out.mp4 --out final.mp4 \
  --manifest narration/manifest.json --cues cues.json \
  --bgm ~/Music/record-video-bgm/<曲>.mp3 --bgm-db=-18 --fade-out 1
```

読み上げも BGM も付けない動画でも、最後の暗転だけは付ける（`ffmpeg -vf "fade=t=out:st=<長さ-1>:d=1"`）。

### 5. 検証・納品・後片付け

- 仕上げた動画とサムネイルを見て、見出し、字幕、サムネイルの文字に見本データの名前が入っていないかを点検する。読み上げは `manifest.json` の `text` で点検する（「字幕と読み上げの書き方」の節）
- **仕上げの前に、動画がきれいにつながっているかを `scripts/inspect-video.mjs` で機械的に検査する**（映像を仕上げたあと、音を重ねる前と、重ねたあとの納品物のそれぞれで通す）。問題が 1 つでも出たら、原因を修正してから書き出し直し、問題が 0 件になるまで繰り返す。問題のまま納品しない（過去に、最初のフレームが透け、場面の切り替わりで画面が動いたり背景だけが映ったりする動画が納品された）:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/record-video/scripts/inspect-video.mjs" --video final.mp4 --sheet-dir <scratchpad>/sheets [--band-h 88] [--fade-out 1] [--caption-lines caption-lines.json] [--ring-place band]
```

  検査する項目と、出たときの原因・対処:
  - `first-frame`（最初のフレームが最初の 0.8 秒で変わる）: タイトルカードがフェードインで後ろの画面が透けている、または先頭の切り落としが足りない。カードを `__rec.showCard`（最初から不透明）にし、メッセージが示す秒数だけ先頭をさらに切り落とす
  - `blank-white` / `blank-black`（真っ白・真っ黒のフレーム）: 遷移の途中の白い背景、読み込み前の画面。待ち方を直すか、`addInitScript` の帯が入っているかを確かめる（最後の暗転は除く）
  - `band-missing`（字幕の帯が欠けたフレーム）: 帯を遷移のあとに evaluate で入れている。`overlay-init.js` を `addInitScript` で読み込む
  - `flicker`（1〜2 フレームだけ変わってすぐ戻る）: 一瞬だけ背景だけ・白い画面・帯のない画面が挟まっている。`--sheet-dir` の画像で、前後 5 フレームを見て原因を特定する
  - `jump`（一度だけ縦にずれる）: 帯の出し入れや、ページのレイアウトが遷移の途中で動いている。帯は最初から確保し、アプリの遷移中の表示（スケルトン画面など）が映るなら待ちを足す
  - `stall-no-ring`（1.5 秒以上変わらず、円形のカウントダウンも動いていない）: その待ちを `scene`（読み上げ付き）か `hold` か `busy` で包む（「残り秒数の円形カウントダウン」の節）。ring を帯の外に置いたときは、検査に `--ring-place top-right` を渡す
  - `caption-wrap`（字幕の折り返し）: 行頭の句読点・小さい仮名・助詞、数字と助数詞の分断、3 行以上、2 行の長さの大きな差。字幕の文を短くするか、言い回しを変える。録画のスクリプトが集めた `captionLines`（`__rec.getCaptionLines()` の結果）を JSON に書き出し、`--caption-lines` で渡したときだけ点検する（映像からは行の切れ目が分からないため）
- `--sheet-dir` に書き出された `first-frames.png`（最初の 8 フレーム）と、`transition-<秒>s.png`（場面の切り替わりの前後 5 フレーム）を Read で見る。検査が 0 件でも、遷移の画像を数枚は目で確かめる（検査はしきい値の判定なので、見落としがありうる）

- 音を付けたときは、`ffprobe` で音のストリームがあること、読み上げが字幕と同じ時刻に始まること（字幕の切り替わりのフレームと cues を見比べる）、最後のフレームが黒であることを確かめる。BGM が読み上げより大きく聞こえないかは、ユーザーに聴いてもらって確かめる

- キーとなる各場面のフレームを抽出して（`ffmpeg -ss <t> -i out.mp4 -frames:v 1 f.png`）**Read で目視確認する** — キャプションが描画されているか、主張どおりの画面状態が実際に映っているか、決定的瞬間がポップアップに隠れていないか。未検証のまま納品しない。
- キーとなる場面だけでなく、全編を 0.5 秒おきに見る。`ffmpeg -i final.mp4 -vf "fps=2,scale=320:-1,tile=6x5" contact-%02d.png` で一覧の画像を作って Read で見て、エラーの画面（「link expired」「404」など）、白い画面、読み込み中の画面が一瞬でも映っていないかを確かめる。映っていたら、場面の間の待ち方やモックの応答を修正して録り直す
- **冒頭 0 秒のフレームを必ず確認する** — トリム後の動画が本編（またはタイトルカード）から始まっているか。空白・ローディングスピナー・遅延ポップアップが残っていたら `leadTrimSec` を増やして再トリムする。タイトルカードの直前のアプリの画面が 1 フレームだけ残ることがある（1 フレームでも、見る人には一瞬映ったように見える）。`ffmpeg -i final.mp4 -vf "select='lt(n\,4)',scale=480:-1,tile=4x1" -frames:v 1 -vsync 0 first4.png` で最初の 4 フレームを並べて見て、すべてタイトルカードであることを確かめる。タイトルカードは `__rec.showCard` の最初から不透明なので、`leadTrimSec`（カードを出した時刻）から切れば最初のフレームがカードになる。ならないときは、検査の `first-frame` が示す秒数を足す
- 納品物を scratchpad（セッション限りで消える）から `<リポジトリ>/.claude/recordings/` へコピーする — 生テイクはセッション内での再編集用に scratchpad に残す。パス・サイズ・長さ・解像度・fps を報告する。
- シード／テストデータ（画面上で UI から作ったものも含む）を削除し、削除が実際に実行されたか確認する（上記 cwd の落とし穴参照）。CLI から日本語テキストを `LIKE` で削除するときは文字コード不一致に注意 — 件数が合わなければ ID や HEX で確認する。
- 認証情報の入力は絶対に録画しない。cookie 再利用でログインするか、録画開始前に認証を済ませる。
