import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

interface LinkPreview {
  platform: 'Pinterest' | 'Instagram' | 'Video' | null
  embedUrl: string | null
  videoUrl: string | null
  watchUrl: string | null
  thumbnail: string | null
  /** عنوان صفحهٔ مبدأ (og:title / <title>) — برای عنوان خودکار ادیت و خبر */
  pageTitle?: string | null
  /** توضیح کوتاه صفحه (og:description) */
  pageDescription?: string | null
  /** پین تصویری (بدون ویدیو) یا ویدیویی — برای UI تا تصویر تکراری نمایش داده نشود */
  mediaType?: 'image' | 'video' | null
  /** صفحهٔ مبدأ از سرور قابل خواندن نبود (فیلتر شبکه یا پستِ غیرعمومی) */
  blocked?: boolean
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** رمزگشایی سبکِ entityهای HTML برای متنِ عنوان/توضیح */
function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function metaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i')
  ]
  for (const re of patterns) {
    const m = html.match(re)
    if (m && m[1].trim()) return decodeEntities(m[1]).slice(0, 300)
  }
  return null
}

function extractOgImage(html: string): string | null {
  return metaContent(html, 'og:image') || metaContent(html, 'twitter:image')
}

/** عنوان صفحه: og:title → twitter:title → <title> */
function extractPageTitle(html: string): string | null {
  const og = metaContent(html, 'og:title') || metaContent(html, 'twitter:title')
  if (og) return og
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return t ? decodeEntities(t[1]).slice(0, 300) : null
}

/** توضیح صفحه: og:description → meta description */
function extractPageDescription(html: string): string | null {
  return metaContent(html, 'og:description') || metaContent(html, 'description')
}

interface PageMeta {
  title: string | null
  description: string | null
  image: string | null
}

/** خواندن عنوان/توضیح/تصویر یک صفحهٔ عمومی (خبر، مقاله، پست) */
async function fetchPageMeta(pageUrl: string): Promise<PageMeta> {
  try {
    const res = await fetch(pageUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000)
    })
    if (!res.ok) return { title: null, description: null, image: null }
    const type = res.headers.get('content-type') || ''
    if (!/text\/html|application\/xhtml/i.test(type)) return { title: null, description: null, image: null }
    const html = (await res.text()).slice(0, 400_000)
    return {
      title: extractPageTitle(html),
      description: extractPageDescription(html),
      image: extractOgImage(html)
    }
  } catch {
    return { title: null, description: null, image: null }
  }
}

/** بهترین mp4 قابل‌پخش در مرورگر از دلِ HTML صفحهٔ پین (JSON-escape شده)؛ نسخه‌های HEVC رد می‌شوند. */
function pickBrowserMp4(html: string): string | null {
  const raw = html.match(/https?:\\?\/\\?\/v1\.pinimg\.com\\?\/videos\\?\/[^"'\\\s]+\.mp4/g) || []
  const urls = Array.from(new Set(raw.map((s) => s.replace(/\\\//g, '/'))))
  return urls.find((u) => !/hevc|h265/i.test(u)) || null
}

/**
 * اطلاعات پین از یک fetchِ همان صفحهٔ پین (ویجت API عملاً خالی برمی‌گرداند و کند بود):
 * og:image برای کاور + تشخیص ویدیویی از videoUrls/videoDataV2 + آدرس مستقیم mp4 سازگار مرورگر.
 */
async function fetchPinterestPin(
  pinId: string
): Promise<{ url: string | null; isVideo: boolean; directVideoUrl: string | null }> {
  try {
    const res = await fetch(`https://www.pinterest.com/pin/${pinId}/`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(8000)
    })
    if (res.ok) {
      const html = await res.text()
      const url = extractOgImage(html)
      const isVideo = /"videoUrls"|"videoDataV2"|pinimg\.com\/videos\//.test(html)
      return { url, isVideo, directVideoUrl: isVideo ? pickBrowserMp4(html) : null }
    }
  } catch {
    /* بدون پوستر */
  }
  return { url: null, isVideo: false, directVideoUrl: null }
}

async function fetchOgImage(pageUrl: string): Promise<string | null> {
  try {
    const res = await fetch(pageUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(6000)
    })
    if (!res.ok) return null
    return extractOgImage(await res.text())
  } catch {
    return null
  }
}

/**
 * Turns a shared Pinterest/Instagram/direct-video link into an inline player:
 * - Pinterest  → official pin embed (assets.pinterest.com/ext/embed.html?id=PIN_ID)
 * - Instagram  → official post/reel embed (instagram.com/.../embed/)
 * - direct mp4 → native <video> playback
 * pin.it short links are resolved server-side to recover the pin id.
 */
async function resolveLink(raw: string): Promise<LinkPreview> {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('invalid-url')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('bad-protocol')
  }

  let finalUrl = parsed
  const bareHost = parsed.hostname.toLowerCase().replace(/^www\./, '')
  if (bareHost === 'pin.it') {
    try {
      const res = await fetch(parsed.toString(), {
        redirect: 'follow',
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
        }
      })
      finalUrl = new URL(res.url)
    } catch {
      /* اگر ریدایرکت باز نشد، همان لینک کوتاه می‌ماند و امبد در دسترس نخواهد بود */
    }
  }

  const host = finalUrl.hostname.toLowerCase().replace(/^www\./, '')

  // ── Pinterest ──────────────────────────────────────────────
  if (host === 'pin.it' || host.endsWith('pinimg.com') || host.includes('pinterest.')) {
    // پینترست لینک‌های متنوعی دارد: /pin/123/ یا /pin/123 یا لینک‌های کوتاه pin.it/abc
    const pinId = finalUrl.pathname.match(/\/(?:pin|sent)\/(\d+)/)?.[1] ?? null
    const pin = pinId ? await fetchPinterestPin(pinId) : null
    
    // اگر پین ویدیو باشد ولی مستقیم پخش نشود، امبدِ رسمی را می‌دهیم
    const embedUrl = pinId ? `https://assets.pinterest.com/ext/embed.html?id=${pinId}` : null
    
    return {
      platform: 'Pinterest',
      embedUrl,
      videoUrl: pin?.directVideoUrl ?? null,
      watchUrl: pinId ? `https://www.pinterest.com/pin/${pinId}/` : finalUrl.toString(),
      thumbnail: pin?.url ?? null,
      mediaType: pin ? (pin.isVideo ? 'video' : pin.url ? 'image' : null) : null
    }
  }

  // ── Instagram ──────────────────────────────────────────────
  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
    // الگوهای استاندارد و اشتراک‌گذاری شده (/reels/, /reel/, /p/, /tv/, /share/p/, /share/reel/)
    const m = finalUrl.pathname.match(/(?:\/(?:p|reel|reels|tv|share\/(?:p|reel)))\/([A-Za-z0-9_-]+)/)
    if (m) {
      const code = m[1]
      // همیشه از /p/ استفاده می‌کنیم چون برای Reel ها هم به درستی به /embed/ هدایت می‌شود
      const watchUrl = `https://www.instagram.com/p/${code}/`
      const thumbnail = await fetchOgImage(watchUrl)
      
      // برای دور زدن فیلترینگ، به‌جای لینکِ مستقیمِ اینستاگرام، از آدرسِ پروکسیِ خودمان استفاده می‌کنیم
      const proxyEmbed = `/api/link-preview/proxy?code=${code}`
      
      return {
        platform: 'Instagram',
        embedUrl: proxyEmbed,
        videoUrl: null,
        watchUrl,
        thumbnail,
        // اگر تصویرِ شاخص از سرور خوانده نشد، احتمالاً کل شبکه برای سرور مسدود است
        blocked: !thumbnail
      }
    }
    return { platform: 'Instagram', embedUrl: null, videoUrl: null, watchUrl: finalUrl.toString(), thumbnail: null }
  }

  // ── لینک مستقیم فایل ویدیو ────────────────────────────────
  if (/\.(mp4|webm|m4v|mov)(\?.*)?$/i.test(finalUrl.pathname + finalUrl.search)) {
    return { platform: 'Video', embedUrl: null, videoUrl: finalUrl.toString(), watchUrl: null, thumbnail: null }
  }

  // ── صفحهٔ عمومی (خبر، مقاله، پستِ متنی) ────────────────────
  // عنوان و توضیح صفحه خوانده می‌شود تا «افزودن با لینک» بدون پرسیدن نام
  // کار کند (ادیت و بخش اخبار از همین استفاده می‌کنند).
  const meta = await fetchPageMeta(finalUrl.toString())
  return {
    platform: null,
    embedUrl: null,
    videoUrl: null,
    watchUrl: finalUrl.toString(),
    thumbnail: meta.image,
    pageTitle: meta.title,
    pageDescription: meta.description
  }
}

/** کش در حافظهٔ سرور — کلیک مجدد روی کارت/لینک قبلی بدون شبکه، آنی باز می‌شود. */
const previewCache = new Map<string, { data: LinkPreview; ts: number }>()
const PREVIEW_CACHE_TTL = 30 * 60 * 1000

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const url = searchParams.get('url')?.trim()
  if (!url) {
    return NextResponse.json({ error: 'url is required' }, { status: 400 })
  }

  const cached = previewCache.get(url)
  if (cached && Date.now() - cached.ts < PREVIEW_CACHE_TTL) {
    return NextResponse.json(cached.data)
  }

  try {
    const preview = await resolveLink(url)
    // نتیجهٔ «در دسترس نبود» کش نمی‌شود؛ وگرنه بعد از روشن کردن VPN تا نیم
    // ساعت همان پاسخِ ناموفق برگردانده می‌شد و کاربر فکر می‌کرد هنوز خراب است.
    if (!preview.blocked) {
      if (previewCache.size > 200) previewCache.clear()
      previewCache.set(url, { data: preview, ts: Date.now() })
    }
    return NextResponse.json(preview)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
