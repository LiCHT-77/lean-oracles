import { appendFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  differs,
  pass,
  violation,
  type Observation,
  type OracleLaw,
  type Verdict,
} from '@tanstack/oracles'
import { executable, fingerprint, verifyFile } from './project.js'
import { assertData, catalog, events, type Metadata } from './protocol.js'
import { call } from './transport.js'

export { closeLeanModels } from './transport.js'
export type { Metadata } from './protocol.js'

export type Prediction =
  | { readonly mode: 'exact'; readonly trace: readonly Observation[] }
  | { readonly mode: 'constraint'; readonly summary: unknown }

export interface Binding<Row extends Metadata = Metadata> {
  readonly id: Row['law']['id']
  readonly law: Readonly<OracleLaw>
  readonly checkpoint: Row['checkpoint']
  readonly model: (plan: unknown) => Prediction
  readonly check: (plan: unknown, observations: readonly Observation[], expected: Prediction) => Verdict
}

export type Bindings<Rows extends readonly Metadata[]> = {
  readonly [Row in Rows[number] as Row['law']['id']]: Binding<Row>
}

function compare(id: string, seen: readonly Observation[], owed: readonly Observation[]): Verdict {
  for (let i = 0; i < Math.max(seen.length, owed.length); i++) {
    const actual = seen[i]
    const expected = owed[i]
    if (!actual || !expected || actual.checkpoint !== expected.checkpoint) {
      const kind = !actual ? 'missing checkpoint' : !expected ? 'extra checkpoint' : 'wrong checkpoint'
      return violation(actual?.checkpoint ?? expected!.checkpoint, kind + ' at index ' + i, id, {
        actual,
        expected,
      })
    }
    const mismatch = differs(
      actual.checkpoint,
      id,
      actual.value,
      expected.value,
      'wrong value at index ' + i,
    )
    if (mismatch) return mismatch
  }
  return pass
}

function binding(file: string, digest: string, row: Metadata): Binding {
  const { id, statement, authority, limits } = row.law
  const run = (request: object) => {
    try {
      return call(file, digest, { id, ...request })
    } catch (cause) {
      throw Error(id + ': ' + (cause instanceof Error ? cause.message : String(cause)), { cause })
    }
  }
  const predict = (plan: unknown): Prediction => {
    const prediction = run({ op: 'model', plan })
    if (row.mode === 'constraint') return { mode: 'constraint', summary: prediction }
    const trace = events(prediction)
    if (row.mode === 'single' && (trace.length !== 1 || trace[0]?.checkpoint !== row.checkpoint)) {
      throw Error(id + ': Lean model disagrees with its declared checkpoint')
    }
    return { mode: 'exact', trace }
  }
  const judge: Binding['check'] = (plan, observations, expected) => {
    // Oracles consumes reach records separately. Every other observation is significant.
    const trace = observations.filter((item) => item.checkpoint !== 'reach')
    if (expected.mode === 'exact' && row.mode !== 'constraint') return compare(id, trace, expected.trace)
    if (expected.mode !== 'constraint' || row.mode !== 'constraint')
      throw Error(id + ': prediction mode mismatch')
    try {
      assertData(trace)
    } catch (error) {
      return violation(row.checkpoint, 'invalid observation data: ' + String(error), id)
    }
    const accepted = run({ op: 'judge', plan, trace })
    if (typeof accepted !== 'boolean') throw Error(id + ': malformed Lean verdict')
    return accepted
      ? pass
      : violation(row.checkpoint, 'Lean constraint rejected the trace', id, {
          actual: trace,
          expected: expected.summary,
        })
  }
  // In verify mode require a successful check of an actual model prediction.
  const witness = process.env.ORACLES_LEAN_WITNESS
  const predictions = new WeakSet<Prediction>()
  let recorded = false
  const model = (plan: unknown) => {
    const answer = predict(plan)
    if (witness && !recorded) predictions.add(answer)
    return answer
  }
  const check: Binding['check'] = (plan, observations, expected) => {
    const verdict = judge(plan, observations, expected)
    if (witness && !recorded && verdict.kind === 'pass' && predictions.has(expected)) {
      appendFileSync(witness, JSON.stringify({ source: digest, id }) + '\n')
      recorded = true
    }
    return verdict
  }
  return Object.freeze({
    id,
    law: Object.freeze({ statement, authority, limits }),
    checkpoint: row.checkpoint,
    model,
    check,
  })
}

/** Generated modules call this once at collection. A stale build fails before registration. */
export function bindLaws<const Rows extends readonly Metadata[]>(
  moduleUrl: string,
  source: string,
  rows: Rows,
): Bindings<Rows> {
  const dir = dirname(fileURLToPath(moduleUrl))
  if (fingerprint(dir) !== source) throw Error('Lean sources changed. Run lean-oracles generate.')
  verifyFile(dir, source, rows)
  const file = executable(dir)
  if (!existsSync(file)) throw Error('Missing Lean executable. Run lean-oracles check.')
  const actual = catalog(call(file, source, { op: 'list' }))
  if (JSON.stringify(actual) !== JSON.stringify(rows))
    throw Error('Generated law metadata differs from Lean')
  const result = Object.create(null)
  for (const row of actual) result[row.law.id] = binding(file, source, row)
  return Object.freeze(result) as Bindings<Rows>
}
