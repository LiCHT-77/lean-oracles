import { spawn } from 'node:child_process'
import { workerData, type MessagePort } from 'node:worker_threads'
import { MAX_BYTES, TIMEOUT_MS } from './protocol.js'

const { file, port } = workerData as { file: string; port: MessagePort }
const child = spawn(file, [], {
  stdio: 'pipe',
  windowsHide: true,
  env: { ...process.env, LEAN_ABORT_ON_PANIC: '1' },
})
let pending: Int32Array | undefined
let timer: NodeJS.Timeout | undefined
let buffer = ''
let failure = ''
let stderr = ''

// One outstanding synchronous call per worker. Post before waking the waiting thread.
function respond(reply: { line: string } | { error: string }) {
  if (!pending) return
  clearTimeout(timer)
  const signal = pending
  pending = undefined
  port.postMessage(reply)
  Atomics.store(signal, 0, 1)
  Atomics.notify(signal, 0)
}

function fail(reason: string) {
  failure ||= reason + (stderr ? ': ' + stderr : '')
  respond({ error: failure })
  child.kill('SIGKILL')
}

child.on('error', (e) => fail(e.message))
child.stdin.on('error', (e) => fail(e.message))
child.stdout.on('error', (e) => fail(e.message))
child.on('close', (code, signal) => fail('Lean process stopped (' + (signal ?? code) + ')'))
child.stderr.setEncoding('utf8').on('data', (s: string) => {
  stderr = (stderr + s).slice(-2048)
})
child.stdout.setEncoding('utf8').on('data', (s: string) => {
  buffer += s
  if (!pending) return fail('Unsolicited Lean output')
  if (Buffer.byteLength(buffer) > MAX_BYTES) return fail('Lean response exceeds 8 MiB')
  const end = buffer.indexOf('\n')
  if (end < 0) return
  if (end !== buffer.length - 1) return fail('Unexpected additional Lean output')
  respond({ line: buffer })
  buffer = ''
})
port.on('message', ({ signal, line }: { signal: Int32Array; line: string }) => {
  pending = signal
  if (failure) return respond({ error: failure })
  timer = setTimeout(() => fail('Lean model timed out'), TIMEOUT_MS)
  child.stdin.write(line + '\n')
})
port.on('close', () => child.kill('SIGKILL'))
