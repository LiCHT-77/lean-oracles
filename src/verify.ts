import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { read } from './project.js'
import { type Metadata, record } from './protocol.js'

function lines(path: string): Record<string, unknown>[] {
  if (!existsSync(path)) return []
  return read(path)
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const row: unknown = JSON.parse(line)
      if (!record(row)) throw Error('Invalid Oracles evidence in ' + path)
      return row
    })
}

/** Combine Oracles' registrations with successful model/check calls from this run. */
export function verify(dir: string, digest: string, rows: Metadata[], config?: string) {
  const require = createRequire(join(process.cwd(), 'package.json'))
  const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs')
  const out = mkdtempSync(join(dir, '.lake', 'verify-'))
  const manifest = join(out, 'manifest.jsonl')
  const witness = join(out, 'checked.jsonl')
  try {
    const args = [vitest, 'run', ...(config ? ['--config', config] : [])]
    const result = spawnSync(process.execPath, args, {
      stdio: 'inherit',
      env: { ...process.env, ORACLE_MANIFEST: manifest, ORACLES_LEAN_WITNESS: witness },
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw Error('Vitest failed')
    const registrations = lines(manifest)
    const exercised = lines(witness)
    const missing = rows.filter(
      ({ law }) =>
        !registrations.some((r) => r.id === law.id && r.authority === law.authority) ||
        !exercised.some((r) => r.id === law.id && r.source === digest),
    )
    if (missing.length) {
      throw Error(
        'No matching Oracles registration and passing Lean check for: ' +
          missing.map((row) => row.law.id).join(', ') +
          '. Register each id with oracleProperty using the generated law, model and check, then add a history that runs it.',
      )
    }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}
