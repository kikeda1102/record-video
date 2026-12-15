# record-video

ブラウザの操作や Electron アプリの操作を、字幕つきの動画として録画する Claude Code プラグインです。
バグの再現、機能のデモ、PR に添える動作の証拠、E2E テストの結果の録画に使います。

状況: 運用中

## できること

- Playwright の録画機能で操作を録り、画面の下に字幕の帯を重ねます。帯の分だけアプリの画面を縮めるので、画面の下にある部品は隠れません
- 動画は「タイトルカード、本編、終わりの画面、暗転」の構成にします
- 字幕を [VOICEVOX](https://voicevox.hiroshiba.jp/) で読み上げ、BGM を重ねられます（どちらも任意です）
- 場面が切り替わるまでの残り時間を、字幕の帯に円形のタイマーで出します
- 仕上げた動画を ffmpeg で検査し、最初のフレームの透けや、場面の切り替わりでの画面の揺れを見つけます
- ffmpeg があれば mp4 に書き出します。なければ webm のまま出力します

## 必要なもの

- Claude Code
- [Playwright MCP](https://github.com/microsoft/playwright-mcp)（ブラウザのアプリを録るときに使います。Electron のアプリは、そのリポジトリの Playwright で録ります）
- Node.js 20 以降（付属のスクリプトの実行に使います）
- ffmpeg（mp4 への書き出し、読み上げと BGM の合成、動画の検査に使います）
- VOICEVOX（読み上げを付けるときだけ必要です。macOS の `/Applications/VOICEVOX.app` にある音声合成エンジンを使います）

## インストール

Claude Code の外のターミナルで、次の 2 つのコマンドを実行します。

```sh
claude plugin marketplace add kikeda1102/record-video
claude plugin install record-video@record-video
```

Claude Code の中では、`/plugin marketplace add kikeda1102/record-video` のあとに `/plugin install record-video@record-video` を実行しても同じです。
インストールしたあとは、Claude Code を起動し直すか `/reload-plugins` を実行してください。

Playwright MCP が未導入の場合は、次のコマンドで追加します。追加したあとは、Claude Code を起動し直してください。

```sh
claude mcp add playwright -- npx @playwright/mcp@latest
```

## 使い方

Claude Code に、次のように頼みます。

- 「ログインから設定の変更までの操作を録画して」
- 「この不具合の再現を動画にして」
- 「このデモに VOICEVOX の読み上げと BGM を付けて」

録画した動画は、作業中のリポジトリの `.claude/recordings/` に保存します。動画がコミットされないよう、このフォルダには `*` だけを書いた `.gitignore` を置きます。
録画の手順、字幕の書き方、読み上げと BGM の付け方は、[スキルの説明](plugins/record-video/skills/record-video/SKILL.md)に書いてあります。

## VOICEVOX と BGM の利用条件

- 読み上げの声は、キャラクターごとに利用規約があります。既定の声は春日部つむぎです。[春日部つむぎの利用規約](https://tsumugi-official.studio.site/rule)では、商用利用ができ、動画の中か概要欄に `VOICEVOX:春日部つむぎ` のようにクレジットを書くことが求められています（2026 年 12 月 15 日に確認しました）。VOICEVOX 本体の利用規約も守ってください
- 別のキャラクターを使うときは、そのキャラクターの規約を確かめてください。規約は予告なく変わるので、動画を公開する前にも見直してください
- BGM は、規約を確かめた曲だけを使ってください。このプラグインには曲を含めていません

## 更新と削除

```sh
claude plugin update record-video@record-video
claude plugin uninstall record-video@record-video
```

## ライセンス

MIT
