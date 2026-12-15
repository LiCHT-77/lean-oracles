import { types } from 'node:util'
import type { OracleLaw, Observation } from '@tanstack/oracles'

export type Metadata = {
  law: OracleLaw & { id: string }
} & ({ mode: 'single' | 'constraint'; checkpoint: string } | { mode: 'trace'; checkpoint: null })

export const MAX_BYTES = 8 * 1024 * 1024
export const TIMEOUT_MS = 15_000

export function record(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

function nonblank(x: unknown): x is string {
  return typeof x === 'string' && x.trim().length > 0
}

function checkpoint(x: unknown): x is string {
  return nonblank(x) && x !== 'reach'
}

export function catalog(value: unknown): Metadata[] {
  if (!Array.isArray(value) || !value.length) throw Error('No laws registered. Mark a Law or Constraint with @[oracle].')
  const ids = new Set<string>()
  for (const row of value) {
    if (!record(row) || !record(row.law)) throw Error('Malformed Lean catalog')
    const { id, statement, authority, limits } = row.law
    if (!nonblank(id) || id !== id.trim() || /[\u0000-\u001f\u007f]/u.test(id)) {
      throw Error('Invalid law id: ' + JSON.stringify(id))
    }
    if (ids.has(id)) throw Error('Duplicate law id: ' + id)
    ids.add(id)
    if (![statement, authority, limits].every(nonblank)) {
      throw Error(id + ': statement, authority and limits must be nonempty')
    }
    if (
      row.mode === 'trace'
        ? row.checkpoint !== null
        : (row.mode !== 'single' && row.mode !== 'constraint') || !checkpoint(row.checkpoint)
    ) {
      throw Error(id + ': invalid mode or checkpoint (reach is reserved)')
    }
  }
  return value as Metadata[]
}

export function events(value: unknown): Observation[] {
  if (
    !Array.isArray(value) ||
    !value.every((x) => record(x) && checkpoint(x.checkpoint) && Object.hasOwn(x, 'value'))
  ) {
    throw Error('Lean returned an invalid trace (reach is reserved for Oracles)')
  }
  return value
}

/** Reject data that JSON.stringify would silently drop, coerce or round. */
export function assertData(value: unknown, path = '$', parents = new Set<object>()): void {
  const invalid = (reason: string): never => {
    throw TypeError(path + ': ' + reason)
  }
  if (value === null || typeof value === 'boolean') return
  if (typeof value === 'string') {
    if (/[\uD800-\uDFFF]/u.test(value)) invalid('unpaired surrogate')
    return
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || Object.is(value, -0))
      invalid('expected a safe integer, excluding -0')
    return
  }
  if (typeof value !== 'object') return invalid('expected JSON data')
  if (types.isProxy(value)) invalid('proxy')
  if (parents.has(value)) invalid('cyclic data')
  if (parents.size >= 128) invalid('JSON nesting exceeds 128 levels')
  const array = Array.isArray(value)
  const proto = Object.getPrototypeOf(value)
  if (
    !array &&
    proto !== null &&
    (types.isProxy(proto) ||
      Object.getPrototypeOf(proto) !== null ||
      !Object.hasOwn(proto, 'constructor'))
  )
    invalid('expected a plain object')
  // Do not invoke getters or inherited transformations during validation.
  for (let p: object | null = value; p !== null; p = Object.getPrototypeOf(p)) {
    if (types.isProxy(p)) invalid('proxy prototype')
    const descriptor = Object.getOwnPropertyDescriptor(p, 'toJSON')
    if (descriptor && (!('value' in descriptor) || typeof descriptor.value === 'function'))
      invalid('custom toJSON')
  }
  parents.add(value)
  const keys = Reflect.ownKeys(value)
  if (array && keys.length !== value.length + 1) invalid('sparse array or extra array properties')
  for (const key of keys) {
    if (array && key === 'length') continue
    if (typeof key !== 'string') return invalid('symbol key')
    if (array && (!/^(0|[1-9]\d*)$/.test(key) || +key >= value.length)) invalid('extra array property')
    if (/[\uD800-\uDFFF]/u.test(key)) invalid('unpaired surrogate in key')
    const d = Object.getOwnPropertyDescriptor(value, key)!
    if (!d.enumerable || !('value' in d)) invalid('hidden or accessor property: ' + key)
    assertData(d.value, path + '.' + key, parents)
  }
  parents.delete(value)
}

export function encode(value: unknown): string {
  assertData(value)
  const line = JSON.stringify(value)
  if (Buffer.byteLength(line) > MAX_BYTES) throw Error('Lean request exceeds 8 MiB')
  return line
}

export function decode(line: string, source: string): unknown {
  const response: unknown = JSON.parse(line)
  if (!record(response) || response.source !== source) {
    throw Error('Stale Lean executable. Run lean-oracles check.')
  }
  if (typeof response.error === 'string') throw Error('Lean: ' + response.error)
  if (!Object.hasOwn(response, 'value')) throw Error('Malformed Lean response')
  assertData(response.value)
  return response.value
}
