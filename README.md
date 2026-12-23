# Overleaf Manager

## 概要

AI Agent と一緒に Overleaf の論文を執筆するためのツールです。論文ごとに Git で変更履歴を残し、著者が確認したバージョンを共同編集者と共有します。

## 構成

AI Agent の設定は、原本と APM の設定・ロックファイルを Git で管理します。各ツール用の生成物、論文の原稿、バックアップはこのリポジトリに含めません。

```text
overleaf-manager/
├── .apm/
│   ├── instructions/
│   │   └── workspace.instructions.md   # 共通ルールの原本
│   └── skills/
│       └── overleaf/
│           ├── SKILL.md                # 執筆・同期手順の原本
│           └── LICENSE
├── apm.yml                             # 対応ツールと実行コマンド
├── apm.lock.yaml                       # スキルの展開先と検証情報
├── package.json                        # olcli などの依存関係
├── package-lock.json
├── ol.mjs                              # Overleaf 操作
├── review.mjs                          # プレビュー・差分 PDF
├── repository.mjs                      # Git 管理と同期
└── test/
    ├── review.test.mjs                 # PDF レビューテスト
    └── sync.test.mjs                   # 同期・復元テスト
```

## 環境構築

AI Agent（Claude Code、Gemini CLI など）、Node.js 22 以上、npm、Git、[APM](https://microsoft.github.io/apm/) を用意します。Git にユーザー名とメールアドレスを設定し、PowerShell でこのフォルダを開いて以下を実行します。

```powershell
apm run setup
apm run login
```

`setup` で [olcli](https://github.com/aloth/olcli) を導入し、各 AI Agent 用の指示とスキルを生成します。`login` で開いたブラウザから Overleaf にログインしてください。

手元で PDF を確認するには、TeX Live の `latexmk`、`pdflatex`、`latexdiff` が必要です。

指示とスキルだけを再生成する場合は `apm run agents` を実行します。

## 利用方法

このフォルダを AI Agent で開き、`[URL]` を Overleaf のプロジェクト URL に置き換えて依頼します。

> overleaf スキルで [URL] の最新版を取り込み、序論の最後の段落を推敲して。数値と引用は維持して、手元の Git にコミットし、共有予定の差分とコミット ID を見せて。Overleaf への反映は保留して。

## 人によるチェック方法

以下のコマンドを実行して生成されたPDFをチェックします。原稿が複数ある場合は番号を選ぶと、PDF が **Chrome** で開きます。Overleaf への送信はありません。

### 最新バージョンの原稿の確認

以下のコマンドを実行して、未コミットの編集も含む最新の原稿を生成。

```powershell
apm run preview
```

### リモートとの差分の表示

以下のコマンドを実行して、最後に同期した版（`cloud`）との本文の差分を生成。追加は青の下線、削除は赤の取り消し線

```powershell
apm run diff
```

PDF は `artifacts/<プロジェクトID>/` の `preview.pdf` と `diff.pdf` に保存されます。図版や文献の変更は Git の差分でも確認してください。

プレビューを開くアプリケーションを変える場合は `node review.mjs diff --viewer edge` のように指定します。`preview` も同様です。`chrome`、`edge`、`default`（Windows の既定）、`none`（保存のみ）を選べます。PowerShell で `$env:OL_VIEWER = 'edge'` と設定すると、以降そのセッションでは両方の APM コマンドに適用されます。

- [ ] **差分**　依頼した箇所以外の編集や意図しない削除がないか。
- [ ] **数値と結論**　本文・図表の値が解析結果と一致し、結論を裏付けているか。
- [ ] **引用**　引用した原著が本文の主張を裏付けているか。

修正があれば再度依頼し、差分を確認します。共有してよい版が決まったら、そのコミット ID を指定します。

> 確認したコミット [ID] から変更がないことを確かめて、バックアップ後に Overleaf へ反映して。

反映後は Overleaf で再コンパイルし、PDF の図表、改ページ、引用・参照の抜けを確認します。
