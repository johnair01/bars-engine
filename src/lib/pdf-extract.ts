/**
 * PDF text extraction for Book-to-Quest Library.
 * Uses pdf-parse-new (no worker; works in Next.js server actions).
 */
import pdf from 'pdf-parse-new'
import { joinPages } from '@/lib/book-foundry/edition'

export type ExtractResult = {
  text: string
  pageCount: number
  /**
   * Offset in `text` where each PDF page begins (Book Foundry page map). Empty when the per-page text could not be
   * matched to the whole, so a reader falls back to offsets alone rather than trusting a wrong map.
   */
  pageStarts: number[]
}

type PageData = { pageNumber?: number; pageIndex?: number }
type Render = (pageData: PageData) => Promise<string>

/** The library's own page renderer, so the text is exactly what extraction produced before page maps existed. */
const defaultRender = (pdf as unknown as { DEFAULT_OPTIONS?: { pagerender?: Render } }).DEFAULT_OPTIONS?.pagerender

/**
 * Extract plain text from a PDF buffer.
 * @param buffer - PDF file as Buffer or Uint8Array
 * @returns Extracted text, page count and the page map
 */
export async function extractTextFromPdf(buffer: Buffer | Uint8Array): Promise<ExtractResult> {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const pages: string[] = []
  const options = defaultRender
    ? {
        // Sequential (the library's default): pages render in order, one at a time.
        parallelizePages: false,
        pagerender: async (pageData: PageData) => {
          const text = await defaultRender(pageData)
          const n = pageData.pageNumber ?? (typeof pageData.pageIndex === 'number' ? pageData.pageIndex + 1 : 0)
          if (n >= 1) pages[n - 1] = text
          return text
        },
      }
    : undefined
  const data = await pdf(buf, options)
  const text = data.text ?? ''
  const pageCount = data.numpages ?? 0
  let pageStarts: number[] = []
  if (pageCount > 0 && pages.length <= pageCount) {
    // A page that failed to render is '' in the library's text too.
    const joined = joinPages(Array.from({ length: pageCount }, (_, i) => pages[i] ?? ''))
    if (joined.text === text.replace(/\0/g, '')) pageStarts = joined.pageStarts
  }
  return { text, pageCount, pageStarts }
}
