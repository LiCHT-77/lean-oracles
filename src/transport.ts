import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads'
import { decode, encode, TIMEOUT_MS } from './protocol.js'

/** Oracles' model and check are synchronous. Keep all async pipe I/O on another thread. */
class Session {
  private readonly channel = new MessageChannel()
  private readonly worker: Worker
  private error?: Error

  constructor(file: string) {
    const { port1, port2 } = this.channel
    this.worker = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: { file, port: port2 },
      transferList: [port2],
    })
    this.worker.on('error', (e) => {
      this.error = e
    })
    this.worker.unref()
    port1.unref()
  }

  request(line: string): string {
    if (this.error) throw this.error
    const port = this.channel.port1
    const signal = new Int32Array(new SharedArrayBuffer(4))
    port.postMessage({ signal, line })
    if (Atomics.wait(signal, 0, 0, TIMEOUT_MS + 2000) === 'timed-out') {
      throw Error('Timed out waiting for Lean worker')
    }
    const response = receiveMessageOnPort(port)?.message
    if (typeof response?.line !== 'string') throw Error(response?.error ?? 'Missing Lean response')
    return response.line
  }

  close() {
    this.channel.port1.close()
    void this.worker.terminate()
  }
}

const sessions = new Map<string, { source: string; session: Session }>()

export function call(file: string, source: string, request: unknown): unknown {
  const line = encode(request)
  let current = sessions.get(file)
  if (!current || current.source !== source) {
    current?.session.close()
    current = { source, session: new Session(file) }
    sessions.set(file, current)
  }
  const { session } = current
  let reply: string
  try {
    reply = session.request(line)
  } catch (error) {
    session.close()
    sessions.delete(file)
    throw error
  }
  return decode(reply, source)
}

/** Optional explicit release for long-lived hosts. Workers also exit with their host. */
export function closeLeanModels() {
  for (const { session } of sessions.values()) session.close()
  sessions.clear()
}
