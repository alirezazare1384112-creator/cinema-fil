import type { RatingsData } from '@/components/Ratings'

/**
 * کشِ نمرات در localStorage (مشترک بین Ratings و RatingsBadge).
 *
 * چرا با تاریخ؟ پیش‌تر نتیجهٔ «تقریبی» (fallback) هم برای همیشه ذخیره می‌شد و
 * بعد از درست شدنِ ارتباط با IMDb، همان نمرهٔ قدیمی نشان داده می‌شد. حالا:
 *   - نمرهٔ واقعی (omdb / imdb) تا ۳۰ روز ذخیره می‌شود؛
 *   - نمرهٔ تقریبی ذخیره نمی‌شود تا در بازدید بعدی دوباره از IMDb گرفته شود؛
 *   - فرمتِ قدیمی (بدون تاریخ) نادیده گرفته می‌شود.
 */

const TTL = 30 * 24 * 60 * 60 * 1000

interface CacheEntry {
  __ts: number
  data: RatingsData
}

export function ratingsCacheKey(params: {
  imdbId?: string | null
  title?: string
  year?: string | null
  type?: string | null
}): string {
  return `ratings:${params.imdbId || ''}|${params.title || ''}|${params.year || ''}|${params.type || ''}`
}

export function readRatingsCache(key: string): RatingsData | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CacheEntry>
    if (!parsed || typeof parsed !== 'object' || typeof parsed.__ts !== 'number') return null
    if (Date.now() - parsed.__ts > TTL) return null
    if (!parsed.data || typeof parsed.data !== 'object') return null
    return parsed.data
  } catch {
    return null
  }
}

export function writeRatingsCache(key: string, data: RatingsData | null | undefined): void {
  if (typeof window === 'undefined' || !data) return
  // نمرهٔ تقریبی را ذخیره نکن تا در بازدید بعدی دوباره از IMDb گرفته شود
  if (data.source === 'fallback' || data.source === 'none') return
  try {
    const entry: CacheEntry = { __ts: Date.now(), data }
    localStorage.setItem(key, JSON.stringify(entry))
  } catch {
    // localStorage پر شده → بی‌خیال
  }
}
