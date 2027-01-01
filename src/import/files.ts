import { localDay, newTask } from '../tasks'
import { supabase } from '../cloud'
import { cleanDate, cleanTime, parseText, priorityOf, type Candidate } from './parse'
import { pageRows, parseTable, rule, type Word } from './table'

export const accepted = '.txt,.csv,.tsv,.xlsx,.xls,.docx,.doc,.pdf,.ics,.jpg,.jpeg,.png,.heic,.heif,.webp'
type Progress = (status: string) => void
type Source = { rows?: string[][]; candidates?: Candidate[]; image?: HTMLCanvasElement; text?: string }

async function makeWorker(progress: Progress) {
  const [{ createWorker, OEM }, worker, core, lang] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-lstm.wasm.js?url'),
    import('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'),
  ])
  // Tesseract appends /eng.traineddata.gz to the directory. Preserve this
  // single filename in the production build using Vite's assetFileNames rule.
  const langPath = new URL('.', new URL(lang.default, location.href)).href
  return createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: worker.default,
    corePath: new URL(core.default, location.href).href,
    workerBlobURL: false,
    cacheMethod: 'none',
    langPath,
    logger: (m) => {
      if (m.status === 'recognizing text') progress('Reading text · ' + Math.round(m.progress * 100) + '%')
    },
  })
}

async function recognize(worker: Awaited<ReturnType<typeof makeWorker>>, image: HTMLCanvasElement) {
  const { data } = await worker.recognize(image, { rotateAuto: true }, { text: true, tsv: true })
  const words: Word[] = []
  for (const line of data.tsv?.split('\n') || []) {
    const cells = line.split('\t')
    if (cells[0] !== '5' || !cells[11]?.trim()) continue
    const [x, y, width, height] = cells.slice(6, 10).map(Number)
    words.push({ x, y, width, height, text: cells[11].trim() })
  }
  return {
    rows: pageRows(words),
    text: data.text,
    issue: data.confidence < 80 ? 'Low OCR confidence' : 'Check OCR',
  }
}

function canvas(width: number, height: number) {
  const target = document.createElement('canvas')
  target.width = Math.max(1, Math.round(width))
  target.height = Math.max(1, Math.round(height))
  const ctx = target.getContext('2d')
  if (!ctx) throw Error('Image processing is not supported in this browser.')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, target.width, target.height)
  return { target, ctx }
}

async function readImage(file: File, max: number) {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    if (!/\.hei[cf]$/i.test(file.name) && !/hei[cf]/.test(file.type))
      throw Error('The image could not be decoded.')
    const { heicTo } = await import('heic-to/csp')
    bitmap = await heicTo({ blob: file, type: 'bitmap' })
  }
  try {
    const ratio = Math.min(2, max / Math.max(bitmap.width, bitmap.height))
    const { target, ctx } = canvas(bitmap.width * ratio, bitmap.height * ratio)
    ctx.drawImage(bitmap, 0, 0, target.width, target.height)
    return target
  } finally {
    bitmap.close()
  }
}

async function* readPdf(file: File, ai: boolean, progress: Progress): AsyncGenerator<Source> {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const loading = pdf.getDocument({ data: await file.arrayBuffer(), useWasm: false, maxImageSize: 32000000 })
  try {
    const doc = await loading.promise
    if (doc.numPages > (ai ? 6 : 30))
      throw Error(ai ? 'Choose a PDF of up to 6 pages for AI.' : 'Choose a PDF of up to 30 pages.')
    for (let index = 1; index <= doc.numPages; index++) {
      progress('Reading PDF page ' + index + ' of ' + doc.numPages)
      const page = await doc.getPage(index)
      const viewport = page.getViewport({ scale: 1 })
      const content = ai ? undefined : await page.getTextContent()
      const words: Word[] = []
      for (const item of content?.items || []) {
        if (!('str' in item) || !item.str.trim()) continue
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
        words.push({ x, y, width: item.width, height: item.height, text: item.str.trim() })
      }
      if (words.length > 0) yield { rows: pageRows(words) }
      else {
        const scale = Math.min(3, (ai ? 1650 : 2450) / Math.max(viewport.width, viewport.height))
        const view = page.getViewport({ scale })
        const { target } = canvas(view.width, view.height)
        await page.render({ canvas: target, viewport: view }).promise
        yield { image: target }
      }
      page.cleanup()
    }
  } finally {
    await loading.destroy()
  }
}

async function office(file: File, ext: string): Promise<string[][][]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (ext === 'doc' || ext === 'xls') {
    const { readLegacy } = await import('./legacy')
    return readLegacy(bytes, ext)
  }
  const { unzipSync, strFromU8 } = await import('fflate')
  let total = 0
  const documents = unzipSync(bytes, {
    filter(entry) {
      total += entry.originalSize
      if (total > 45_000_000) throw Error('The expanded Office document exceeds 45 MB.')
      return entry.name === 'word/document.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name)
    },
  })
  if (ext === 'xlsx') {
    for (const xml of Object.values(documents)) {
      const sheet = strFromU8(xml)
      if (/<(?:row|c)\s[^>]*\br="[A-Z]*\d{5,}"/.test(sheet) || /<c\s[^>]*\br="[A-Z]{3}\d+"/.test(sheet)) {
        throw Error('The spreadsheet is too large. Export the relevant cells to CSV.')
      }
    }
    const { default: readWorkbook } = await import('read-excel-file/browser')
    return (await readWorkbook(file)).map((sheet) =>
      sheet.data.map((row) =>
        row.map((value) => {
          if (value instanceof Date) {
            const iso = value.toISOString()
            return value.getUTCFullYear() < 1901 ? iso.slice(11, 16) : iso.slice(0, 10)
          }
          if (typeof value === 'number' && value > 0 && value < 1)
            return new Date(Math.round(value * 1440) * 60000).toISOString().slice(11, 16)
          return String(value ?? '')
        }),
      ),
    )
  }
  const xml = documents['word/document.xml']
  if (!xml) throw Error('This Word document is unreadable or locked.')
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml')
  const body = doc.getElementsByTagNameNS('*', 'body')[0]
  if (!body) throw Error('Word document has no readable body.')
  const tables: string[][][] = []
  const text = (node: Element) =>
    Array.from(node.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join('')
  let paragraphs: string[][] = []
  for (const element of Array.from(body.children)) {
    if (element.localName === 'tbl') {
      if (paragraphs.length) tables.push(paragraphs)
      paragraphs = []
      tables.push(
        Array.from(element.getElementsByTagNameNS('*', 'tr'), (row) =>
          Array.from(row.getElementsByTagNameNS('*', 'tc'), text),
        ),
      )
    }
    if (element.localName === 'p') paragraphs.push([text(element)])
  }
  return [...tables, paragraphs]
}

async function* readFile(file: File, ai: boolean, progress: Progress): AsyncGenerator<Source> {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (
    ['jpg', 'jpeg', 'png', 'webp', 'heif', 'heic'].includes(ext) ||
    /^image\/(jpeg|png|webp|hei[fc])$/.test(file.type)
  ) {
    yield { image: await readImage(file, ai ? 1650 : 2450) }
  } else if (ext === 'pdf') {
    yield* readPdf(file, ai, progress)
  } else if (['xls', 'xlsx', 'doc', 'docx'].includes(ext)) {
    for (const rows of await office(file, ext)) yield { rows }
  } else if (['txt', 'csv', 'tsv', 'ics'].includes(ext)) {
    const text = await file.text()
    if (text.length > 800000) throw Error('Choose a smaller text file.')
    if (ext === 'ics' && !ai) {
      const { parseCalendar } = await import('./calendar')
      yield { candidates: parseCalendar(text, file.name) }
    } else if (ext === 'csv' || ext === 'tsv') yield { rows: await delimited(text) }
    else yield { text }
  } else throw Error('Unsupported file type.')
}

async function delimited(text: string) {
  const { default: Papa } = await import('papaparse')
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' })
  if (parsed.errors.some((error) => error.type === 'Quotes'))
    throw Error('Check the quotation marks in your CSV file.')
  return parsed.data
}

async function askAI(text: string, images: string[], signal: AbortSignal): Promise<Candidate[]> {
  if (!supabase || !(await supabase.auth.getSession()).data.session)
    throw Error('Sign in before using AI extraction.')
  if (images.length > 6 || images.join('').length > 6100000 || text.length > 24000)
    throw Error('Use up to 6 smaller images and 24,000 characters per AI request.')
  const { data, error } = await supabase.functions.invoke('extract-schedule', {
    body: { text, images, consent: true, today: localDay() },
    signal,
  })
  if (error) {
    const detail = error.context instanceof Response ? await error.context.json().catch(() => null) : null
    throw Error(
      detail?.error || 'AI extraction is unavailable. Check the function settings or try local extraction.',
    )
  }
  if (!Array.isArray(data?.tasks)) throw Error('The AI response was unreadable.')
  return data.tasks.flatMap((item: Record<string, unknown>) => {
    const str = (key: string) => (typeof item?.[key] === 'string' ? item[key].trim().slice(0, 3000) : '')
    if (!str('title')) return []
    const task = newTask(cleanDate(str('date')), cleanTime(str('time')))
    const issues = [item.uncertain ? 'AI uncertain' : 'Check AI result']
    if (!task.date) issues.push('No date')
    if (!task.time) issues.push('No time')
    task.title = str('title')
    task.endTime = cleanTime(str('endTime'))
    task.location = str('location')
    task.notes = str('notes')
    task.priority = priorityOf(str('priority'))
    task.repeat = rule(str('repeat'), issues)
    return [{ task, issues, source: 'AI' }]
  })
}

export async function extract(
  text: string,
  files: File[],
  consent: boolean,
  progress: Progress,
  signal: AbortSignal,
) {
  const items: Candidate[] = []
  const errors: string[] = []
  const images: string[] = []
  const typed = text.trim()
  if (typed.split(/[\r\n•]+|;\s+/).length > 2000) throw Error('Import up to 2,000 lines at once.')
  const reference = new Date()
  let worker: Awaited<ReturnType<typeof makeWorker>> | undefined
  if (!consent && typed) {
    if (typed.includes('\t') || /^(title|subject|task|day|time),/im.test(typed))
      items.push(...parseTable(await delimited(typed), reference, 'Text'))
    else items.push(...parseText(typed, reference))
  }
  const stop = () => {
    void worker?.terminate()
  }
  signal.addEventListener('abort', stop)
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      signal.throwIfAborted()
      const report = (status: string) => progress(i + 1 + '/' + files.length + ' · ' + status)
      report('Reading ' + file.name)
      try {
        const prior = items.length
        for await (const page of readFile(file, consent, report)) {
          signal.throwIfAborted()
          if (consent) {
            if (page.image) images.push(page.image.toDataURL('image/jpeg', 0.85))
            else text += '\n' + (page.text || page.rows?.map((row) => row.join('\t')).join('\n') || '')
            if (images.length > 6) throw Error('Choose up to 6 images or pages.')
            continue
          }
          let ocr = ''
          if (page.image) {
            report('Starting local OCR…')
            worker ??= await makeWorker(report)
            signal.throwIfAborted()
            const result = await recognize(worker, page.image)
            page.rows = result.rows
            page.text = result.text
            ocr = result.issue
          }
          if ((page.rows?.length ?? 0) > 2000 || (page.text?.split(/\r?\n/).length ?? 0) > 2000)
            throw Error('Import up to 2,000 rows per file.')
          let candidates = page.candidates
          if (!candidates) {
            const table = page.rows?.some((row) => row.length > 1)
            candidates = table
              ? parseTable(page.rows!, reference, file.name)
              : parseText(page.text || page.rows?.flat().join('\n') || '', reference)
          }
          for (const item of candidates) {
            if (ocr) item.issues.unshift(ocr)
            if (/\.(?:xls|doc)$/i.test(file.name)) item.issues.push('Check legacy file')
            items.push({ ...item, source: file.name })
          }
        }
        if (!consent && prior === items.length) errors.push(file.name + ' — No readable tasks found.')
      } catch (e) {
        signal.throwIfAborted()
        const detail = file.name + ' — ' + (e instanceof Error ? e.message : 'Unable to read file.')
        if (consent) throw Error(detail)
        errors.push(detail)
      }
    }
    signal.throwIfAborted()
    if (consent) {
      progress('Reading with AI…')
      items.push(...(await askAI(text, images, signal)))
    }
    if (items.length > 300)
      throw Error('More than 300 tasks detected. Split this schedule into smaller parts.')
    if (!items.length && !errors.length) errors.push('No tasks found. Try another format or a clearer image.')
    return { items, errors }
  } finally {
    signal.removeEventListener('abort', stop)
    if (worker) await worker.terminate()
  }
}
