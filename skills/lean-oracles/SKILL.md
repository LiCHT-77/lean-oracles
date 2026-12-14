---
name: lean-oracles
description: Lean 4 を正本にして TanStack Oracles の law を定義・証明し、TypeScript の実装を検査します。lean-oracles を使う開発、既存の oracleProperty の Lean 化、仕様変更、反例の再現、証明と生成物のずれ、未実行の law、oracle-gaps の調査を扱うときに使用してください。Use for proof-backed TanStack Oracles laws, migration and regression verification.
---

# Lean を正本にする Oracles 開発

## 前提を確認してください

- 対象パッケージの lockfile、既存の oracle テスト、Vitest 設定、Lean プロジェクトの場所、契約と変更範囲を読んでください。既存のパッケージマネージャーを使ってください。
- バージョン 0.1.0 は Node.js 22.13 以上の ESM、@tanstack/oracles 0.0.7、fast-check 4、Vitest 4.1 系、Lean 4.36.0 と Lake を想定します。配布済みのローカル tgz またはリポジトリ内のパッケージを優先してください。npm への公開を仮定しないでください。
- 以降のコマンドは対象の npm パッケージのルートでローカルのバイナリを使います。npm の場合は各コマンドに `npx --no --` を付けてください。既存の `lean-oracles/` は再初期化せず、別名の場合は CLI に `--dir <path>` を渡してください。
- 新規導入時は `lean-oracles init` で空のカタログを作り、最初の law を登録してください。独立したデモが必要な場合に限り空のディレクトリで `lean-oracles init --example` を使ってください。

## 仕様を先に固定してください

1. どの入力・履歴が合法か、どの時点で何を観測するか、許される結果、仕様外の事柄を、契約の該当節または合意済みの決定から確定してください。現行実装やテストの出力を仕様の根拠にしないでください。解釈が割れるときは区別できる最小の例を示し、裏付けのある範囲だけを扱ってください。
2. `Laws.lean` と必要な `Laws/*.lean` に `id`、`statement`、`authority`、`limits`、`holds`、独立した `model`、`correct` を置いてください。既存の ID は再現に使うため維持してください。正解が一つなら `Law P A` と `.single "checkpoint" law`、順序と件数も決まるなら `Law P (List (Event A))` と `.trace law` を使ってください。複数の正解がある場合は `Constraint P S A` と `.constraint "checkpoint" law` を使い、`accepts` の同値性を証明してください。複数点と制約のコンパイル可能な例は [MoreLaws.lean](references/MoreLaws.lean) にあります。
3. カタログの入口はトップレベルの `def laws : List Entry := [...]` です。計画の構造体には `deriving FromJson, ToJson` を付けてください。整数は JS の安全な範囲に収め、負のゼロ、小数、欠落値、余分なキーを避けてください。大きな整数や小数には仕様で定めた文字列表現などを使ってください。
4. `correct` で全入力に対する同値性を証明してください。仕様の述語を期待値の単なる別名にしないでください。証明を通すための sorry、admit、独自公理、native_decide、検査の無効化を使わないでください。境界値を含む合法例と、拒否する観測例の両方で定義を確認してください。
5. `lean-oracles generate` で証明を検査して TypeScript を生成してください。生成された `laws.generated.ts` を直接変更せず、Lean ソースと一緒に差分を確認してください。ビルド用の `OracleSource.lean` と `.lake/` は追跡しません。計画一件は JSON を標準入力から `lean-oracles eval <id>` に渡すと確認できます。

## 実装を観測してください

- `import { oracleProperty } from '@tanstack/oracles'` と生成モジュールの `laws` を使い、`const law = laws['...']` から `id: law.id, law: law.law, model: law.model, check: law.check` を明示して登録してください。`owns` はパッケージ相対の文字列リテラル配列として呼び出しに直接書いてください。判定や期待値を TypeScript に再実装しないでください。
- 既存の履歴、リプレイ用 seed、固定反例、検証点を維持してください。driver の計画型を注釈し、公開 API を呼び、単一結果なら `observe(law.checkpoint, value)` を使ってください。計画は変更せず、実装には必要に応じてコピーを渡してください。例外も契約に沿って観測してください。`reach` は状態の到達記録専用です。
- 意図した故障が確実に発生する固定・構成・列挙履歴を指定し、`calibrations` で `law: law.id` に対する違反を確認してください。到達確認や、実装が例外を投げただけの結果を検出の証拠にしないでください。

## 検証結果を区別してください

- 変更時は型検査と `lean-oracles verify` を実行してください。専用の Vitest 設定には `--config <file>` を使えます。CI では生成を先に行わず、追跡した生成物のずれを検出してください。`check` 単体は証明と生成物を検査し、`verify` はさらに Vitest、登録と通過した Lean 判定の有無を検査します。
- 反例が出たら Oracles が表示した Replay または Rerun 行をそのまま実行し、seed・履歴・観測・期待値を保存してください。契約、Lean 定義、JSON 変換、driver、実装を切り分けてください。実装の欠陥なら固定履歴を追加して修正前後を検証し、採用済みの law を弱めないでください。
- `oracle-gaps --package . --source <path> --seed 734` を実行し、baseline、provisional、検出した変異、残る gap とその理由を報告してください。終了コード 0 でも gap は残り得ます。固有の手順はインストール済みの @tanstack/oracles の skills と docs を参照してください。
- 証明した数学的関係、実行した実装検査、未検査の範囲を別々に明記してください。
