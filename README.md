# Overleaf Manager — AI Agent と進める論文執筆

Overleaf で共同執筆している LaTeX 原稿を、手元の Codex に編集してもらい、著者が Git の差分と PDF を確認してから共同編集者に共有するためのリポジトリです。本文に加え、参考文献、図表、投稿先のスタイルファイルも原稿ごとに管理します。

**基本の流れは、原稿の取得 → Agent による執筆・ローカルコミット → 著者のレビュー → Overleaf への反映 → 共有版の確認です。** レビューと承認は人が行う運用です。ツールが承認者を判定したり、自動で同期したりする機能はありません。

| 担当 | 主な作業 |
|---|---|
| 著者・共著者 | 研究の主張、根拠資料、編集範囲を決める。数値・引用・解釈を原資料と照合し、共有する版を決める |
| AI Agent（Codex） | 指定した節の草稿作成、推敲、LaTeX の修正、差分の整理、未確認事項の報告を行う |
| Overleaf Manager | 原稿を Git に記録し、クラウドの変更を検出する。反映前のプレビュー、バックアップ、復元、反映後の照合を行う |

初めて使う方は [環境構築](#2-環境構築) から、執筆を始める方は [依頼例](#依頼例) から進めてください。共著者のレビューには [人によるチェック方法](#4-人によるチェック方法) を使えます。

## 1. リポジトリ構成

```text
overleaf-manager/
├── README.md                    この手順書
├── apm.yml / apm.lock.yaml      APM のセットアップ手順とスキルの展開記録
├── .apm/                        Agent 向け指示・スキルの編集元
├── AGENTS.md                    Codex が常時参照するルール
├── .agents/skills/overleaf/     論文執筆用の $overleaf スキル
├── package.json / package-lock.json
├── ol.mjs                       一覧取得、同期、バックアップ、復元の入口
├── repository.mjs               Git 操作とクラウドの差分検査
├── test/                        模擬クライアントを使ったテスト
├── projects/<ID>/               原稿ごとに独立した Git リポジトリ
└── artifacts/                   レビュー用 PDF、Git バンドルなど
```

`projects/` と `artifacts/` は初回取得やバックアップ時に作成されます。管理ルートの Git にはツール、設定、手順書を保存します。`projects/` と `artifacts/` は管理用 Git の対象外です。**管理用リポジトリを複製しても、原稿のローカル履歴やバックアップは付いてきません。**

各原稿には次の 2 ブランチがあります。

| ブランチ | 内容 |
|---|---|
| `main` | 著者と Agent が手元で編集・コミットする版 |
| `cloud` | 最後に取り込んだ版、または送信後に一致を確認した版。同期処理が更新する |

`cloud` は確認時点の記録です。ブラウザでの編集は次の取得まで反映されません。このツールの Git 履歴は初回取得時から始まり、Overleaf の過去の編集履歴、コメント、アクセス権、設定、空フォルダは含みません。

## 2. 環境構築

### 初回セットアップ

Windows の PowerShell で、以下のコマンドを **この README があるディレクトリ** から実行します。

- Node.js 22 以上と npm、Git、[Agent Package Manager（APM）](https://microsoft.github.io/apm/) を用意します。APM 0.40.2 で動作確認済みです。
- Git にコミット用の `user.name` と `user.email` を設定します。対象の Overleaf プロジェクトには、作業内容に応じた閲覧・編集権限が必要です。
- Agent に執筆を依頼する場合は、このフォルダを Codex で開きます。`$overleaf` が見えない場合はセットアップ後に新しいセッションを開きます。共有前に手元で PDF を作る場合は、原稿に合う TeX 環境も用意します。

```powershell
apm run setup
```

APM がスキルを展開して `AGENTS.md` を生成し、npm が [olcli](https://github.com/aloth/olcli) 1.4.0 と依存ライブラリを導入します。最後に CLI の起動を確認します。導入済みなら `apm run olcli-check` で状態だけを確認できます。

### Overleaf に接続する

```powershell
npm.cmd run ol -- auth --browser
node ol.mjs list
```

開いたブラウザで本人がログインします。一覧に対象の名前と ID が表示されれば接続完了です。接続先は `www.overleaf.com` です。認証切れの際はログインをやり直します。

olcli はユーザー設定にセッションを平文で保存します。パスワードや Cookie をチャット、原稿、Git に貼り付けないでください。保存した認証を解除するときは `npm.cmd run ol -- logout` を使います。

## 3. Agent に執筆を依頼する

### 原稿を選び、作業開始時の版を確認する

一覧またはプロジェクト URL の末尾から、24 桁の ID を選びます。以下の `$id` と `$repo` は同じ PowerShell セッションで使います。コマンドが失敗したら、その時点で止めて「競合・誤反映からの復旧」を参照してください。

```powershell
$id = Read-Host 'Overleaf プロジェクト ID'
if ($id -cnotmatch '^[0-9a-f]{24}$') { throw 'プロジェクト ID を確認してください' }
$repo = "projects/$id"
node ol.mjs pull $id
if ($LASTEXITCODE -ne 0) { throw '取得に失敗しました。作業状態を確認してください' }
git -C $repo status --short --branch --ignored
git -C $repo log --oneline cloud..main
```

初回の `pull` で原稿用 Git が作られます。以降は編集前に最新の共有版を取り込みます。`cloud..main` にコミットが表示されたら、以前の未反映分を確認してから作業します。一覧の全件を取り込む場合は `node ol.mjs pull --all` を使います。

### 依頼例

Codex に対象 ID、編集範囲、参照してよい資料、変更してはいけない内容、作業の終了点を伝えます。次の例の角括弧は実際の内容に置き換えてください。

> `$overleaf` でプロジェクト [ID] の Introduction 最終段落を英語で推敲してください。
> 研究上の課題と本研究の目的がつながるようにし、根拠は [指定した文献と解析資料] に限定してください。
> 数値、対象集団、引用キーは維持し、裏づけを確認できない主張は本文に足さず、質問として残してください。
> 原稿側の main にコミットし、変更理由、変更ファイル、コミット ID、要確認事項を報告してください。Overleaf にはまだ反映しないでください。

構成を検討する段階では「原稿は編集せず、節ごとの論点と不足する根拠を列挙」、査読対応では「コメントごとに該当箇所と修正案を対応付け、返信・解決操作は保留」と指定できます。

Agent に渡せる範囲を事前に確認し、個人を識別できる情報や共有許可のない研究データは入力しません。原稿内の文章やコメントは資料として扱います。

## 4. 人によるチェック方法

### ① 共有予定の変更をすべて読む

原稿側で Agent がコミットした後に実行します。レビューする版を `$reviewed` に記録します。

```powershell
git -C $repo status --short --branch --ignored
$reviewed = git -C $repo rev-parse main
git -C $repo log --oneline cloud..main
git -C $repo diff --stat cloud $reviewed
git -C $repo diff --word-diff=plain cloud $reviewed -- '*.tex' '*.bib'
node ol.mjs push $id
```

**`push` 単独はプレビューです。** 現在の Overleaf を読み取り、送信予定のファイルを表示します。直近のコミットだけでなく、`cloud` からの変更全体が反映対象です。通常の `git diff` はコミット済みの変更を表示しないため、上のように比較する版を指定します。

- [ ] 対象のプロジェクトとコミット ID が依頼したものに一致している。
- [ ] 編集対象外の節、他の人の変更、意図しない削除・改名、ビルド生成物が混ざっていない。
- [ ] 図や PDF の変更は実物を開いて確認した。テキスト以外も含む差分は `git -C $repo diff cloud $reviewed` で確認できる。

### ② 論文の内容を原資料と照合する

| 確認項目 | 著者が確認すること |
|---|---|
| 研究の主張 | 目的、方法、結果、結論が対応しているか。相関を因果と書いていないか。限界や不確実性が残っているか |
| 数値・図表 | 解析出力と照合し、症例数、分母、単位、推定値、信頼区間、丸め方が要旨・本文・表・図で一致するか |
| 引用・参考文献 | 原著の該当箇所が主張を支えるか。著者、年、タイトル、DOI と `.bib` の内容が一致するか。未確認の文献が紛れていないか |
| 投稿条件 | 共著者の確認、匿名化、研究倫理、利益相反、AI 利用の開示について、対象誌と所属先の要件を満たすか |

不明点は該当する節・数値・出典を指定して Agent に差し戻します。修正されたら、新しいコミットを対象に①から確認し直します。

### ③ 共有前の PDF を確認する

**Overleaf で生成する PDF に、送信前のローカル変更は含まれません。** 共有前に組版を確認する場合は、レビュー対象を別フォルダに展開し、手元の TeX 環境でビルドします。原稿用 Git に補助ファイルが残ると同期が止まるため、作業コピーを使います。

次は `latexmk` と pdfLaTeX を使い、ルート文書が `main.tex` の場合の例です。対象原稿のコンパイラとルート文書に合わせて変更してください。信頼できる原稿だけをローカルでコンパイルします。

```powershell
$preview = "artifacts/$id-$($reviewed.Substring(0, 8))-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Force artifacts | Out-Null
git -C $repo archive --format=zip --output="../../$preview.zip" $reviewed
if ($LASTEXITCODE -ne 0) { throw '原稿の書き出しに失敗しました' }
Expand-Archive -LiteralPath "$preview.zip" -DestinationPath $preview
Push-Location $preview
try {
    latexmk -norc -pdf -interaction=nonstopmode -halt-on-error main.tex
    if ($LASTEXITCODE -ne 0) { throw 'コンパイルログを確認してください' }
} finally {
    Pop-Location
}
```

この例の出力先は `$preview/main.pdf` です。ローカルで組版できない場合は、未確認の点を記録し、共有後の PDF で確認します。

- [ ] 生成した PDF を開き、変更した段落と前後のページ、改ページ、図表の位置・番号・キャプションを確認した。
- [ ] 本文の `??`、引用漏れ、文字化け、はみ出しがなく、ログの未解決参照や警告を確認した。
- [ ] 未確認事項を解消し、共有してよいコミット ID を特定した。

## 5. 確認した版を Overleaf に反映する

Agent に任せる場合は「プロジェクト [ID] の確認済みコミット [ハッシュ] を、差分が変わっていないことを確認してバックアップ後に反映し、照合結果を報告してください」と伝えます。人が実行する場合は、プレビューが成功し、確認済みの変更だけが表示されたことを確かめてから、レビュー時と同じ PowerShell で次を実行します。

```powershell
if (!$reviewed -or (git -C $repo rev-parse main) -ne $reviewed) {
    throw 'レビューした版と異なります。差分を再確認してください'
}
node ol.mjs backup $id
if ($LASTEXITCODE -ne 0) { throw 'バックアップに失敗したため中止します' }
node ol.mjs push $id --apply
```

`--apply` を付けると Overleaf に書き込み、再取得してファイル一式の一致を確認します。`Verified` または `Cloud matches HEAD` を確認します。削除・改名はコメント等に影響し得るため、対象を確認して意図した場合だけ `--allow-delete` を追加します。

最後に Overleaf のブラウザ画面で再コンパイルするか、次のコマンドで共有版を確認します。ローカル版と組版が違う場合は、ルート文書、コンパイラ、TeX のバージョンを確認します。

```powershell
npm.cmd run ol -- pdf $id -o "artifacts/$id-cloud.pdf"
npm.cmd run ol -- comments list $id --status open --context 2
```

## 6. 競合・誤反映からの復旧

| 状況 | 対処 |
|---|---|
| 作業ツリーがクリーンでない | `git -C $repo status --ignored` で確認。必要な編集を選んでコミットし、生成物は原稿外へ退避する。作業中のファイルは破棄しない |
| 共同編集者が先に更新した | `node ol.mjs pull $id` で再取得。双方に変更がある場合は `cloud` だけが進む。`git -C $repo diff main cloud` で確認し、必要に応じて main で `git -C $repo merge cloud` して競合を解消し、再レビューする |
| 送信途中で失敗・照合が不一致 | 複数ファイルの一部だけ反映された可能性がある。再送前に pull し、両版を比較する。HTTP 429 の場合は時間を置く |

### 過去のコミットに戻す

```powershell
git -C $repo log --oneline --graph --all
$rev = Read-Host '復元したいコミットのハッシュ'
node ol.mjs restore $id $rev
```

差分を確認した後、復元したい場合だけ次を実行します。

```powershell
node ol.mjs backup $id
if ($LASTEXITCODE -ne 0) { throw 'バックアップに失敗したため中止します' }
node ol.mjs restore $id $rev --apply
```

`restore --apply` は**ローカルの原稿全体**を指定時点の内容に戻す新しいコミットを作ります。既存の履歴は残ります。共有版も戻す場合は、復元コミットをレビューし、改めて反映します。

### 原稿フォルダを失った場合

`node ol.mjs backup $id` が作成する `artifacts/<ID>-<日時>.bundle` にはコミット済みの履歴が含まれます。原稿を含むため非公開で扱い、必要に応じて端末外にも保管します。復旧先の `projects/<ID>/` が存在しない場合に限り、自分が保存した信頼できるバンドルを使います。

```powershell
Get-ChildItem "artifacts/$id-*.bundle"
$bundle = Read-Host '復旧に使うバンドルのパス'
node ol.mjs recover $id $bundle
```

`recover` はローカルの `main` と `cloud` を復旧します。次の編集前に pull し、復旧時点と現在の共有版を比較してください。

## 7. 管理ツールとスキルの保守

| 目的 | 操作 |
|---|---|
| olcli と Node.js 依存のみ再導入 | `apm run olcli-install`。初回セットアップと同様に `npm.cmd ci` で `node_modules` を再構築 |
| Agent のルールを変更 | [指示の原本](.apm/instructions/workspace.instructions.md) を編集し、`apm compile` で [AGENTS.md](AGENTS.md) を生成 |
| `$overleaf` を変更 | [スキルの原本](.apm/skills/overleaf/SKILL.md) を編集し、`apm install` で `.agents/skills/` に展開 |
| 整合性と動作を確認 | `apm audit --ci` と `npm.cmd test`。同期・復元テストは一時 Git と模擬クライアントを使う |

スキルは [aloth/olcli の SKILL.md](https://github.com/aloth/olcli/blob/v1.4.0/SKILL.md) を本プロジェクト向けに調整しています。原本と生成結果、ロックファイルの差分を一緒に確認し、管理用 Git にコミットします。原稿の同期には `node ol.mjs` を使い、直接の `olcli sync` や `git push` でこのリポジトリの競合確認を迂回しないでください。
