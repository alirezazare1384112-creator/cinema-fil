/**
 * واردات خودکار اخبار سینما و تلویزیون از زومیت.
 *
 * زومیت فیدِ تفکیک‌شدهٔ «سینما و تلویزیون» را منتشر نمی‌کند (فید اصلی
 * عمومی است و ۳۰۰ خبر فنی/عمومی را برمی‌گرداند)، پس این‌جا صفحهٔ
 * «movies-tv-shows» (سینما و تلویزیون) واکشی و کارت‌های خبریِ آن با
 * regex استخراج می‌شود: عنوان، لینک، خلاصه و تصویر شاخصِ هر کارت.
 *
 * در صورت تغییر ساختار HTML زومیت، دو تابعِ `parseZoomitCards` و
 * `ZOOMIT_RE` همان‌جایی است که باید به‌روزرسانی شود.
 */

export interface ZoomitNewsItem {
  /** آدرس کاملِ خبر (https://www.zoomit.ir/...) */
  url: string
  title: string
  summary: string | null
  imageUrl: string | null
}

const ZOOMIT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** بخش سینما و تلویزیون زومیت */
const ZOOMIT_CINEMA_URL = 'https://www.zoomit.ir/movies-tv-shows/'

/**
 * الگوی یک کارت خبری در HTML صفحهٔ دسته‌بندی زومیت:
 *  <a ... href="/movies-tv-shows/473...-slug/">عنوان</a>
 *  </h3></div><p class="mb-[7px] ...">خلاصه</p>
 * تصویرِ همان کارت کمی قبل از لینک قرار دارد (نزدیک‌ترین <img> قبلی).
 */
const ZOOMIT_RE =
  /<a\s+[^>]*href="\/(movies-tv-shows\/\d+-[^"]+)\/"[^>]*>([\s\S]*?)<\/a>\s*<\/h3>\s*<\/div>\s*<p\s+class="mb-\[7px\][^"]*"[^>]*>([\s\S]*?)<\/p>/g

/** تصویر شاخص: اولین «src» از جنس api2.zoomit.ir پیش از لینک کارت */
const ZOOMIT_IMG_RE = /<img[^>]*src="(https:\/\/api2\.zoomit\.ir\/media\/[^"?&]+)/

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

/** استخراج کارت‌های خبری از HTML — بدون I/O، برای تست و عیب‌یابی جداگانه */
export function parseZoomitCards(html: string, max = 12): ZoomitNewsItem[] {
  const items: ZoomitNewsItem[] = []
  const seen = new Set<string>()
  let match: RegExpExecArray | null
  ZOOMIT_RE.lastIndex = 0
  while ((match = ZOOMIT_RE.exec(html)) !== null) {
    const url = `https://www.zoomit.ir/${match[1]}/`
    if (seen.has(url)) continue
    seen.add(url)

    const title = stripHtml(match[2])
    const summary = stripHtml(match[3])
    const before = html.slice(Math.max(0, match.index - 2600), match.index)
    const imgMatch = before.match(ZOOMIT_IMG_RE)

    items.push({
      url,
      title,
      summary: summary || null,
      imageUrl: imgMatch ? imgMatch[1] : null
    })
    if (items.length >= max) break
  }
  return items
}

/** واکشی اخبار سینمایی زومیت از سرور (بدون ذخیره در دیتابیس) */
export async function fetchZoomitCinemaNews(max = 12): Promise<ZoomitNewsItem[]> {
  const res = await fetch(ZOOMIT_CINEMA_URL, {
    headers: { 'User-Agent': ZOOMIT_UA },
    signal: AbortSignal.timeout(15000),
    cache: 'no-store'
  })
  if (!res.ok) {
    throw new Error(`زومیت با کد ${res.status} پاسخ داد`)
  }
  const html = await res.text()
  return parseZoomitCards(html, max)
}
