import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { fetchZoomitCinemaNews } from '@/lib/zoomit'

export const dynamic = 'force-dynamic'

/**
 * همگام‌سازی اخبار با زومیت:
 *  - از خواسته‌های آمدنی حداقل ۱۰ دقیقه فاصله گرفته می‌شود تا سایت زومیت
 *    اسپم نشود (هر بازدیدِ صفحه، یک واکشیِ سنگین HTML است).
 *  - POST  → واکشی و ذخیرهٔ خبرها (تکراری‌ها رد می‌شوند)
 *  - GET   → فقط واکشی و برگرداندنِ لیست بدون ذخیره (پیش‌نمایش)
 */
let lastSyncAt = 0
const SYNC_MIN_INTERVAL = 10 * 60 * 1000 // 10 دقیقه

const tooSoon = () => Date.now() - lastSyncAt < SYNC_MIN_INTERVAL

async function fetchItems() {
  try {
    const items = await fetchZoomitCinemaNews(12)
    return { ok: items.length > 0, items }
  } catch (error) {
    return { ok: false, items: [], error: error instanceof Error ? error.message : 'خطا در دریافت اخبار زومیت' }
  }
}

export async function GET() {
  const { ok, items, error } = await fetchItems()
  if (!ok) {
    return NextResponse.json({ error: error || 'خبری از زومیت دریافت نشد' }, { status: 502 })
  }
  return NextResponse.json({ items })
}

export async function POST() {
  if (tooSoon()) {
    const waitSec = Math.ceil((SYNC_MIN_INTERVAL - (Date.now() - lastSyncAt)) / 1000)
    return NextResponse.json(
      { error: `همگام‌سازی اخیر انجام شده؛ ${Math.round(waitSec / 60)} دقیقه دیگر دوباره تلاش کن` },
      { status: 429 }
    )
  }

  const { ok, items, error } = await fetchItems()
  if (!ok) {
    return NextResponse.json({ error: error || 'خبری از زومیت دریافت نشد' }, { status: 502 })
  }

  let added = 0
  const created: { title: string; url: string }[] = []
  const existingUrls: string[] = []

  for (const item of items) {
    await new Promise((r) => setTimeout(r, 120)) // ادب با سایت مبدأ
    const existing = await prisma.news.findUnique({ where: { url: item.url } })
    if (existing) {
      existingUrls.push(item.url)
      continue
    }
    await prisma.news.create({
      data: {
        title: item.title.slice(0, 300),
        url: item.url,
        source: 'زومیت',
        imageUrl: item.imageUrl,
        summary: item.summary ? item.summary.slice(0, 600) : null,
        category: 'سینما و تلویزیون'
      }
    })
    added++
    created.push({ title: item.title, url: item.url })
  }

  lastSyncAt = Date.now()
  return NextResponse.json({ added, total: items.length, existing: existingUrls.length, created })
}
