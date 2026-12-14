---
name: lean-oracles
description: Lean 4 を正本にした law の開発手順です。段階の順序と通過条件、変更の種類別の入口、報告の区別を扱います。lean-oracles を使う開発、既存の oracleProperty の Lean 化、仕様変更、反例の再現、証明と生成物のずれ、未実行の law、oracle-gaps の調査で使用してください。Use for the development process of proof-backed TanStack Oracles laws.
---

# Lean を正本にする Oracles 開発の進め方

law 一件を単位に、段階 1 から 9 を終えてから次の law に移ってください。同時に複数書くと、落ちた検査がどの定式化に対応するか切り分けできません。着手前に lockfile、既存の oracle テスト、Vitest 設定、Lean プロジェクトの場所、契約文書を読みます。既存の `lean-oracles/` は再初期化せず、別名には `--dir <path>` を渡します。

| 段階 | 作業 | 次に進む条件 |
| --- | --- | --- |
| 1 契約 | 合法な入力と履歴、観測点、許される結果、仕様外の事柄を確定する | 各項目に契約の参照節がある |
| 2 定式化 | `Laws.lean` に `id`、`statement`、`authority`、`limits`、`holds`、独立した `model`、`correct` を書く | 境界値の合法例と拒否する観測例の両方で確認した |
| 3 生成 | `lean-oracles generate` | 生成物の差分を Lean の差分と並べて確認した |
| 4 登録 | `oracleProperty` に `id`、`law`、`model`、`check`、`owns`、履歴、`calibrations` を書く | 判定と期待値を TypeScript に書いていない |
| 5 型検査 | 利用側の TypeScript を型検査する | 生成モジュールと計画型が通る |
| 6 検査 | `lean-oracles verify` | 各 law に登録と通過した Lean 判定がある |
| 7 校正 | 意図した故障を起こす履歴で `calibrations` の違反を確認する | 到達記録や例外ではなく law 違反として検出した |
| 8 変異検査 | `oracle-gaps --package . --source <path> --seed 734` | baseline、`provisional`、各変異の判定を確認した |
| 9 報告 | 証明した関係、実行した履歴による検査、未検査の範囲を分けて書く | 三つを混ぜていない |

段階 1 から 3 は Lean だけで閉じます。実装の出力やテストの結果を仕様の根拠にしないでください。解釈が割れるときは区別できる最小の例を示します。`holds` を `model` の別名にせず、`correct` で全入力の同値性を証明します。`sorry`、独自公理、`native_decide`、検査の無効化は使えません。登録方法の選択と複数観測点、制約の例は [MoreLaws.lean](references/MoreLaws.lean) にあります。

## 変更の種類別の入口

- 仕様が変わる場合は段階 1 から。契約の更新を先に確定します。
- 実装だけの変更は段階 5 から。承認済みの law と生成物は維持します。
- 既存の `oracleProperty` の Lean 化は段階 2 から。ID、`owns`、履歴、seed、校正を引き継ぎ、TypeScript の期待値を削除します。
- 反例への対応は、契約、Lean 定義、JSON 変換、driver、実装の順に疑ってから。固定履歴にして修正前に赤、修正後に緑を確認し、採用済みの law を弱めて通さないでください。
- CI では生成を先に実行せず、生成物のずれを `check` か `verify` に検出させます。
