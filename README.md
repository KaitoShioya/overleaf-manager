# Overleaf Manager

このディレクトリから [olcli](https://github.com/aloth/olcli) 1.4.0 で www.overleaf.com に接続します。Windows PowerShell と Node.js 22 以上、Git を使います。初回インストールと認証が済んでいれば、通常は一覧取得から始めます。

## APM でセットアップ

Node.js 22 以上、npm、Git、[Agent Package Manager](https://microsoft.github.io/apm/) が使える PowerShell で、プロジェクトのルートから実行します。

```powershell
apm run setup
```

このコマンドは `apm install --frozen` でスキルを展開し、`apm compile` で AGENTS.md を生成してから、olcli 本体と管理ツールの依存を導入、検証します。Overleaf の認証や同期は行いません。

| 操作 | コマンド |
|---|---|
| 現在の依存、olcli のバージョン、管理ツールの起動を確認 | `apm run olcli-check` |
| olcli と Node.js 依存のみを再導入して確認 | `apm run olcli-install` |
| スキルと AGENTS.md のみを更新 | `apm install` → `apm compile` |

実行手順は `apm.yml` の `scripts` で管理します。スキルの配布は `apm.lock.yaml`、npm パッケージの固定は `package.json` と `package-lock.json` が担当します。`setup` と `olcli-install` は内部で `npm.cmd ci` を使い、このフォルダの `node_modules` を作り直します。導入済みの環境で確認するだけなら `olcli-check` を使います。

## Codex と APM

このプロジェクトで原稿を扱うときは `$overleaf` を使えます。たとえば「`$overleaf` で対象の原稿を取り込み、クラウドに反映する前に差分を見せて」と依頼できます。

[Agent Package Manager](https://microsoft.github.io/apm/) の対象はこのリポジトリの Codex です。設定は `apm.yml`、展開記録は `apm.lock.yaml` にあります。常時適用するルールと個別作業の手順は下表の原本で変更します。

| 原本 | 生成先 | 更新コマンド |
|---|---|---|
| [.apm/instructions/workspace.instructions.md](.apm/instructions/workspace.instructions.md) | `AGENTS.md` | `apm compile` |
| [.apm/skills/overleaf/SKILL.md](.apm/skills/overleaf/SKILL.md) | `.agents/skills/overleaf/` | `apm install` |

スキルは [aloth/olcli v1.4.0 の SKILL.md](https://github.com/aloth/olcli/blob/v1.4.0/SKILL.md) をもとに、PowerShell とこのリポジトリの Git 同期・復元手順に合わせたローカル版です。上流の更新は olcli のバージョン変更時に差分を確認して取り込みます。

APM 0.40.2 で動作を確認しました。再展開する場合はルートで次の順に実行します。

```powershell
apm install
apm compile
```

生成先のファイルも管理用 Git に含めます。原本を変更したら生成結果とロックファイルの差分も確認し、一緒にコミットしてください。スキルが現在のセッションに表示されない場合は、このディレクトリで新しい Codex セッションを開いてください。

## 原稿を開く

```powershell
node ol.mjs list
$id = '対象の24桁のID'
node ol.mjs pull $id
git -C projects/$id status -sb
git -C projects/$id log --oneline --graph --all
```

ID の代わりにプロジェクト URL も指定できます。`node ol.mjs pull --all` は olcli の一覧に出る全件を対象にします。アーカイブとゴミ箱は対象外です。名前が変わっても保存先は `projects/<ID>/` のままです。

管理用 Git にはツールと説明を保存します。原稿ごとに独立した Git があり、`cloud` は最後に確認したクラウド版、`main` はローカルの編集版です。初回は現在のファイル一式をコミットし、以後の取得では内容が変わった時だけコミットを追加します。同期はコマンド実行時に行います。

## 編集と反映

```powershell
# pull 後に原稿を編集。ファイル名は対象に合わせる
git -C projects/$id diff
git -C projects/$id add -- main.tex
git -C projects/$id diff --cached
git -C projects/$id commit -m "序論を改訂"
git -C projects/$id diff cloud main
node ol.mjs push $id
node ol.mjs backup $id
node ol.mjs push $id --apply
```

`push` だけならクラウドを読み取り、反映予定のファイルを表示します。`--apply` を付けるとコミット済みの変更を送信し、再ダウンロードして Git のツリーと比較します。削除を伴う変更や改名は、対象を確認してから `--apply --allow-delete` を指定します。通常の git push では接続しません。olcli の公開 API で編集可能な文書のテキスト差分を送り、バイナリなどはファイル単位で反映します。

- 未コミットファイルや無視対象の生成物があれば処理を止めます。`git -C projects/$id status --ignored` で確認し、必要なファイルはコミット、生成物は artifacts/ などへ退避してください。
- クラウドが先に進んでいたら再度 pull します。双方に変更があると cloud だけが更新されます。`git -C projects/$id diff main cloud` を確認し、`git -C projects/$id merge cloud` で統合します。競合を解消してコミット後、再度プレビューします。
- 複数ファイルの送信は一括で取り消せません。送信中の同時編集、通信断、検証不一致の場合も pull して両版を比較します。HTTP 429 の場合は間隔を空けて再試行します。
- Overleaf のコメント、変更履歴、権限、設定、空フォルダは Git に保存されません。削除やファイル置換はコメント等に影響し得ます。Windows で表現できないパス、.git、.olauth、.env などを含む原稿、空の原稿は取り込みを止めます。

## 過去版に戻す

```powershell
node ol.mjs pull $id
git -C projects/$id log --oneline --all
$rev = '戻したいコミットのハッシュ'
node ol.mjs backup $id
node ol.mjs restore $id $rev
node ol.mjs restore $id $rev --apply
node ol.mjs push $id
```

復元は指定した時点のファイル一式を新規コミットにします。それまでの履歴も残ります。Overleaf にも戻す場合はプレビュー後に `node ol.mjs push $id --apply` を実行します。復元でファイルが減る場合も削除の指定が必要です。

## 履歴ごとバックアップ・復旧

```powershell
node ol.mjs backup $id
Get-ChildItem "artifacts/$id-*.bundle"
# projects/<ID> が存在しない場合のみ。信頼できる自分のバックアップを選ぶ
node ol.mjs recover $id 'artifacts/ID-日時.bundle'
```

backup はコミット済みのブランチとタグを Git バンドルに保存し、検査します。recover は main と cloud を復旧し、クラウドへは書き込みません。他のブランチやタグは必要に応じてバンドルから git fetch できます。復旧後はまず pull して現状を確認します。原稿を含むバンドルは非公開で管理してください。このフォルダの外にも保管すれば端末やフォルダの喪失に備えられます。OneDrive 同期中は複数の端末で同じ Git を同時操作しないでください。

## Overleaf へのログインと動作確認

```powershell
npm.cmd run ol -- auth --browser
node ol.mjs list
```

以降は必要な操作を選んで実行します。`$id` は一覧にある対象の ID です。

```powershell
npm.cmd run ol -- --help
npm.cmd run ol -- comments list $id
New-Item -ItemType Directory -Force artifacts
npm.cmd run ol -- pdf $id -o "artifacts/$id.pdf"
npm.cmd test
```

Git のコミットには user.name と user.email の設定が必要です。olcli はこのフォルダの node_modules に固定してあります。ブラウザ認証はユーザー設定にセッションを平文保存します。認証が切れたらログインだけやり直します。不要になったら `npm.cmd run ol -- logout` で保存済み認証を解除できます。パスワード、Cookie、.olauth は原稿や管理用 Git に置かないでください。

テストは一時 Git と模擬クライアントを使い、Overleaf に接続しません。
