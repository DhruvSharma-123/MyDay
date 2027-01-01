// Android's document picker lets the owner choose the destination. No broad
// storage permissions or uploads are needed, even for large offline backups.
type NativeDocuments = {
  saveChunk(data: string, first: boolean): boolean
  saveDocument(filename: string, mime: string): void
  printDocument(html: string): void
}
const bridge =
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { MyDayAndroid?: NativeDocuments }).MyDayAndroid

export function nativePrint(doc: Document) {
  if (!bridge?.printDocument) return false
  bridge.printDocument('<!doctype html>' + doc.documentElement.outerHTML)
  return true
}
export function nativeSave(file: Blob, name: string) {
  if (!bridge?.saveChunk) return false
  const api = bridge
  async function save() {
    const step = 96 * 1024
    for (let offset = 0; offset < file.size || offset === 0; offset += step) {
      const bytes = new Uint8Array(await file.slice(offset, offset + step).arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
      if (!api.saveChunk(btoa(binary), offset === 0)) throw new Error('Could not prepare the attachment.')
    }
    api.saveDocument(name, file.type || 'application/octet-stream')
  }
  void save().catch(() => window.alert('Could not save the file. Check available phone storage.'))
  return true
}
