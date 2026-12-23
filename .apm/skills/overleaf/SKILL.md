---
name: overleaf
description: Overleaf Manager で LaTeX 原稿を編集、Git と同期、バックアップ、復元するときに使う。Overleaf のコメントや変更履歴の確認、クラウドでのコンパイル、PDF や arXiv 用の .bbl 取得にも対応する。
license: MIT
metadata:
  author: aloth
  source: https://github.com/aloth/olcli/blob/v1.4.0/SKILL.md
  upstream-version: "1.3"
  cli: olcli
  install: apm run olcli-install
---

# Overleaf 原稿の管理

[aloth/olcli のスキル](https://github.com/aloth/olcli/blob/v1.4.0/SKILL.md) を本プロジェクト向けに変更したもの。管理ルートから PowerShell で操作する。ファイル同期には Git の履歴とクラウドの状態を照合する `ol.mjs` を使う。直接の olcli pull / push / sync や Git リモート経由の操作は、この履歴と連動しない。

## 対象の特定

- オンライン操作では `node ol.mjs list` で名前と ID を照合し、プロジェクト URL 末尾の 24 桁の英数字（16 進数）を `$id` に設定する。同名候補があれば ID で区別する。直前に使ったプロジェクトの自動選択に頼らない。
- ローカルの CLI とライブラリは `apm run olcli-check` で確認し、依存が未導入なら `apm run olcli-install` で復元する。認証切れなら `npm.cmd run ol -- auth --browser` で本人のログインを待つ。Cookie をチャットや引数に貼らない。
- ローカルの履歴参照、バックアップ、復元にログインは不要。各操作の終了コードを確認し、失敗したまま後続の書き込みへ進まない。

## 取り込みと編集

1. 既存原稿は `git -C projects/$id status --short --branch --ignored` で作業中の変更を確認する。未保存の作業や生成物があれば勝手に破棄しない。
2. `node ol.mjs pull $id` で初回取り込みまたは更新する。全件の取得を依頼された場合は `node ol.mjs pull --all`。双方で変更があると cloud のみが進む。`git -C projects/$id diff main cloud` で比較し、変更の意図が明確なら main で `git -C projects/$id merge cloud` して競合を解消する。判断できない箇所はユーザーに示す。
3. `projects/$id/` の main で必要な原稿だけを編集する。既存の PDF、図版、文献やスタイルを保持する。対象パスを明示して git add し、`git -C projects/$id diff --cached` を確認して原稿側でコミットする。作業前からある別の変更を混ぜない。

## クラウドへ反映

- `git -C projects/$id diff cloud main` と `node ol.mjs push $id` で反映予定を確認する。後者は読み取り専用のプレビュー。未送信の過去のコミットも対象に含むため、依頼外の差分があれば送信を止める。
- 反映が依頼範囲なら `node ol.mjs backup $id` の成功後に `node ol.mjs push $id --apply`。削除や改名は対象が明示されている場合だけ `--allow-delete` を追加する。コメントや変更履歴への影響に注意する。
- 送信後は再取得による一致確認の結果を報告する。失敗時には一部だけ反映されている可能性がある。pull で再取得して比較し、強制上書きや無条件の再送を避ける。

## 復元

- `git -C projects/$id log --oneline --graph --all` から復元元を選び、ハッシュを `$rev` とする。`node ol.mjs restore $id $rev` で差分を確認する。復元する場合は backup 後に `node ol.mjs restore $id $rev --apply`。履歴を残して原稿全体を新しいローカルコミットに戻す。クラウドへの反映は別途、上記の手順で行う。
- 作業フォルダが失われた場合は、対象 ID の信頼できるバンドルのパスを `$bundle` に設定し、`node ol.mjs recover $id $bundle` で main と cloud を復旧する。既存の作業フォルダを消さない。Git の保存対象は取得時点のファイルであり、コメント、権限、Overleaf 側の過去の編集履歴は含まない。

## ローカルでの PDF レビュー

共有前の確認は `apm run preview`（保存済みの作業内容）または `apm run diff`（最後に同期した cloud との本文差分）。複数原稿は番号で選ぶ。非対話実行は `node review.mjs diff --project $id --viewer none`。preview も同様。ルート文書を明示するには `--root main.tex` を付ける。信頼できる原稿を TeX Live でコンパイルする。原稿と Overleaf は変更しない。

出力は `artifacts/<ID>/preview.pdf` と `diff.pdf`。既定は Chrome。図版・参考文献などは Git の差分も確認する。ビルド失敗時は以前の PDF が残り得るため、最新として扱わない。

## コメント・履歴・コンパイル

必要なコマンドだけを使う。クラウドでのコンパイルにはローカルの未送信変更は含まれない。コンパイルのためだけに未依頼の変更を送信しない。出力は原稿の外に置き、既存の成果物が必要なら別名を使う。

```powershell
npm.cmd run ol -- comments list $id --status open --context 2
npm.cmd run ol -- project history $id
npm.cmd run ol -- project outline $id
npm.cmd run ol -- compile $id --json
New-Item -ItemType Directory -Force artifacts
npm.cmd run ol -- pdf $id -o "artifacts/$id.pdf"
npm.cmd run ol -- output --list --project $id
npm.cmd run ol -- output bbl --project $id -o "artifacts/$id.bbl"
```

ルート文書を指定する場合は compile、pdf、output に `-r` と原稿内の相対パスを付ける。arXiv 用の準備では、対象の TeX、図版、スタイルと、同じ版から生成した .bbl を必要に応じて揃える。コメント投稿や解決は依頼された場合だけ行う。
