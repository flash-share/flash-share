import { Buffer } from 'node:buffer'
import { createReadStream } from 'node:fs'
import { createDeflateRaw } from 'node:zlib'

const LOCAL_HEADER_SIGNATURE = 0x04034B50
const DATA_DESCRIPTOR_SIGNATURE = 0x08074B50
const CENTRAL_HEADER_SIGNATURE = 0x02014B50
const ZIP64_EOCD_SIGNATURE = 0x06064B50
const ZIP64_LOCATOR_SIGNATURE = 0x07064B50
const EOCD_SIGNATURE = 0x06054B50

const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_UTF8 = 0x0800

const UINT32_MAX = 0xFFFFFFFF
const UINT16_MAX = 0xFFFF

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1
        ? 0xEDB88320 ^ (value >>> 1)
        : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32Init(): number {
  return 0xFFFFFFFF
}

function crc32Update(crc: number, chunk: Buffer): number {
  let value = crc
  for (let index = 0; index < chunk.length; index += 1) {
    const tableIndex = (value ^ (chunk[index] ?? 0)) & 0xFF
    value = (CRC_TABLE[tableIndex] ?? 0) ^ (value >>> 8)
  }
  return value >>> 0
}

function crc32Final(crc: number): number {
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function dosDateTime(date: Date): { time: number, date: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

export interface ZipEntryInput {
  /** Path inside the archive. Directory names should end with a slash. */
  name: string
  /** Absolute path on disk. */
  source: string
  /** Size in bytes, used to decide whether zip64 fields are required. */
  size: number
  /** True for directory entries. */
  directory?: boolean
  /** Last modification time, defaults to now. */
  mtime?: Date
}

interface CentralEntry {
  name: Buffer
  crc: number
  compressedSize: number
  size: number
  offset: number
  method: number
  flags: number
  time: number
  date: number
  externalAttributes: number
  zip64: boolean
}

function localHeader(entry: {
  name: Buffer
  flags: number
  method: number
  time: number
  date: number
  zip64: boolean
}): Buffer {
  const extraLength = entry.zip64 ? 20 : 0
  const buffer = Buffer.alloc(30 + entry.name.length + extraLength)

  buffer.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0)
  buffer.writeUInt16LE(entry.zip64 ? 45 : 20, 4)
  buffer.writeUInt16LE(entry.flags, 6)
  buffer.writeUInt16LE(entry.method, 8)
  buffer.writeUInt16LE(entry.time, 10)
  buffer.writeUInt16LE(entry.date, 12)
  // CRC and sizes live in the data descriptor that follows the file data.
  buffer.writeUInt32LE(0, 14)
  buffer.writeUInt32LE(0, 18)
  buffer.writeUInt32LE(0, 22)
  buffer.writeUInt16LE(entry.name.length, 26)
  buffer.writeUInt16LE(extraLength, 28)
  entry.name.copy(buffer, 30)

  if (entry.zip64) {
    const offset = 30 + entry.name.length
    buffer.writeUInt16LE(0x0001, offset)
    buffer.writeUInt16LE(16, offset + 2)
    buffer.writeBigUInt64LE(0n, offset + 4)
    buffer.writeBigUInt64LE(0n, offset + 12)
  }

  return buffer
}

function dataDescriptor(entry: { crc: number, compressedSize: number, size: number, zip64: boolean }): Buffer {
  if (entry.zip64) {
    const buffer = Buffer.alloc(24)
    buffer.writeUInt32LE(DATA_DESCRIPTOR_SIGNATURE, 0)
    buffer.writeUInt32LE(entry.crc, 4)
    buffer.writeBigUInt64LE(BigInt(entry.compressedSize), 8)
    buffer.writeBigUInt64LE(BigInt(entry.size), 16)
    return buffer
  }

  const buffer = Buffer.alloc(16)
  buffer.writeUInt32LE(DATA_DESCRIPTOR_SIGNATURE, 0)
  buffer.writeUInt32LE(entry.crc, 4)
  buffer.writeUInt32LE(entry.compressedSize, 8)
  buffer.writeUInt32LE(entry.size, 12)
  return buffer
}

function centralHeader(entry: CentralEntry): Buffer {
  const extraLength = entry.zip64 ? 28 : 0
  const buffer = Buffer.alloc(46 + entry.name.length + extraLength)

  buffer.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0)
  buffer.writeUInt16LE(0x031E, 4)
  buffer.writeUInt16LE(entry.zip64 ? 45 : 20, 6)
  buffer.writeUInt16LE(entry.flags, 8)
  buffer.writeUInt16LE(entry.method, 10)
  buffer.writeUInt16LE(entry.time, 12)
  buffer.writeUInt16LE(entry.date, 14)
  buffer.writeUInt32LE(entry.crc, 16)
  buffer.writeUInt32LE(entry.zip64 ? UINT32_MAX : entry.compressedSize, 20)
  buffer.writeUInt32LE(entry.zip64 ? UINT32_MAX : entry.size, 24)
  buffer.writeUInt16LE(entry.name.length, 28)
  buffer.writeUInt16LE(extraLength, 30)
  buffer.writeUInt16LE(0, 32)
  buffer.writeUInt16LE(0, 34)
  buffer.writeUInt16LE(0, 36)
  buffer.writeUInt32LE(entry.externalAttributes >>> 0, 38)
  buffer.writeUInt32LE(entry.zip64 ? UINT32_MAX : entry.offset, 42)
  entry.name.copy(buffer, 46)

  if (entry.zip64) {
    const offset = 46 + entry.name.length
    buffer.writeUInt16LE(0x0001, offset)
    buffer.writeUInt16LE(24, offset + 2)
    buffer.writeBigUInt64LE(BigInt(entry.size), offset + 4)
    buffer.writeBigUInt64LE(BigInt(entry.compressedSize), offset + 12)
    buffer.writeBigUInt64LE(BigInt(entry.offset), offset + 20)
  }

  return buffer
}

function endOfCentralDirectory(
  count: number,
  centralSize: number,
  centralOffset: number,
  zip64: boolean,
): Buffer[] {
  const chunks: Buffer[] = []

  if (zip64) {
    const record = Buffer.alloc(56)
    record.writeUInt32LE(ZIP64_EOCD_SIGNATURE, 0)
    record.writeBigUInt64LE(44n, 4)
    record.writeUInt16LE(0x031E, 12)
    record.writeUInt16LE(45, 14)
    record.writeUInt32LE(0, 16)
    record.writeUInt32LE(0, 20)
    record.writeBigUInt64LE(BigInt(count), 24)
    record.writeBigUInt64LE(BigInt(count), 32)
    record.writeBigUInt64LE(BigInt(centralSize), 40)
    record.writeBigUInt64LE(BigInt(centralOffset), 48)
    chunks.push(record)

    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(ZIP64_LOCATOR_SIGNATURE, 0)
    locator.writeUInt32LE(0, 4)
    locator.writeBigUInt64LE(BigInt(centralOffset + centralSize), 8)
    locator.writeUInt32LE(1, 16)
    chunks.push(locator)
  }

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(EOCD_SIGNATURE, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(zip64 ? UINT16_MAX : count, 8)
  eocd.writeUInt16LE(zip64 ? UINT16_MAX : count, 10)
  eocd.writeUInt32LE(zip64 ? UINT32_MAX : centralSize, 12)
  eocd.writeUInt32LE(zip64 ? UINT32_MAX : centralOffset, 16)
  eocd.writeUInt16LE(0, 20)
  chunks.push(eocd)

  return chunks
}

/**
 * Stream a ZIP archive without buffering it in memory.
 *
 * Every entry is deflated on the fly and described with a data descriptor, so
 * the archive can be produced for directories that are far larger than RAM.
 * The central directory is emitted at the end with the real CRC and sizes.
 */
export async function* createZipStream(entries: ZipEntryInput[]): AsyncGenerator<Buffer> {
  const central: CentralEntry[] = []
  let offset = 0
  let anyZip64 = false

  for (const entry of entries) {
    const nameText = entry.directory
      ? `${entry.name.replace(/\/+$/, '')}/`
      : entry.name
    const name = Buffer.from(nameText, 'utf8')
    const flags = FLAG_DATA_DESCRIPTOR | FLAG_UTF8
    const method = entry.directory ? 0 : 8
    const { time, date } = dosDateTime(entry.mtime ?? new Date())
    const zip64 = entry.size >= UINT32_MAX
    if (zip64) {
      anyZip64 = true
    }

    const localOffset = offset
    const header = localHeader({
      name,
      flags,
      method,
      time,
      date,
      zip64,
    })
    yield header
    offset += header.length

    let crc = crc32Init()
    let size = 0
    let compressedSize = 0

    if (!entry.directory) {
      const source = createReadStream(entry.source)
      const deflate = createDeflateRaw({ level: 6 })
      source.on('data', (chunk: Buffer) => {
        crc = crc32Update(crc, chunk)
        size += chunk.length
      })
      source.pipe(deflate)

      for await (const chunk of deflate) {
        const buffer = chunk as Buffer
        compressedSize += buffer.length
        yield buffer
        offset += buffer.length
      }

      crc = crc32Final(crc)
    }
    else {
      crc = 0
    }

    const descriptor = dataDescriptor({ crc, compressedSize, size, zip64 })
    yield descriptor
    offset += descriptor.length

    central.push({
      name,
      crc,
      compressedSize,
      size,
      offset: localOffset,
      method,
      flags,
      time,
      date,
      externalAttributes: entry.directory ? 0x41ED0010 : 0x81A40000,
      zip64,
    })
  }

  const centralOffset = offset
  let centralSize = 0
  for (const entry of central) {
    const header = centralHeader(entry)
    yield header
    centralSize += header.length
  }

  const zip64 = anyZip64
    || central.length > UINT16_MAX
    || centralSize >= UINT32_MAX
    || centralOffset >= UINT32_MAX

  for (const chunk of endOfCentralDirectory(central.length, centralSize, centralOffset, zip64)) {
    yield chunk
  }
}
