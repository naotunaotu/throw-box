# <img src="assets/icon.png" width="38" alt=""> Throw box

資料や動画を開いたまま、画面の右端にメモを書けるWindowsアプリです。

**[Windows版をダウンロード（64ビット）](https://github.com/naotunaotu/throw-box/releases/latest)**　·　[使い方](#使い方)　·　[感想・不具合の報告](https://github.com/naotunaotu/throw-box/issues/new)

<img align="right" src="screens/panel.png" width="244" alt="メモパネルに撮影のヒントを書き、写真タグを選んだ例">

## 使い方

1. **Altを押しながら、マウスを画面の右端へ。** パネルが開いたら、そのまま入力できます。
2. **Ctrl＋Enter** または「メモ」で保存します。
3. マウスをパネルから離すと閉じます。

### 文字だけでは残しにくいとき

カメラボタンで、パネルを開いた画面を撮影して本文に貼り付けられます。複数のモニターでも使えます。

### 別のアプリでAltを使うとき

タスクトレイのアイコンを右クリックして、右端からの呼び出しを一時停止できます。特定のアプリだけ除外したいときは、ライブラリの設定から対象の実行ファイルを選びます。

<br clear="right">

## メモを探す

パネルの「ライブラリ」を開くと、キーワードやタグでメモを絞り込めます。既存のメモに追記することもできます。

![写真や読書のメモを並べたライブラリの例](screens/library.png)

メモはPC内に保存されます。Obsidianを使っている方は、設定の「自動書き出し」でVaultのフォルダを選ぶと、保存したメモをMarkdown形式で書き出せます。双方向の同期には対応していません。

## インストール

Windows 10 / 11（x64）対応。リリースページの「Assets」から、名前に「Setup」を含む .exe を選んでください。インストーラーは未署名です。リリースページにSHA-256を掲載しています。

## 試した方へ

[GitHub Issues](https://github.com/naotunaotu/throw-box/issues/new)で、普段のメモ方法や、使っていて引っかかったところを教えてください。使うのをやめた理由も歓迎します。投稿は公開されるため、個人的なメモや画像は含めないでください。

## English

Throw box is a Windows note app with a Japanese interface. Hold **Alt** and move the pointer to the right edge of your screen. Type a note and press **Ctrl+Enter** to save it locally. Move away to hide the panel. Optional Markdown export works with Obsidian.

実装とデバッグにはOpenAI Codexを使用しています。 [MIT License](LICENSE)
