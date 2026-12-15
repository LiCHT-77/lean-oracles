#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { extract, serve } from './explore.js'
import { verify } from './verify.js'
import {
  executable,
  fingerprint,
  managed,
  read,
  root,
  verifyFile,
  writeLakefile,
  writeStamp,
} from './project.js'
import { catalog, decode, encode, MAX_BYTES, TIMEOUT_MS } from './protocol.js'

const usage = `lean-oracles <command> [--dir lean-oracles]

  init [--example]  Create a new isolated Lean project. Never overwrite files.
  generate          Build and audit Lean, then generate laws.generated.ts.
  check             Rebuild Lean and fail if the tracked bindings are stale.
  verify [--config file]  Check, run Vitest and require every law to be exercised.
  eval <id>         Evaluate a plan from JSON stdin using a checked build.
  explore [--port 5173] [--extract-only]  Extract the declaration graph and browse it.
  --version         Print the package version.`

function init(dir: string, example: boolean) {
  if (existsSync(dir) && readdirSync(dir).length) throw Error('Directory is not empty: ' + dir)
  const template = join(root, 'templates', example ? 'example' : '')
  const files = new Map<string, string>([
    ['.gitignore', '.lake/\nOracleSource.lean\n'],
    ['Laws.lean', read(join(template, 'Laws.lean'))],
    ['lakefile.toml', read(join(root, 'lean', 'lakefile.toml'))],
  ])
  for (const file of managed) files.set(file, read(join(root, 'lean', file)))
  if (example) {
    for (const file of ['Contract.md', 'quota.ts', 'quota.oracle.test.ts']) {
      files.set(file, read(join(template, file)))
    }
    // The gap check must be able to read owns as a literal at the call site.
    const path = relative(process.cwd(), dir).split(sep).join('/')
    if (!path || path === '..' || path.startsWith('../') || path.includes('#') || isAbsolute(path)) {
      throw Error('An example needs a subdirectory inside the package without # in its path')
    }
    const test = files.get('quota.oracle.test.ts')!
    files.set(
      'quota.oracle.test.ts',
      test.replace(/["']lean-oracles\/quota\.ts#grant["']/, () =>
        JSON.stringify(path + '/quota.ts#grant'),
      ),
    )
  }
  mkdirSync(dir, { recursive: true })
  for (const [name, body] of files) writeFileSync(join(dir, name), body, { flag: 'wx' })
  console.log('Created ' + dir)
}

function build(dir: string, digest: string) {
  writeLakefile(dir)
  writeStamp(dir, digest)
  const result = spawnSync('lake', ['build', 'oracle-model'], {
    cwd: dir,
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
  })
  if (result.error)
    throw Error('Cannot start lake. Install elan and the pinned Lean toolchain. ' + result.error.message)
  if (result.status !== 0)
    throw Error('Lean build or proof audit failed. Fix Laws.lean above. laws.generated.ts is unchanged.')
  if (fingerprint(dir) !== digest) throw Error('Lean sources changed during build')
}

function run(dir: string, digest: string, request: unknown) {
  const result = spawnSync(executable(dir), [], {
    input: encode(request) + '\n',
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: MAX_BYTES,
    windowsHide: true,
    killSignal: 'SIGKILL',
    env: { ...process.env, LEAN_ABORT_ON_PANIC: '1' },
  })
  if (result.error) throw Error(result.error.message + '. Run lean-oracles check.')
  if (result.status !== 0)
    throw Error('Lean process failed: ' + (result.stderr || result.signal || result.status))
  return decode(result.stdout, digest)
}

function main() {
  const { values, positionals } = parseArgs({
    options: {
      dir: { type: 'string', default: 'lean-oracles' },
      example: { type: 'boolean' },
      config: { type: 'string' },
      port: { type: 'string' },
      'extract-only': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
  })
  if (values.help) return console.log(usage)
  if (values.version) return console.log(JSON.parse(read(join(root, 'package.json'))).version)
  const [command, id] = positionals
  if (
    !command ||
    !['init', 'generate', 'check', 'verify', 'eval', 'explore'].includes(command) ||
    positionals.length !== (command === 'eval' ? 2 : 1) ||
    (values.example && command !== 'init') ||
    (values.config !== undefined && command !== 'verify') ||
    ((values.port !== undefined || values['extract-only']) && command !== 'explore')
  ) {
    throw Error(usage)
  }
  const dir = resolve(values.dir)
  if (command === 'init') return init(dir, !!values.example)
  if (command === 'explore') {
    const port = Number(values.port ?? 5173)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid --port')
    const graph = join(dir, '.lake', 'explorer', 'graph.json')
    extract(dir, graph)
    if (values['extract-only']) return console.log('Wrote ' + graph)
    return serve(graph, port)
  }
  const digest = fingerprint(dir)
  if (command !== 'eval') build(dir, digest)
  const rows = catalog(run(dir, digest, { op: 'list' }))
  verifyFile(dir, digest, rows, command === 'generate')
  if (command === 'verify') verify(dir, digest, rows, values.config)
  if (command === 'eval') {
    const plan: unknown = JSON.parse(readFileSync(0, 'utf8'))
    return console.log(JSON.stringify(run(dir, digest, { op: 'model', id, plan })))
  }
  console.log(command + ' OK (' + rows.length + '): ' + rows.map((x) => x.law.id).join(', '))
}

try {
  main()
} catch (error) {
  console.error('lean-oracles: ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
}
