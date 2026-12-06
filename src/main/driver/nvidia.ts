/**
 * The NVIDIA lookup: NVIDIA's product list, then the DriverManualLookup that NVIDIA's own download page makes.
 * Read-only HTTPS GETs; nothing is downloaded beyond these two answers and nothing is installed.
 *
 * Privacy (also shown in the Debug view): the product list request carries no parameters about this PC; the
 * card's name is matched against the list locally. The lookup carries only NVIDIA's product series id (psid),
 * product id (pfid), the Windows version id (57 = Windows 10 64-bit, 135 = Windows 11), the language 1033
 * and fixed filter values. No serial numbers, device instance ids, user or machine names; no cookies.
 */
import {
  buildLookupUrl,
  DriverLookupError,
  matchProduct,
  NVIDIA_PRODUCTS_URL,
  parseLookupResponse,
  parseProductList,
  RAW_EXCERPT_CHARS,
  type GpuLookup,
  type NvidiaProduct
} from '../../shared/driver'

/** One HTTPS GET. Raises for a network failure; any HTTP status is returned. */
export type FetchText = (url: string) => Promise<{ status: number; text: string }>

export const DRIVER_FETCH_TIMEOUT_MS = 15_000
/** Answers larger than this are refused (the product list is about 100 KB, a lookup about 50 KB). */
export const DRIVER_MAX_RESPONSE_BYTES = 2 * 1024 * 1024

async function get(fetchText: FetchText, url: string, what: string): Promise<string> {
  let r: { status: number; text: string }
  try {
    r = await fetchText(url)
  } catch (err) {
    throw new DriverLookupError('offline', `${what} could not be reached: ${(err as Error).message}`)
  }
  if (r.status < 200 || r.status >= 300) throw new DriverLookupError('http', `${what} answered HTTP ${r.status}`)
  return r.text
}

function failure(gpuName: string, requestUrl: string | null, err: unknown): GpuLookup {
  if (err instanceof DriverLookupError) return { ok: false, gpuName, requestUrl, error: { code: err.code, detail: err.message.slice(0, 500) } }
  throw err
}

/**
 * Look up the newest Game Ready and Studio driver for each NVIDIA card name. A failure for one card (or of
 * the product list, for all of them) becomes that card's result with the reason; other errors raise.
 */
export async function lookupNvidia(gpuNames: readonly string[], osId: number, fetchText: FetchText): Promise<GpuLookup[]> {
  if (gpuNames.length === 0) return []
  let products: NvidiaProduct[]
  try {
    products = parseProductList(await get(fetchText, NVIDIA_PRODUCTS_URL, 'NVIDIA’s product list'))
  } catch (err) {
    return gpuNames.map((name) => failure(name, NVIDIA_PRODUCTS_URL, err))
  }
  const out: GpuLookup[] = []
  for (const gpuName of gpuNames) {
    const product = matchProduct(products, gpuName)
    if (product === null) {
      out.push({ ok: false, gpuName, requestUrl: null, error: { code: 'noProduct', detail: `NVIDIA’s product list has no card named "${gpuName}"` } })
      continue
    }
    const requestUrl = buildLookupUrl(product.psid, product.pfid, osId)
    try {
      const text = await get(fetchText, requestUrl, 'NVIDIA’s driver lookup')
      const { gameReady, studio } = parseLookupResponse(text)
      out.push({
        ok: true,
        gpuName,
        productName: product.name,
        psid: product.psid,
        pfid: product.pfid,
        osId,
        requestUrl,
        rawExcerpt: text.length > RAW_EXCERPT_CHARS ? `${text.slice(0, RAW_EXCERPT_CHARS)} …` : text,
        gameReady,
        studio
      })
    } catch (err) {
      out.push(failure(gpuName, requestUrl, err))
    }
  }
  return out
}
