/**
 * ارتباط مستقیم با IMDb — بدون نیاز به کلید API.
 *
 * چرا؟ نمایش نمره‌ها پیش‌تر فقط با کلید OMDb ممکن بود؛ اگر کاربر کلیدی
 * نداشت (یا OMDb فیلمی را نداشت) هیچ نمره‌ای نمایش داده نمی‌شد. این ماژول
 * از دو سرویس عمومی خودِ IMDb استفاده می‌کند:
 *
 *   ۱. **suggest** (v2.sg.media-imdb.com) → «عنوان + سال + نوع» را به شناسهٔ
 *      IMDb (tt…) تبدیل می‌کند. خروجی JSONP است و چند کاندید برمی‌گرداند؛
 *      بهترین کاندید با امتیازدهی (تطابق عنوان، سال، نوع) انتخاب می‌شود.
 *
 *   ۲. **GraphQL** (api.graphql.imdb.com) → همان API‌ای که خودِ سایت IMDb
 *      استفاده می‌کند و نمرهٔ واقعی (`ratingsSummary.aggregateRating`) را
 *      برمی‌گرداند. نیازی به توکن ندارد.
 *
 * نکته: صفحهٔ HTML IMDb پشتِ WAF آمازون است (پاسخ 202 و متن چالش) و عملاً
 * قابل اسکریپ نیست؛ به همین دلیل از GraphQL استفاده شده است.
 *
 * همهٔ نتایج در حافظهٔ سرور کش می‌شوند (۳۰ روز) و درخواست‌های هم‌زمان با
 * همان کلید ادغام می‌شوند تا فشار زیادی به IMDb وارد نشود.
 */

export interface ImdbRating {
  imdbId: string
  /** نمرهٔ IMDb بین ۰ تا ۱۰ */
  rating: number
  voteCount?: number
  /** عنوان و سال واقعیِ ثبت‌شده در IMDb (برای اعتبارسنجی) */
  title?: string
  year?: number
}

interface SuggestCandidate {
  id: string
  l?: string
  q?: string
  y?: number
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const SUGGEST_BASE = 'https://v2.sg.media-imdb.com/suggests'
const GRAPHQL_URL = 'https://api.graphql.imdb.com/'
const IMDB_TTL = 30 * 24 * 60 * 60 * 1000 // ۳۰ روز — نمرهٔ فیلم‌ها کم تغییر می‌کند
const NEGATIVE_TTL = 5 * 60 * 1000 // ۵ دقیقه برای نبودِ نمره یا خطای موقت
const MAX_ENTRIES = 500
const TIMEOUT_MS = 10000

const cache = new Map<string, { exp: number; data: ImdbRating | null }>()
const inflight = new Map<string, Promise<ImdbRating | null>>()

/** سقفِ هم‌زمانی درخواست به IMDb تا از برخورد با محدودیتِ نرخ جلوگیری شود */
const MAX_CONCURRENT = 4
let active = 0
const queue: (() => void)[] = []

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => queue.push(resolve))
  }
  active++
  try {
    return await fn()
  } finally {
    active--
    const next = queue.shift()
    if (next) next()
  }
}

function trimCache() {
  if (cache.size <= MAX_ENTRIES) return
  const now = Date.now()
  for (const [key, entry] of cache) {
    if (entry.exp <= now) cache.delete(key)
  }
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function remember(key: string, data: ImdbRating | null, ttl: number) {
  cache.set(key, { exp: Date.now() + ttl, data })
  trimCache()
}

/* ------------------------------------------------------------------ *
 * جستجوی شناسه از روی عنوان
 * ------------------------------------------------------------------ */

/** «Se7en»، «Se7en!»، «se 7en» → همگی «se7en»؛ «&» → «and» */
function normalizeTitle(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** ضریب شباهت دو رشته بر اساس دوبایت‌ها (Dice coefficient) */
function similarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const grams = (s: string) => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const ga = grams(a)
  const gb = grams(b)
  if (!ga.size || !gb.size) return 0
  let common = 0
  for (const g of ga) if (gb.has(g)) common++
  return (2 * common) / (ga.size + gb.size)
}

/** دریافت کاندیدهای IMDb برای یک عنوان (پاسخ JSONP) */
async function suggest(title: string): Promise<SuggestCandidate[]> {
  const query = title.trim()
  if (!query) return []
  const letter = encodeURIComponent(query[0].toLowerCase())
  const url = `${SUGGEST_BASE}/${letter}/${encodeURIComponent(query)}.json`

  const res = await withSlot(() =>
    fetch(url, {
      cache: 'no-store',
      headers: { 'user-agent': UA, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  )
  if (!res.ok) return []
  const text = await res.text()
  const start = text.indexOf('(')
  const end = text.lastIndexOf(')')
  if (start < 0 || end <= start) return []
  try {
    const json = JSON.parse(text.slice(start + 1, end)) as { d?: SuggestCandidate[] }
    return (Array.isArray(json.d) ? json.d : []).filter((c) => /^tt\d+$/.test(c.id || ''))
  } catch {
    return []
  }
}

/** «سریال» بودنِ کاندید از روی برچسبِ نوع IMDb */
function isSeriesLike(candidate: SuggestCandidate): boolean {
  const q = (candidate.q || '').toLowerCase()
  return /series|mini/.test(q)
}

/** امتیاز هر کاندید — بیشترین امتیاز برنده است */
function scoreCandidate(
  candidate: SuggestCandidate,
  want: { title: string; year?: number | null; type?: 'movie' | 'tv' | null }
): number {
  let score = 0
  const wantNorm = normalizeTitle(want.title)
  const gotNorm = normalizeTitle(candidate.l || '')

  if (gotNorm && gotNorm === wantNorm) score += 100
  else if (gotNorm && wantNorm && (gotNorm.includes(wantNorm) || wantNorm.includes(gotNorm))) score += 55
  else {
    const sim = similarity(gotNorm, wantNorm)
    if (sim >= 0.7) score += 45
    else if (sim >= 0.45) score += 25
    else score -= 30
  }

  if (want.year && candidate.y) {
    const diff = Math.abs(candidate.y - want.year)
    if (diff === 0) score += 60
    else if (diff === 1) score += 40
    else if (diff <= 2) score += 10
    else score -= 30
  }

  const series = isSeriesLike(candidate)
  if (want.type === 'tv') score += series ? 45 : -20
  else if (want.type === 'movie') score += series ? -25 : 40

  const q = (candidate.q || '').toLowerCase()
  if (q.includes('feature') || q.includes('series')) score += 10
  if (q === 'video' || q === 'game' || q === 'podcast') score -= 25

  return score
}

/* ------------------------------------------------------------------ *
 * نمره از IMDb GraphQL
 * ------------------------------------------------------------------ */

interface GqlTitleResponse {
  data?: {
    title?: {
      id?: string
      titleText?: { text?: string }
      releaseYear?: { year?: number }
      titleType?: { id?: string }
      ratingsSummary?: { aggregateRating?: number | null; voteCount?: number | null }
    } | null
  } | null
}

const TITLE_QUERY = `
query Title($id: ID!) {
  title(id: $id) {
    id
    titleText { text }
    releaseYear { year }
    titleType { id }
    ratingsSummary { aggregateRating voteCount }
  }
}`

/** نمرهٔ یک شناسهٔ مشخص از IMDb */
async function ratingByImdbId(imdbId: string): Promise<ImdbRating | null> {
  const res = await withSlot(() =>
    fetch(GRAPHQL_URL, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'user-agent': UA,
        'x-imdb-client-name': 'imdb-web-next',
        'x-imdb-client-version': '1.2.0',
        origin: 'https://www.imdb.com',
        referer: 'https://www.imdb.com/'
      },
      body: JSON.stringify({ query: TITLE_QUERY, variables: { id: imdbId } }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  )
  if (!res.ok) return null

  let json: GqlTitleResponse
  try {
    json = (await res.json()) as GqlTitleResponse
  } catch {
    return null
  }

  const title = json?.data?.title
  if (!title) return null
  const rating = Number(title.ratingsSummary?.aggregateRating)
  if (!Number.isFinite(rating) || rating <= 0) return null

  return {
    imdbId: title.id || imdbId,
    rating: Math.round(rating * 10) / 10,
    voteCount: title.ratingsSummary?.voteCount ?? undefined,
    title: title.titleText?.text || undefined,
    year: title.releaseYear?.year || undefined
  }
}

/* ------------------------------------------------------------------ *
 * API عمومی ماژول
 * ------------------------------------------------------------------ */

export interface ResolveOptions {
  /** اگر از قبل شناسه داریم (TMDB external_ids و…) */
  imdbId?: string | null
  title?: string
  year?: string | number | null
  type?: 'movie' | 'tv' | null
}

/**
 * نمرهٔ IMDb برای یک فیلم/سریال.
 * اول شناسهٔ داده‌شده استفاده می‌شود، وگرنه از روی عنوان+سال جستجو می‌شود.
 * نتیجه ۳۰ روز در حافظهٔ سرور کش می‌شود.
 */
export async function getImdbRating(opts: ResolveOptions): Promise<ImdbRating | null> {
  const title = (opts.title || '').trim()
  const year = typeof opts.year === 'number' ? opts.year : parseInt(opts.year || '', 10) || null

  // ۱) شناسهٔ مشخص → یک درخواست GraphQL
  if (opts.imdbId && /^tt\d+$/.test(opts.imdbId)) {
    const key = `i:${opts.imdbId}`
    const hit = cache.get(key)
    if (hit && hit.exp > Date.now()) return hit.data

    const existing = inflight.get(key)
    if (existing) return existing

    const task = (async () => {
      try {
        const data = await ratingByImdbId(opts.imdbId as string)
        remember(key, data, data ? IMDB_TTL : NEGATIVE_TTL)
        return data
      } catch {
        remember(key, null, NEGATIVE_TTL)
        return null
      }
    })()
    inflight.set(key, task)
    try {
      return await task
    } finally {
      inflight.delete(key)
    }
  }

  if (!title) return null

  // ۲) جستجوی عنوان → انتخاب بهترین کاندید → نمره
  const key = `t:${title}|y:${year || ''}|ty:${opts.type || ''}`
  const hit = cache.get(key)
  if (hit && hit.exp > Date.now()) return hit.data

  const existing = inflight.get(key)
  if (existing) return existing

  const task = (async () => {
    try {
      const candidates = await suggest(title)
      if (!candidates.length) {
        remember(key, null, NEGATIVE_TTL)
        return null
      }

      const ranked = [...candidates]
        .map((c, index) => ({ c, index, s: scoreCandidate(c, { title, year, type: opts.type || null }) }))
        .sort((a, b) => b.s - a.s || a.index - b.index)

      // حداکثر ۳ کاندیدِ برتر امتحان می‌شوند تا اگر سال/نوعِ انتخابی درست
      // نبود (مثل «Se7en» که در IMDb با نام «Seven» ثبت شده) به نتیجه برسیم
      for (const { c } of ranked.slice(0, 3)) {
        const data = await ratingByImdbId(c.id)
        if (!data) continue

        // اعتبارسنجی سال: اگر IMDb سالِ دیگری ثبت کرده و اختلاف زیاد است،
        // کاندید بعدی را امتحان کن (مگر اصلاً سالی نداشته باشیم)
        if (year && data.year && Math.abs(data.year - year) > 2) continue

        remember(key, data, IMDB_TTL)
        return data
      }

      remember(key, null, NEGATIVE_TTL)
      return null
    } catch {
      remember(key, null, NEGATIVE_TTL)
      return null
    }
  })()

  inflight.set(key, task)
  try {
    return await task
  } finally {
    inflight.delete(key)
  }
}
