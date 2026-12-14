import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalog, decode, encode, events } from '../dist/protocol.js'
import { render, verifyFile } from '../dist/project.js'

const row = {
  mode: 'single',
  checkpoint: 'answer',
  law: { id: 'sample.id', statement: 'A useful observation.', authority: '§1', limits: 'One call.' },
}

test('valid JSON including safe integers, Unicode and null prototypes round-trips', () => {
  const o = Object.assign(Object.create(null), { a: 4 })
  const data = [null, true, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 'a\n🍎', o, o]
  assert.deepEqual(JSON.parse(encode(data)), [...data.slice(0, 5), { a: 4 }, { a: 4 }])
})

test('rejects JSON erasure and numeric rounding at a named path', () => {
  const cycle = {}
  cycle.self = cycle
  const getter = Object.defineProperty({}, 'getter', {
    get() {
      throw Error('called')
    },
    enumerable: true,
  })
  const getterJSON = Object.defineProperty({}, 'toJSON', {
    get() {
      throw Error('called')
    },
  })
  const proxy = new Proxy(
    {},
    {
      getPrototypeOf() {
        throw Error('called')
      },
    },
  )
  const hidden = Object.defineProperty({}, 'hidden', { value: 0 })
  const cases = [
    NaN,
    Infinity,
    -0,
    2 ** 53,
    0.5,
    new Date(),
    new Set(),
    new Map(),
    undefined,
    () => 1,
    1n,
    Symbol(),
    cycle,
    getter,
    hidden,
    getterJSON,
    proxy,
    [1, , 3],
    { [Symbol()]: 1 },
    '\udc00',
    { toJSON: () => 4 },
  ]
  for (const x of cases) assert.throws(() => encode({ plan: x }), /\$\.plan/)
})

test('rejects invalid catalogs, blank authority, duplicate ids and reserved reach', () => {
  assert.deepEqual(catalog([row]), [row])
  assert.equal(catalog([{ ...row, law: { ...row.law, id: '在庫 引当' } }])[0].law.id, '在庫 引当')
  assert.throws(() => catalog([]), /No laws/)
  assert.throws(() => catalog([row, row]), /Duplicate/)
  assert.throws(() => catalog([{ ...row, law: { ...row.law, id: 'a\nb' } }]), /Invalid law id/)
  for (const field of ['authority', 'statement', 'limits']) {
    assert.throws(() => catalog([{ ...row, law: { ...row.law, [field]: ' ' } }]), /nonempty/)
  }
  assert.throws(() => catalog([{ ...row, checkpoint: 'reach' }]), /reserved/)
  assert.throws(() => events([{ checkpoint: 'reach', value: 1 }]), /reserved/)
  assert.throws(() => events([{ checkpoint: 'x' }]), /invalid trace/)
})

test('wire failures are infrastructure errors, never law verdicts', () => {
  assert.throws(() => decode('{"source":"stale","value":true}', 'a'), /Stale Lean executable/)
  assert.throws(() => decode('{"source":"a","error":"bad plan"}', 'a'), /Lean: bad plan/)
  assert.throws(() => decode('{"source":"a"}', 'a'), /Malformed/)
  assert.throws(() => decode('{"source":"a","value":9007199254740992}', 'a'), /safe integer/)
  assert.equal(decode('{"source":"a","value":false}', 'a'), false)
})

test('generated output is deterministic, check is read-only and unrelated files survive', (t) => {
  const dir = mkdtempSync(join(process.cwd(), '.integration-file-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'laws.generated.ts')
  verifyFile(dir, 'abc', [row], true)
  assert.equal(readFileSync(file, 'utf8'), render('abc', [row]))
  assert.throws(() => verifyFile(dir, 'def', [row]), /stale/)
  assert.equal(readFileSync(file, 'utf8'), render('abc', [row]))
  writeFileSync(file, 'my file\n')
  assert.throws(() => verifyFile(dir, 'abc', [row], true), /Refusing/)
  assert.equal(readFileSync(file, 'utf8'), 'my file\n')
})
