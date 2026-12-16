import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/**
 * پروکسی برای امبد اینستاگرام:
 * این مسیر محتوای HTML امبدِ اینستاگرام را از سرور می‌گیرد و به کلاینت می‌دهد.
 * فایده: 
 * ۱. دور زدن فیلترینگ کلاینت (اگر سرور به اینستاگرام دسترسی داشته باشد).
 * ۲. تنظیمِ درستِ ریفرر و هدرهای فریم.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')

  if (!code) {
    return new Response('Instagram post code is required', { status: 400 })
  }

  const embedUrl = `https://www.instagram.com/p/${code}/embed/`

  try {
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Referer': 'https://www.instagram.com/'
      },
      signal: AbortSignal.timeout(15000)
    })

    if (!res.ok) {
      return new Response(`Failed to fetch from Instagram: ${res.status}`, { status: res.status })
    }

    let html = await res.text()

    // اصلاحِ لینک‌های داخلی اینستاگرام در HTML (اختیاری ولی برای کارکردِ بهتر دکمه‌ها مفید است)
    // html = html.replace(/href="\//g, 'href="https://www.instagram.com/')

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // اجازه دادن به نمایش در iframeِ خودمان
        'X-Frame-Options': 'ALLOWALL',
        'Content-Security-Policy': "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*"
      }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Instagram proxy error'
    return new Response(msg, { status: 500 })
  }
}
