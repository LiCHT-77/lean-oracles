import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { basename, extname, join, normalize, resolve } from 'node:path'
import { fingerprint, root, roots, writeLakefile, writeStamp } from './project.js'

const extractor = join(root, 'extractor')
const bundle = join(root, 'dist', 'viewer')

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function lake(args: string[], cwd: string) {
  const result = spawnSync('lake', args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] })
  if (result.error)
    throw Error('Cannot start lake. Install elan and the pinned Lean toolchain. ' + result.error.message)
  if (result.status !== 0) throw Error('lake ' + args.join(' ') + ' failed in ' + cwd)
}

/** The extractor reads .olean files, so it builds with the toolchain the project is pinned to. */
export function extract(dir: string, output: string) {
  lake(['build', 'ldx'], extractor)
  writeLakefile(dir)
  writeStamp(dir, fingerprint(dir))
  lake(['build', '+OracleSource'], dir)
  lake(
    [
      'env',
      join(extractor, '.lake', 'build', 'bin', 'ldx'),
      '--root',
      'OracleSource',
      ...roots(dir).flatMap((name) => ['--scope', name]),
      '--name',
      basename(resolve(dir)),
      '--source-root',
      resolve(dir),
      '--pretty',
      '--output',
      resolve(output),
    ],
    dir,
  )
}

export function serve(graph: string, port: number) {
  if (!existsSync(join(bundle, 'index.html')))
    throw Error('Missing the viewer bundle in ' + bundle + '. Reinstall lean-oracles.')
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    const file =
      path === '/graph.json' ? graph : join(bundle, normalize(path === '/' ? '/index.html' : path))
    if (!file.startsWith(bundle) && file !== graph) return response.writeHead(403).end()
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    response.end(readFileSync(file))
  })
  server.listen(port, '127.0.0.1', () => console.log('Exploring on http://localhost:' + port))
}
