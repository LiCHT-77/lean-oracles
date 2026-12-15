# lean-oracles

Lean 4 に law を定義して証明し、同じ定義から生成したモデルで TypeScript の実装を検査する、TanStack Oracles 向けの非公式 npm パッケージです。

たとえば、在庫が 3 個のときに 8 個を要求すると何個を払い出せるかを扱います。仕様を「要求数と在庫数の両方を超えない最大の数」と定め、Lean で `min` による計算がその仕様と同値であることを全自然数について証明します。実装が 8 を返すと、Oracles の反例には law の ID、根拠、履歴、期待値 3 と実測値 8 が残ります。TypeScript に払い出しの期待値を計算する式を書く必要はありません。

| 場所 | 役割 |
| --- | --- |
| `Laws.lean` と関連モジュール | 仕様の唯一の編集元です。識別子、説明、根拠、限界、命題、モデル、証明を定義します。 |
| `laws.generated.ts` | Lean をコンパイルして得たカタログから生成します。ID と単一観測点はリテラル型になります。 |
| `*.oracle.test.ts` | どの履歴を発生させ、実装のどこを観測するかを定義します。 |
| `@tanstack/oracles` | `oracleProperty` で登録し、履歴の実行、縮小、到達確認、校正、再実行、変異検査を担います。 |

## 配布物を使った実行

バージョン 0.1.0 は Node.js 22.13 以上の ESM プロジェクト向けです。検証には Node.js 24、TypeScript 5.9.3、`@tanstack/oracles` 0.0.7、Vitest 4.1.12、fast-check 4.11.0、Lean 4.36.0 を使いました。Lean と Lake は外部ツールです。[elan](https://github.com/leanprover/elan) を利用する場合、生成したプロジェクトの `lean-toolchain` がバージョンを指定します。パッケージに Lean のバイナリやインストール時スクリプトは含まれません。

次のコマンドは npm プロジェクトのルートで動作します。既存の Oracles プロジェクトでは互換性のある依存関係をそのまま使えます。

```sh
npm install -D lean-oracles @tanstack/oracles@0.0.7 fast-check@4.11.0 vitest@4.1.12
npx --no -- lean-oracles init --example
npx --no -- lean-oracles generate
npx --no -- lean-oracles verify
printf '%s' '{"requested":8,"available":3}' | npx --no -- lean-oracles eval quota.grant
npx --no -- oracle-gaps --package . --source lean-oracles/quota.ts --seed 734 --contexts 1
```

`eval` の出力は `[{"checkpoint":"grant","value":3}]` です。サンプルの登録ファイルは `lean-oracles/quota.oracle.test.ts` です。既存の Vitest 設定が検査ファイルを限定している場合は、その対象にファイルを含めます。型検査には NodeNext または Bundler のモジュール解決と `@types/node` を使います。

### CLI

すべてのコマンドで `--dir <path>` を指定できます。既定は `lean-oracles` です。

| コマンド | 内容 |
| --- | --- |
| `init` | 空のカタログと専用の Lake プロジェクトを作成します。既存の空でないディレクトリには書き込みません。 |
| `init --example` | 契約文書、払い出しの law、サンプル実装、固定履歴、生成履歴、校正付きテストを作成します。 |
| `generate` | 証明を検査してネイティブ実行ファイルをビルドし、生成モジュールを更新します。空カタログ、重複 ID、空の根拠などはエラーになります。 |
| `check` | Lean を再ビルドし、追跡中の生成モジュールと照合します。生成モジュールは書き換えません。 |
| `verify [--config file]` | `check` に続いてローカルの `vitest run` を実行します。該当する Oracles 登録と、各 law のモデルを使って通過した判定の両方を要求します。 |
| `eval <id>` | ビルド済みモデルに標準入力から JSON の計画を 1 件渡します。制約型では判定用の要約を返します。 |

## law の作り方

### 1. 契約とモデルを Lean で結び付けます

次は `init --example` で作成する `Laws.lean` です。`holds` は結果に課す条件を表し、`correct` は条件を満たす結果が参照モデルの出力と一致することを双方向に証明します。

```lean
import LeanOracles

open Lean LeanOracles

structure Request where
  requested : Nat
  available : Nat
  deriving FromJson, ToJson

/-- The greatest feasible grant is unique. -/
def grant : Law Request Nat where
  id := "quota.grant"
  statement := "For every request, grant the largest count within both request and availability."
  authority := "Contract.md §1"
  limits := "Natural numbers in the JSON safe-integer range. No concurrent reservations."
  holds := fun p n =>
    n ≤ p.requested ∧ n ≤ p.available ∧ (n = p.requested ∨ n = p.available)
  model := fun p => min p.requested p.available
  correct := by
    intro p n
    omega

def laws : List Entry := [.single "grant" grant]
```

| 登録方法 | 証明の対象と実行時の判定 |
| --- | --- |
| `.single "grant" grant` | `Law P A` で一意の結果を扱います。指定した観測点が 1 回だけ現れ、値が一致することを検査します。 |
| `.trace audit` | `Law P (List (Event A))` を使います。観測点ごとに名前、順序、個数、値を比較し、最初の相違を報告します。 |
| `.constraint "size" selection` | `Constraint P S A` を使います。`holds p trace ↔ accepts (model p) trace = true` を証明し、Lean が複数の正解を許す観測列を判定します。 |

複数の観測点と制約の実例は [MoreLaws.lean](skills/lean-oracles/references/MoreLaws.lean) にあります。制約の例では上限 6 に対して 3 と 6 のどちらも許します。7 や観測点の欠落は拒否します。制約型の `check` では JS 側で復元した要約を信用せず、元の計画から Lean 側で要約を再計算します。

### 2. 生成した law を Oracles に登録します

`lean-oracles generate` が変換するのは接続コードとメタデータです。実際のモデルは Lean で実行します。以下はサンプルの登録コードです。

```ts
import { oracleProperty } from '@tanstack/oracles'
import fc from 'fast-check'
import { laws } from './laws.generated.js'
import { grant } from './quota.js'

const quota = laws['quota.grant']
const count = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER })

const inputs = fc.record({ requested: count, available: count })
type Plan = ReturnType<typeof inputs.generate>['value']

oracleProperty({
  id: quota.id,
  law: quota.law,
  owns: ['lean-oracles/quota.ts#grant'],
  histories: {
    arbitrary: inputs,
    runs: 60,
    fixedSeeds: [734],
    states: ['shortage'],
    constructed: [
      { name: 'short supply', enters: ['shortage'], build: () => ({ requested: 8, available: 3 }) },
    ],
    fixed: [
      { name: 'empty stock', history: { requested: 1, available: 0 } },
      { name: 'surplus', history: { requested: 2, available: 5 } },
      { name: 'equal counts', history: { requested: 4, available: 4 } },
    ],
  },
  model: quota.model,
  driver({ requested, available }: Plan, observe) {
    if (requested > available) observe('reach', 'shortage')
    let result: unknown
    try {
      result = grant(requested, available)
    } catch (error) {
      result = { error: String(error) }
    }
    observe(quota.checkpoint, result)
  },
  check: quota.check,
  calibrations: [
    {
      name: 'grant despite empty stock',
      law: quota.id,
      history: { fixed: 'empty stock' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === quota.checkpoint ? { ...o, value: 1 } : o)),
    },
  ],
})
```

`owns` は gap 検査が静的に読める文字列リテラル配列にします。`reach` は Oracles の状態記録専用で、比較対象の観測列からだけ除外します。履歴と実行計画が違う場合は Oracles の `resolve` を使います。driver が計画を変更しないようにします。判定に使う計画の型は Lean の `FromJson` と `ToJson` の往復で実行時に確認されます。任意の Lean 型から TypeScript の入力型を自動導出する機能はありません。

### 3. 変更を検査します

- 仕様変更では、契約に沿って Lean の命題、モデル、証明を更新し、`generate`、型検査、`verify` の順に確認します。既存の oracle を移行する場合は ID、検証対象、履歴、校正を引き継ぎます。
- 実装だけの変更では、承認済みの law と生成物を維持して `verify` を実行します。失敗時は Oracles が出す `Replay` または `Rerun` 行で再現できます。発見した反例は固定履歴として保持できます。
- `oracle-gaps` の終了コード 0 は検査の完了を示します。結果の `provisional`、baseline、各変異の判定も確認します。サンプルの `>` から `>=` への変異は同数の場合にしか分岐が変わらず、どちらの枝でも同じ自然数を返します。ソース版の `tests/Boundary.lean` で同値性を証明しています。Oracles の gap 表示はそのまま残ります。

### CI と変更管理

利用側での npm scripts の例です。専用の Vitest 設定を使う場合は `verify --config vitest.oracle.config.ts` のように指定します。

```json
{
  "scripts": {
    "laws:generate": "lean-oracles generate",
    "laws:check": "lean-oracles check",
    "laws:verify": "lean-oracles verify",
    "laws:gaps": "oracle-gaps --package . --source lean-oracles/quota.ts --seed 734"
  }
}
```

`Laws.lean`、関連モジュール、`laws.generated.ts`、テスト、SDK ファイルはバージョン管理の対象です。`.lake/` と `OracleSource.lean` はローカルで再作成します。CI では `npm ci` の後に `npm run laws:verify` を実行します。先に `generate` を実行すると生成漏れを隠すため、CI では生成モジュールを更新しません。自動整形の対象から `**/laws.generated.ts` を除外します。

`verify` は今回の Vitest 実行で Oracles が記録した ID と authority、同一ソースに対応するモデルと判定の通過を照合します。別の既存 oracle と共存できます。各 law につき最低 1 回の通過を確認します。履歴の網羅性や、テスト自体が適切な観測を行うことまでは保証しません。

## 検証範囲と運用上の制約

- **証明の範囲**　Lean の型の上で述語と計算の一致を証明します。自然言語の契約を正しく形式化したか、JSON コーデックが意味を保つか、実装が全入力で仕様に従うかは別の検証対象です。TypeScript の検査対象は Oracles が実際に実行した履歴です。
- **証明の検査**　警告をエラーとして扱い、`Lean.collectAxioms` で `laws` が推移的に依存する公理を調べます。許可するのは `propext`、`Classical.choice`、`Quot.sound` の 3 つです。`sorry`、独自公理、`native_decide` などによる追加の公理依存を拒否します。信用できるプロジェクトを対象とし、任意の Lean コードを隔離する仕組みはありません。
- **同期の確認**　CLI はプロジェクト内の Lean ソースと SDK 設定について、相対パスと改行を正規化した内容から SHA-256 を計算します。生成モジュールの読込時と実行ファイルの応答で照合します。長時間動くホストで再読込する場合は `closeLeanModels()` で接続を解放できます。
- **JSON の境界**　文字列、真偽値、null、負のゼロを除く安全な整数、密な配列、通常のオブジェクトを扱います。小数や任意精度整数は契約で文字列などの表現を決めます。計画の余分なフィールドや数値の変換損失は失敗として扱います。通信エラーやモデルの不正な応答は検査環境のエラーとして扱います。
- **実行環境**　Node.js の worker thread からビルド済み Lean プロセスと改行区切りの JSON で通信します。同期の `model` と `check` の呼び出し間でプロセスを再利用します。通信は 1 方向につき最大 8 MiB、ネストは最大 128 階層、1 要求の時間制限は 15 秒です。ブラウザ実行には対応していません。生成モジュールは対応する Lean プロジェクトと同じ場所で Vitest から読み込みます。
- **プロジェクト構成**　0.1.0 は標準ライブラリだけを使います。SDK 管理下の `Main.lean`、`LeanOracles.lean`、`lean-toolchain`、`lake-manifest.json` が配布版から変更されている場合は停止します。`lakefile.toml` は CLI がビルドのたびに生成し、プロジェクト直下の `.lean` ファイルとディレクトリをそれぞれモジュールの起点にします。ドメインのモジュールは `Channel/Status.lean` のように `Laws/` の外にも置けます。どれも `Laws.lean` から import します。

## エージェント用スキルとソース版

[lean-oracles](skills/lean-oracles/SKILL.md) は、law を 1 件追加する手順を扱います。npm 配布物にも同梱しています。

ソース版では `npm ci` と `npm run ci` で単体テストと統合テストを実行します。統合テストは毎回 `npm pack` し、別の npm プロジェクトにインストールして、正常系、証明の失敗、古い生成物、未実行の law、再現、変異検査を確認します。`npm pack` で配布用の tgz を作成できます。ライセンスは MIT です。

## 関連資料

- [TanStack Oracles の law と oracleProperty](https://tanstack.com/oracles/latest/docs/reference/writing-an-oracle)
- [TanStack Oracles の gap 検査と再実行](https://tanstack.com/oracles/latest/docs/reference/gap-check-and-replay)
- [Lean の公理と証明の信頼範囲](https://lean-lang.org/doc/reference/latest/Axioms/)
- [Lake のビルドと配布](https://lean-lang.org/doc/reference/latest/Build-Tools-and-Distribution/Lake/)

