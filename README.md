# Overleaf Manager

Overleaf の論文を Codex と共同で執筆するためのツールです。原稿は論文ごとに Git で管理し、著者が確認した変更を Overleaf に反映します。

**Codex に編集を依頼 → 著者が差分を確認 → Codex に反映を依頼**

## 初回セットアップ

Windows で Node.js 22 以上（npm 同梱）、Git、[APM](https://microsoft.github.io/apm/) を用意し、Git のユーザー名とメールアドレスを設定します。このフォルダを PowerShell で開き、次の順に実行します。

```powershell
apm run setup
apm run login
```

`setup` で [olcli](https://github.com/aloth/olcli) と Codex 用スキルを導入します。`login` で開いたブラウザから Overleaf にログインしてください。

## 執筆を依頼する

このフォルダを Codex で開き、`[URL]` を Overleaf のプロジェクト URL に置き換えて依頼します。

> `$overleaf` で [URL] の最新版を取り込み、序論の最後の段落を推敲して。数値と引用は変えず、ローカルにコミットして、変更前後とコミット ID を見せて。Overleaf への反映はまだ保留して。

## 著者が確認して反映する

- [ ] **差分**　共有予定の変更はすべて意図したものか。対象外の編集や削除がないか。
- [ ] **数値と結論**　本文・図表の値が解析結果と一致し、結論が結果から言える範囲に収まっているか。
- [ ] **引用**　引用した原著が本文の主張を裏付けているか。

修正があれば Codex に差し戻し、確認が済んだら次のように依頼します。

> 確認したコミット [ID] から変更がないことを確かめて、バックアップ後に Overleaf へ反映して。

最後に Overleaf で再コンパイルし、PDF の図表、改ページ、引用・参照の抜けを確認します。

## リポジトリ構成

管理用 Git に含まれる主なファイルです。原稿とバックアップは別に保管します。

```text
overleaf-manager/
├── .apm/
│   ├── instructions/
│   │   └── workspace.instructions.md   # Codex のルールの原本
│   └── skills/
│       └── overleaf/
│           └── SKILL.md                # 執筆・同期手順の原本
├── .agents/
│   └── skills/
│       └── overleaf/
│           └── SKILL.md                # APM が展開したスキル
├── AGENTS.md                           # APM が生成したルール
├── apm.yml                             # セットアップとログイン
├── package.json                        # Node.js の依存関係
├── ol.mjs                              # Overleaf 操作
├── repository.mjs                      # Git 管理と同期
└── test/
    └── sync.test.mjs                   # 同期・復元テスト
```
