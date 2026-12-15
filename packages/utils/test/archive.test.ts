import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createZipStream } from '../src/node'

/**
 * Minimal ZIP reader used to verify the archive that the writer produced.
 */
function readZip(buffer: Buffer): Map<string, Buffer> {
  let eocd = -1
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054B50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) {
    throw new Error('end of central directory not found')
  }

  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = new Map<string, Buffer>()

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014B50) {
      throw new Error('central directory header not found')
    }

    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')

    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const data = buffer.subarray(dataStart, dataStart + compressedSize)

    if (!name.endsWith('/')) {
      entries.set(name, method === 8
        ? inflateRawSync(data)
        : Buffer.from(data))
    }

    offset += 46 + nameLength + extraLength + commentLength
  }

  return entries
}

async function collect(stream: AsyncGenerator<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

describe('createZipStream', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'flash-share-zip-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('stores files with their contents', async () => {
    await writeFile(join(root, 'hello.txt'), 'hello flash share')

    const archive = await collect(createZipStream([
      {
        name: 'hello.txt',
        source: join(root, 'hello.txt'),
        size: 16,
      },
    ]))

    const entries = readZip(archive)
    expect(entries.get('hello.txt')?.toString('utf8')).toBe('hello flash share')
  })

  it('stores several files and directory entries', async () => {
    await mkdir(join(root, 'nested'), { recursive: true })
    await writeFile(join(root, 'nested', 'a.txt'), 'alpha')
    await writeFile(join(root, 'nested', 'b.txt'), 'beta')

    const archive = await collect(createZipStream([
      {
        name: 'nested/',
        source: join(root, 'nested'),
        size: 0,
        directory: true,
      },
      {
        name: 'nested/a.txt',
        source: join(root, 'nested', 'a.txt'),
        size: 5,
      },
      {
        name: 'nested/b.txt',
        source: join(root, 'nested', 'b.txt'),
        size: 4,
      },
    ]))

    const entries = readZip(archive)
    expect(entries.get('nested/a.txt')?.toString('utf8')).toBe('alpha')
    expect(entries.get('nested/b.txt')?.toString('utf8')).toBe('beta')
  })

  it('handles empty files', async () => {
    await writeFile(join(root, 'empty.txt'), '')

    const archive = await collect(createZipStream([
      {
        name: 'empty.txt',
        source: join(root, 'empty.txt'),
        size: 0,
      },
    ]))

    const entries = readZip(archive)
    expect(entries.get('empty.txt')?.length).toBe(0)
  })

  it('keeps unicode names intact', async () => {
    await writeFile(join(root, '你好.txt'), 'unicode')

    const archive = await collect(createZipStream([
      {
        name: '你好.txt',
        source: join(root, '你好.txt'),
        size: 7,
      },
    ]))

    const entries = readZip(archive)
    expect(entries.get('你好.txt')?.toString('utf8')).toBe('unicode')
  })
})
