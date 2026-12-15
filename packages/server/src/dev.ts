import { resolve } from 'node:path'
import process from 'node:process'
import { startShareServer } from './index'

async function main(): Promise<void> {
  const root = resolve(process.argv[2] ?? process.cwd())
  const server = await startShareServer({
    host: '127.0.0.1',
    port: 4526,
    root,
    write: true,
    showHidden: true,
  })

  process.stdout.write(`Flash Share dev API  ${server.localUrl}\n`)
  process.stdout.write(`Share root           ${root}\n`)
}

void main()
