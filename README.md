# <img src="assets/icon.png" width="38" alt=""> Throw box

ブラウザや作業画面を開いたまま、画面の右端にすぐメモを書けるWindowsアプリです。

**[Windows版をダウンロード（64ビット）](https://github.com/naotunaotu/throw-box/releases/latest)**　·　[使い方](#使い方)　·　[感想を送る（匿名）](https://docs.google.com/forms/d/e/1FAIpQLSfSA64nKKdg_Q2r0-2KD_FSFZZ4UtQo4ISPMOOibr5qKSagJA/viewform)　·　[不具合報告](https://github.com/naotunaotu/throw-box/issues/new)

![Altを押しながらマウスを画面右端に移動し、使い方をメモ欄に入力。「メモ」を押して保存し、マウスをパネルから離して閉じる操作例](screens/how-to-5e06b9bb.gif)

## 使い方

1. **Altを押しながら、マウスを画面の右端へ。** パネルが開いたら、そのまま入力できます。
2. **Ctrl＋Enter** または「メモ」で保存します。
3. マウスをパネルから離すと閉じます。

### 文字だけでは残しにくいとき

カメラボタンで、パネルを開いた画面を撮影して本文に貼り付けられます。複数のモニターでも使えます。

### 別のアプリでAltを使うとき

タスクトレイのアイコンを右クリックして、右端からの呼び出しを一時停止できます。特定のアプリだけ除外したいときは、ライブラリの設定から対象の実行ファイルを選びます。

## 右パネルにメモを固定する

右パネル上部の**ピンのアイコン**を押して、メモやタグを選びます。書きかけのメモは「入力中のメモを保存して固定」でそのまま固定できます。

<p>
  <img src="screens/pins-picker.png" alt="ピンからメモやタグを検索する画面" width="30%">
  <img src="screens/pins-list.png" alt="論文の構成と引用候補を並べて参照する画面" width="30%">
  <img src="screens/pins-folded.png" alt="タイトルだけ残して入力欄を広げた画面" width="30%">
</p>

- **並べて読む**　タイトルをクリックすると折りたためます。左のつまみをドラッグして並べ替え、長い本文は個別にスクロールできます。
- **タグで切り替える**　タグを固定すると、左右の矢印で同じタグのメモを順に読めます。
- **大きく表示する**　メモにマウスを重ね、斜め矢印を押すと参照欄いっぱいに広がります。右上のボタンでプルダウン表示にも切り替えられます。
- **編集する**　本文をダブルクリックして編集すると自動保存されます。ロック中は閲覧のみです。

ライブラリや「見返す」からも固定できます。タイトル横の「×」で固定を外しても、メモは残ります。

## メモを探す

パネルの「ライブラリ」を開くと、キーワードやタグでメモを絞り込めます。既存のメモに追記することもできます。

![写真や読書のメモを並べたライブラリの例](screens/library.png)

メモはPC内に保存されます。

## ファイルに書き出す（任意）

普段のメモはアプリ内に保存されるため、単体でそのまま使えます。外部のフォルダや Obsidian にも残したいときは、ライブラリの設定で「自動書き出し・Obsidian」を開いて保存先フォルダを選べます（「Vault を検出」と表示されれば標準でMarkdown、通常のフォルダならテキストで書き出されます）。

- **1メモ1ファイル**　新しいメモごとにファイルを作成します。
- **デイリーノート**　その日のファイルに時刻付きで追記します。
- **指定ノートに追記**　`Inbox.md` など、指定したファイルにまとめて記録します。

パネルからの追記では、既存のMarkdownを残して追加分を末尾に書きます。固定メモやライブラリでの通常編集、メモの削除はMarkdownに反映されません。双方向同期には対応していません。

書き出しに失敗した場合はメモをPC内に保持し、元の保存先に約30秒ごとに再試行します。[保存方法と再試行の詳細](GUIDE.md)

## インストール

Windows 10 / 11（x64）対応。リリースページの「Assets」から、名前に「Setup」を含む .exe を選んでください。インストーラーは未署名です。リリースページにSHA-256を掲載しています。

## 試した方へ

[匿名の感想フォーム（ログイン不要）](https://docs.google.com/forms/d/e/1FAIpQLSfSA64nKKdg_Q2r0-2KD_FSFZZ4UtQo4ISPMOOibr5qKSagJA/viewform)で、普段のメモ方法や、使っていて引っかかったところを気軽に教えてください。使うのをやめた理由も歓迎します。不具合の報告は [GitHub Issues](https://github.com/naotunaotu/throw-box/issues/new) でも受け付けています。

## English

Throw box is a Windows note app with a Japanese interface. Hold **Alt** and move the pointer to the right edge of your screen to open a narrow panel without covering your browser or work. Type a note and press **Ctrl+Enter** to save it locally, then move the pointer back left to hide the panel. Pin notes or tags below the editor to read and edit them while you work. Optional text or Markdown export (including Obsidian vaults) is also available.

実装とデバッグにはOpenAI Codexを使用しています。 [MIT License](LICENSE)
