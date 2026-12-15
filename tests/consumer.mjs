import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(root, '.integration-app-'))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const archive = pkg.name + '-' + pkg.version + '.tgz'
const app = (file) => join(dir, file)
const text = (file) => readFileSync(app(file), 'utf8')
const write = (file, data) => writeFileSync(app(file), data)
const copy = (fixture, file) => copyFileSync(join(root, 'tests', fixture), app(file))
const bin = (name) => app('node_modules/.bin/' + name)
function run(exe, args, { failure, cwd = dir, input, env = {} } = {}) {
  const res = spawnSync(exe, args, {
    cwd,
    encoding: 'utf8',
    input,
    timeout: 150_000,
    env: { ...process.env, ...env, TMPDIR: dir, NO_COLOR: '1' },
  })
  if (res.error) throw res.error
  const output = res.stdout + res.stderr
  const context = [exe, ...args].join(' ') + '\n' + output
  if (failure) {
    assert.equal(res.status, 1, context)
    assert.match(output, failure, context)
  } else {
    assert.equal(res.status, 0, context)
  }
  return output
}
const cli = (args, options) => run(bin('lean-oracles'), args.split(' '), options)

try {
  console.log('Pack and install in a separate consumer project')
  run('npm', ['pack', '--silent', '--pack-destination', dir], { cwd: root })
  write(
    'package.json',
    JSON.stringify({
      name: 'local-consumer',
      private: true,
      type: 'module',
      devDependencies: { ...pkg.devDependencies, [pkg.name]: 'file:./' + archive },
    }),
  )
  copyFileSync(join(root, 'package-lock.json'), app('package-lock.json'))
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'])
  run('git', ['init', '-q'])
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        strict: true,
        noEmit: true,
        types: ['node'],
      },
      include: ['lean-oracles/*.ts', 'more/*.ts'],
    }),
  )
  assert.equal(cli('--version').trim(), pkg.version)
  assert.match(
    text('node_modules/lean-oracles/skills/lean-oracles/SKILL.md'),
    /name: lean-oracles/,
  )
  cli('init --example --dir nested/suite')
  assert.match(text('nested/suite/quota.oracle.test.ts'), /nested\/suite\/quota\.ts#grant/)
  rmSync(app('nested'), { recursive: true })

  cli('init --example')
  cli('init --example', { failure: /not empty/ })
  cli('generate')
  const original = text('lean-oracles/Laws.lean')
  const generated = text('lean-oracles/laws.generated.ts')
  cli('generate')
  assert.equal(text('lean-oracles/laws.generated.ts'), generated)
  run(bin('tsc'), [])
  assert.match(cli('verify'), /verify OK \(1\): quota.grant/)
  const plan = '{"requested":8,"available":3}'
  assert.deepEqual(JSON.parse(cli('eval quota.grant', { input: plan })), [
    { checkpoint: 'grant', value: 3 },
  ])
  cli('eval quota.grant', { input: '{"requested":1,"available":0,"extra":4}', failure: /round-trip/ })
  cli('eval quota.grant', { input: '{"requested":-1,"available":0}', failure: /Lean:/ })
  cli('eval missing', { input: plan, failure: /unknown law/ })
  console.log('Check proofs, changed sources, modified generated files and SDK tampering')
  write('lean-oracles/laws.generated.ts', generated + '\n')
  cli('check', { failure: /stale/ })
  assert.equal(text('lean-oracles/laws.generated.ts'), generated + '\n')
  cli('generate')
  const sdk = text('lean-oracles/Main.lean')
  write('lean-oracles/Main.lean', sdk.replace('run_cmd do', '-- run_cmd do'))
  cli('check', { failure: /differs from the installed SDK/ })
  write('lean-oracles/Main.lean', sdk)
  const lakefile = text('lean-oracles/lakefile.toml')
  write('lean-oracles/lakefile.toml', lakefile.replace('# Generated', '# Edited'))
  cli('check', { failure: /Refusing to overwrite unrecognized file/ })
  write(
    'lean-oracles/lakefile.toml',
    [
      'name = "oracleLaws"',
      'version = "0.1.0"',
      'defaultTargets = ["oracle-model"]',
      '',
      '[leanOptions]',
      'warningAsError = true',
      '',
      '[[lean_lib]]',
      'name = "LeanOracles"',
      '',
      '[[lean_lib]]',
      'name = "Laws"',
      '',
      '[[lean_exe]]',
      'name = "oracle-model"',
      'root = "Main"',
      '',
      '[[lean_lib]]',
      'name = "OracleSource"',
      '',
    ].join('\n'),
  )
  cli('check')
  assert.equal(text('lean-oracles/lakefile.toml'), lakefile)
  write('lean-oracles/bad-name.lean', '')
  cli('check', { failure: /Not a usable top-level Lean module name: bad-name/ })
  rmSync(app('lean-oracles/bad-name.lean'))
  write('lean-oracles/Laws.lean', original.replace('min p.', 'max p.'))
  cli('generate', { failure: /proof audit failed/ })
  write('lean-oracles/Laws.lean', original.replace('    omega', '    sorry'))
  cli('generate', { failure: /sorry/ })
  write(
    'lean-oracles/Laws.lean',
    original
      .replace('def grant :', 'axiom bogus : False\ndef grant :')
      .replace('    omega', '    exact False.elim bogus'),
  )
  cli('generate', { failure: /unauthorized axiom in laws: bogus/ })
  assert.equal(text('lean-oracles/laws.generated.ts'), generated)
  write('lean-oracles/Laws.lean', original + '\n-- Changed law file\n')
  run(bin('vitest'), ['run'], { failure: /Lean sources changed/ })
  cli('check', { failure: /stale/ })
  write('lean-oracles/Laws.lean', original)
  cli('eval quota.grant', { input: plan, failure: /Stale Lean executable/ })
  cli('check')

  console.log('Extract the declaration graph of the law project')
  cli('explore --port 70000', { failure: /Invalid --port/ })
  mkdirSync(app('lean-oracles/Quota'))
  write('lean-oracles/Quota/Cap.lean', 'def cap : Nat := 3\n')
  write('lean-oracles/Laws.lean', 'import Quota.Cap\n' + original)
  cli('explore --extract-only')
  const graph = JSON.parse(text('lean-oracles/.lake/explorer/graph.json'))
  assert.equal(graph.rootModule, 'Laws')
  assert.deepEqual(graph.scope, ['Laws', 'Quota'])
  assert.equal(graph.nodes.find((node) => node.id === 'cap')?.module, 'Quota.Cap')
  assert.match(text('lean-oracles/lakefile.toml'), /roots = \["Laws","Quota"\]/)
  rmSync(app('lean-oracles/Quota'), { recursive: true })
  write('lean-oracles/Laws.lean', original)
  assert.ok(!graph.nodes.some((node) => node.id === 'laws'))
  assert.ok(!graph.edges.some((edge) => edge.source === 'laws' || edge.target === 'laws'))
  for (const id of ['grant', 'Request']) {
    assert.ok(
      graph.nodes.some((node) => node.id === id),
      id + ' is missing from ' + graph.nodes.length + ' extracted nodes',
    )
  }
  assert.match(text('node_modules/lean-oracles/dist/viewer/index.html'), /id="root"/)

  console.log('Exercise a real regression and replay it before and after the fix')
  const production = text('lean-oracles/quota.ts')
  write(
    'lean-oracles/quota.ts',
    production.replace('requested > available ? available : requested', 'requested'),
  )
  const red = run(bin('vitest'), ['run', 'lean-oracles/quota.oracle.test.ts', '-t', 'empty stock$'], {
    failure: /wrong value at index 0/,
  })
  const match = red.match(/Rerun: .*oracle-replay (\S+) -t '([^']+)'/)
  assert.ok(match, red)
  const replay = [match[1], '-t', match[2]]
  run(bin('oracle-replay'), replay, { failure: /wrong value at index 0/ })
  write('lean-oracles/quota.ts', production)
  assert.match(run(bin('oracle-replay'), replay), /passed: 1 test/)
  run(bin('oracle-gaps'), [
    '--package',
    '.',
    '--source',
    'lean-oracles/quota.ts',
    '--seed',
    '734',
    '--no-store',
    '--contexts',
    '1',
    '--out',
    'gap-results',
  ])
  const report = JSON.parse(text('gap-results/results.json'))
  assert.equal(report.provisional, false)
  assert.equal(report.baseline[0].failed, 0)
  assert.ok(report.results.some((r) => r.outcome === 'killed' && r.laws.includes('quota.grant')))
  const remaining = report.results.filter((r) => r.outcome !== 'killed')
  assert.ok(
    remaining.every((r) => r.original === '>' && r.replacement === '>='),
    JSON.stringify(remaining),
  )
  run('lean', [join(root, 'tests/Boundary.lean')], { cwd: app('lean-oracles') })
  console.log('Gap check:', report.results.length, 'mutants,', remaining.length, 'equivalent on Nat')

  console.log('Check unexercised laws, ordered events and relational verdicts')
  cli('init --dir more')
  cli('generate --dir more', { failure: /No laws registered/ })
  copyFileSync(join(root, 'skills/lean-oracles/references/MoreLaws.lean'), app('more/Laws.lean'))
  cli('generate --dir more')
  cli('verify --dir more', { failure: /No matching Oracles registration.*audit.steps, size.bound/ })
  write(
    'more/more.ts',
    'export function steps(n: number) { return [n, n+1] }\n' +
      'export function choose(n: number) { return Math.floor(n/2) }\n',
  )
  copy('more.oracle.test.ts', 'more/more.oracle.test.ts')
  run(bin('tsc'), [])
  const result = cli('verify --dir more')
  assert.match(result, /verify OK \(2\): audit.steps, size.bound/)
  console.log(result.trim())
  console.log('Consumer integration passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
