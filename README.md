# <img src="assets/icon.png" width="38" alt=""> Throw box

ブラウザや作業画面を開いたまま、画面の右端にすぐメモを書ける Windows アプリです。

**[Windows版をダウンロード（64bit）](https://github.com/naotunaotu/throw-box/releases/latest)**　·　[詳細ガイド](GUIDE.md)　·　[感想を送る（匿名）](https://docs.google.com/forms/d/e/1FAIpQLSfSA64nKKdg_Q2r0-2KD_FSFZZ4UtQo4ISPMOOibr5qKSagJA/viewform)　·　[不具合報告](https://github.com/naotunaotu/throw-box/issues/new)

![Altを押しながらマウスを画面右端に移動し、使い方をメモ欄に入力。「メモ」を押して保存し、マウスをパネルから離して閉じる操作例](screens/how-to-5e06b9bb.gif)

## 使い方

1. **Alt を押しながら、マウスを画面の右端へ。** パネルが開いたらそのまま書けます。
2. **Ctrl＋Enter**（または「メモ」）で保存します。
3. マウスを左へ戻すと自動で閉じます。

## できること

- **右パネルに固定**：メモや `#タグ` を入力欄の下に付箋のように並べて、作業しながら参照・編集できます。
- **スクショ貼付・一時停止**：カメラボタンで画面を貼れます。別アプリで Alt を使うときはトレイから一時停止やアプリ除外ができます。
- **ライブラリ＆見返す**：タグ絞り込み・検索・追記・縦スクロールでの一覧閲覧に対応。メモは PC 内に保存されます。
- **外部書き出し（任意）**：指定フォルダや Obsidian Vault への `.txt` / `.md` 自動書き出しにも対応しています（[詳細](GUIDE.md)）。

<p>
  <img src="screens/pins-list.png" alt="右パネルにメモを固定して参照する画面" width="32%">
  <img src="screens/library.png" alt="メモを検索・整理するライブラリ画面" width="64%">
</p>

## インストール

Windows 10 / 11（64bit）対応。[Releases](https://github.com/naotunaotu/throw-box/releases/latest) の Assets から `Setup` を含む `.exe` を実行してください。  
未署名のため SmartScreen の警告が出る場合があります（各リリースに SHA-256 を掲載）。

## 試した方へ

使ってみて気づいたことや合わなかった点があれば、[匿名フォーム（ログイン不要）](https://docs.google.com/forms/d/e/1FAIpQLSfSA64nKKdg_Q2r0-2KD_FSFZZ4UtQo4ISPMOOibr5qKSagJA/viewform)や [GitHub Issues](https://github.com/naotunaotu/throw-box/issues/new) から気軽に教えてください。

## English

Throw box is a Windows quick-capture note app (Japanese UI). Hold **Alt** and move the pointer to the right edge of your screen to jot down a note without covering your work, press **Ctrl+Enter** to save locally, and move back left to hide. Supports pinned reference notes, screenshots, and optional TXT/Markdown (Obsidian) export.

実装とデバッグには OpenAI Codex を使用しています。 [MIT License](LICENSE)
