import { NextRequest, NextResponse } from 'next/server'
import { fetchRatings } from '@/lib/omdb'
import { getImdbRating } from '@/lib/imdb'

export const dynamic = 'force-dynamic'

/**
 * دریافت نمرات IMDb / Rotten Tomatoes / Metacritic.
 *
 * پارامترهای درخواست:
 *   imdbId=tt1375666                 → دقیق‌ترین حالت (ترجیحاً از TMDB external_ids)
 *   title=Inception&year=2010&type=movie  → جستجو در OMDb یا IMDb
 *   apiKey=xxx                       → اختیاری، وگرنه از .env خوانده می‌شود
 *   fallbackRating=8.8               → اگر هیچ منبعی جواب نداد، همین مقدار نمایش داده می‌شود
 *
 * ترتیب منابع (تا همهٔ فیلم‌ها نمره داشته باشند، حتی بدون کلید):
 *   ۱. OMDb  (اگر کلید باشد — IMDb + RT + Metacritic)
 *   ۲. IMDb مستقیم (suggest + GraphQL، بدون کلید — فقط نمرهٔ IMDb)
 *   ۳. vote_average سایت فیلم (تقریبی، با نشان ~)
 *
 * پاسخ:
 *   { imdb: 8.8, rottenTomatoes: 87, metacritic: 74, imdbId: "tt1375666",
 *     source: "omdb" | "imdb" | "fallback" | "none" }
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)

    const imdbId = searchParams.get('imdbId') || null
    const title = searchParams.get('title') || ''
    const year = searchParams.get('year') || ''
    const rawType = searchParams.get('type')
    const type: 'movie' | 'tv' | null =
      rawType === 'movie' ? 'movie' : rawType === 'tv' ? 'tv' : null
    const fallbackRating = parseFloat(searchParams.get('fallbackRating') || '0') || 0

    if (!imdbId && !title) {
      return NextResponse.json({ error: 'title یا imdbId لازم است' }, { status: 400 })
    }

    // کلید اولویت با localStorage کاربر، بعد .env سرور
    const apiKey = searchParams.get('apiKey') || process.env.OMDB_API_KEY || ''

    // ۱) OMDb — اگر کلید باشد (نمرهٔ IMDb + Rotten Tomatoes + Metacritic)
    if (apiKey) {
      const ratings = await fetchRatings({ apiKey, imdbId, title, year, type })
      if (ratings) return NextResponse.json(ratings)
    }

    // ۲) ارتباط مستقیم با IMDb — بدون کلید، همیشه در دسترس
    try {
      const imdb = await getImdbRating({ imdbId, title, year, type })
      if (imdb) {
        return NextResponse.json({
          imdb: imdb.rating,
          imdbId: imdb.imdbId,
          source: 'imdb'
        })
      }
    } catch (error) {
      // خطای موقت IMDb نباید کل نمایش نمره را از بین ببرد
      console.error('IMDb direct lookup failed:', error)
    }

    // ۳) نمرهٔ تقریبیِ سایت فیلم
    if (fallbackRating > 0) {
      return NextResponse.json({
        imdb: Math.round(fallbackRating * 10) / 10,
        source: 'fallback'
      })
    }
    return NextResponse.json({ source: 'none' })
  } catch (error) {
    console.error('Ratings API error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'خطای داخلی سرور' },
      { status: 500 }
    )
  }
}
