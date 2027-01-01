import { find, read } from 'cfb'

// Read only the main Word story or BIFF values. Macros, fields and formulas
// are never executed. Newer formats should use the XML readers instead.
const unsupported = 'This legacy document needs conversion. Save as .docx or .xlsx and try again.'
const unicode = new TextDecoder('utf-16le')
const ansi = new TextDecoder('windows-1252')
function data(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function readLegacy(bytes: Uint8Array, kind: 'xls' | 'doc'): string[][][] {
  const ole = read(bytes, { type: 'array' })
  const get = (id: string) => {
    const entry = find(ole, id)
    if (!entry?.content) throw Error(unsupported)
    return Uint8Array.from(entry.content)
  }
  if (kind === 'xls') return workbook(get('Workbook'))
  const stream = get('WordDocument')
  const info = data(stream)
  const flags = info.getUint16(10, true)
  if (flags & 0x100) throw Error('Unlock the Word document before importing.')
  const table = get(flags & 0x200 ? '1Table' : '0Table')
  const clx = data(table)
  let offset = info.getUint32(0x1a2, true)
  while (table[offset] === 1) offset += 3 + clx.getUint16(offset + 1, true)
  if (table[offset] !== 2) throw Error(unsupported)
  const count = (clx.getUint32(offset + 1, true) - 4) / 12
  if (!Number.isInteger(count) || count > 12000) throw Error(unsupported)
  offset += 5
  const mainStory = info.getUint32(0x4c, true)
  let text = ''
  for (let i = 0; i < count; i++) {
    const start = clx.getUint32(offset + i * 4, true)
    if (start >= mainStory) break
    const chars = Math.min(mainStory, clx.getUint32(offset + (i + 1) * 4, true)) - start
    const fc = clx.getUint32(offset + (count + 1) * 4 + i * 8 + 2, true)
    const singleByte = !!(fc & 0x40000000)
    const pos = (fc & 0x3fffffff) / (singleByte ? 2 : 1)
    if (chars < 0 || chars + text.length > 500000) throw Error(unsupported)
    text += (singleByte ? ansi : unicode).decode(stream.subarray(pos, pos + chars * (singleByte ? 1 : 2)))
  }
  return [
    text
      .replace(/\x13[^\x14\x15]*[\x14\x15]/g, '')
      .replace(/\x15/g, '')
      .split(/[\n\r\v\f]+|\x07\x07/)
      .map((row) => row.split(/[\x07\t]/)),
  ]
}

function workbook(bytes: Uint8Array): string[][][] {
  const view = data(bytes)
  const strings: string[] = []
  const sheets: string[][][] = []
  let sheet: string[][] | undefined
  for (let p = 0; p + 4 <= bytes.length;) {
    const tag = view.getUint16(p, true)
    const length = view.getUint16(p + 2, true)
    const start = p + 4
    p = start + length
    if (tag === 0x2f) throw Error('Unlock the workbook before importing.')
    if (tag === 0x809 && view.getUint16(start + 2, true) === 0x10) {
      sheet = []
      sheets.push(sheet)
    }
    if (tag === 0xfc) {
      const count = view.getUint32(start + 4, true)
      let pos = start + 8
      for (let i = 0; i < count; i++) {
        if (pos + 3 > p) throw Error(unsupported) // split SST records require conversion
        const size = view.getUint16(pos, true)
        const options = bytes[pos + 2]
        pos += 3
        const runs = options & 8 ? view.getUint16(pos, true) : 0
        if (options & 8) pos += 2
        const extra = options & 4 ? view.getUint32(pos, true) : 0
        if (options & 4) pos += 4
        const next = pos + size * (options & 1 ? 2 : 1)
        if (next > p) throw Error(unsupported)
        strings.push((options & 1 ? unicode : ansi).decode(bytes.subarray(pos, next)))
        pos = next + 4 * runs + extra
      }
    }
    if (!sheet || ![0xfd, 0x203, 0x27e, 0x204].includes(tag)) continue
    const row = view.getUint16(start, true)
    const col = view.getUint16(start + 2, true)
    if (row > 2000 || col > 256) throw Error(unsupported)
    const at = start + 6
    let value: string
    if (tag === 0xfd) value = strings[view.getUint32(at, true)] ?? ''
    else if (tag === 0x204) value = (bytes[at + 2] & 1 ? unicode : ansi).decode(bytes.subarray(at + 3, p))
    else {
      let n = 0
      if (tag === 0x203) n = view.getFloat64(at, true)
      else {
        const rk = view.getInt32(at, true)
        const bits = new DataView(new ArrayBuffer(8))
        bits.setInt32(0, rk & ~3)
        n = (rk & 2 ? rk >> 2 : bits.getFloat64(0)) / (rk & 1 ? 100 : 1)
      }
      value =
        n > 0 && n < 1
          ? new Date(Math.round(n * 1440) * 60000).toISOString().slice(11, 16)
          : n > 30000 && n < 70000
            ? new Date((n - 25569) * 86400000).toISOString().slice(0, 10)
            : String(n)
    }
    const cells = (sheet[row] ??= [])
    while (cells.length < col) cells.push('')
    cells[col] = value
  }
  return sheets.map((rows) => rows.filter(Boolean))
}
