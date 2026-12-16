---
name: lean-oracles
description: lean-oracles に law を 1 件追加する手順です。Lean での定義、generate、oracleProperty への登録、verify を扱います。law の追加、既存の oracleProperty の Lean 化、生成物のずれ、未実行の law の対応で使用してください。Use to add a proof-backed law to a lean-oracles project.
---

# law を追加する

law は 1 件ずつ追加します。まとめて書くと、落ちた検査がどの定義に対応するか分かりません。既定のディレクトリは `lean-oracles/` で、別名には各コマンドに `--dir <path>` を渡します。

## 1. Lean に定義する

`lean-oracles/` の下の好きなファイルに書き、`@[oracle]` を付けて公開します。`lean-oracles/Channel/Status.lean` はモジュール `Channel.Status` になり、プロジェクト内の `.lean` ファイルはすべてビルドされます。新しいファイルを足したら `generate` を実行し、`lakefile.toml` と import を更新します。

```lean
import LeanOracles

open Lean LeanOracles

namespace Quota

structure Request where
  requested : Nat
  available : Nat
  deriving FromJson, ToJson

@[oracle "grant"]
def grant : Law Request Nat where
  id := "quota.grant"
  statement := "For every request, grant the largest count within both request and availability."
  authority := "Design decision of this example"
  limits := "Natural numbers in the JSON safe-integer range. No concurrent reservations."
  holds := fun p n =>
    n ≤ p.requested ∧ n ≤ p.available ∧ (n = p.requested ∨ n = p.available)
  model := fun p => min p.requested p.available
  correct := by
    intro p n
    omega

end Quota
```

- `holds` は結果に課す条件、`model` は参照実装です。`holds` を `model` の別名にせず、`correct` で全入力の同値性を証明します。
- `authority` は law の根拠を示します。空文字列、ID の重複、空のカタログは `generate` がエラーにします。
- `sorry`、独自公理、`native_decide` は使えません。`generate` が公理依存を検査します。

登録方法は 3 つです。

| 登録 | 型 | 実行時の判定 |
| --- | --- | --- |
| `@[oracle "grant"]` | `Law P A` | 指定の観測点が 1 回だけ現れ、値が `model` と一致する |
| `@[oracle]` | `Law P (List (Event A))` | 観測点の名前、順序、個数、値を比較し、最初の相違を報告する |
| `@[oracle "size"]` | `Constraint P S A` | `accepts` で判定し、複数の正解を許す |

trace と constraint の実例は [MoreLaws.lean](references/MoreLaws.lean) にあります。

## 2. 生成する

```sh
npx --no -- lean-oracles generate
```

`laws.generated.ts` に ID、観測点、`law`、`model`、`check` が入ります。差分を Lean の差分と並べて確認します。`eval` で 1 件の計画を試せます。

```sh
printf '%s' '{"requested":8,"available":3}' | npx --no -- lean-oracles eval quota.grant
```

## 3. Oracles に登録する

`lean-oracles/*.oracle.test.ts` に `oracleProperty` を書きます。

```ts
const quota = laws['quota.grant']

oracleProperty({
  id: quota.id,
  law: quota.law,
  owns: ['lean-oracles/quota.ts#grant'],
  histories: { arbitrary: inputs, runs: 60, fixedSeeds: [734], fixed: [{ name: 'empty stock', history: { requested: 1, available: 0 } }] },
  model: quota.model,
  driver({ requested, available }: Plan, observe) {
    observe(quota.checkpoint, grant(requested, available))
  },
  check: quota.check,
  calibrations: [/* 意図した故障を起こす履歴 */],
})
```

- 期待値と判定を TypeScript に書かないでください。`model` と `check` は生成物のものを使います。
- `owns` は gap 検査が静的に読めるよう、文字列リテラルの配列にします。
- driver は計画を変更しません。`observe('reach', ...)` は状態記録専用で、比較対象から除外されます。
- `calibrations` では、到達記録や例外ではなく law 違反として検出されることを確認します。

## 4. 検査する

```sh
npx --no -- lean-oracles verify
npx --no -- oracle-gaps --package . --source lean-oracles/quota.ts --seed 734
```

`verify` は `check`（Lean の再ビルドと生成物の照合）に続いて `vitest run` を実行し、各 law に登録と通過した Lean 判定があることを要求します。専用の Vitest 設定は `verify --config <file>` で指定します。CI では `generate` を先に実行せず、ずれを `check` か `verify` に検出させます。

## 変更の種類別の入口

- 仕様が変わる場合は手順 1 に戻ります。
- 実装だけの変更は手順 4 だけ。承認済みの law と生成物は維持します。
- 既存の `oracleProperty` の Lean 化は手順 1 から。ID、`owns`、履歴、seed、校正を引き継ぎ、TypeScript の期待値を削除します。
- 反例が出たら、契約、Lean 定義、JSON 変換、driver、実装の順に疑います。固定履歴にして修正前に赤、修正後に緑を確認します。採用済みの law を弱めて通さないでください。

報告では、証明した関係、実行した履歴による検査、未検査の範囲を分けて書きます。
