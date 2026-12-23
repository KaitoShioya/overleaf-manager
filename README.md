# Overleaf Manager

## 概要

AI Agent と一緒に Overleaf の論文を執筆するためのツールです。論文ごとに Git で変更履歴を残し、著者が確認した版を共同編集者と共有します。

**AI Agent が編集 → 著者が確認 → AI Agent が Overleaf に反映**

## 構成

管理用 Git に含まれる主なファイルです。論文の原稿とバックアップは別に管理します。

```text
overleaf-manager/
├── .apm/
│   ├── instructions/
│   │   └── workspace.instructions.md   # 共通ルールの原本
│   └── skills/
│       └── overleaf/
│           └── SKILL.md                # 執筆・同期手順の原本
├── .agents/
│   └── skills/
│       └── overleaf/                   # Gemini CLI などが使うスキル
├── .claude/
│   └── skills/
│       └── overleaf/                   # Claude Code 用スキル
├── AGENTS.md                           # AI Agent 共通の指示
├── CLAUDE.md                           # Claude Code 用の指示
├── GEMINI.md                           # Gemini CLI 用の指示
├── apm.yml                             # 環境構築とログイン
├── ol.mjs                              # Overleaf 操作
└── repository.mjs                      # Git 管理と同期
```

## 環境構築

Windows に AI Agent（Claude Code、Gemini CLI など）、Node.js 22 以上、npm、Git、[APM](https://microsoft.github.io/apm/) を用意します。Git にユーザー名とメールアドレスを設定し、PowerShell でこのフォルダを開いて実行します。

```powershell
apm run setup
apm run login
```

`setup` で [olcli](https://github.com/aloth/olcli) と各 AI Agent 用の設定・スキルを導入します。`login` で開いたブラウザから Overleaf にログインしてください。

## 利用方法

このフォルダを AI Agent で開き、`[URL]` を Overleaf のプロジェクト URL に置き換えて依頼します。

> overleaf スキルで [URL] の最新版を取り込み、序論の最後の段落を推敲して。数値と引用は維持して、手元の Git にコミットし、共有予定の差分とコミット ID を見せて。Overleaf への反映は保留して。

## 人によるチェック方法

- [ ] **差分**　依頼した箇所以外の編集や意図しない削除がないか。
- [ ] **数値と結論**　本文・図表の値が解析結果と一致し、結論を裏付けているか。
- [ ] **引用**　引用した原著が本文の主張を裏付けているか。

修正があれば再度依頼し、差分を確認します。共有してよい版が決まったら、そのコミット ID を指定します。

> 確認したコミット [ID] から変更がないことを確かめて、バックアップ後に Overleaf へ反映して。

反映後は Overleaf で再コンパイルし、PDF の図表、改ページ、引用・参照の抜けを確認します。
