import { NextRequest, NextResponse } from 'next/server'
import {
  fetchDetails,
  fetchGenres,
  fetchList,
  getF2MHealth,
  resolveDetailUrl,
  type F2MSort,
  type F2MType
} from '@/lib/f2m'

export const dynamic = 'force-dynamic'

const SORTS: F2MSort[] = ['newest', 'modified', 'popular', 'imdb_rate', 'release']

/** خطاهای منبع را به پیام فارسیِ قابل‌فهم + کدِ ماشینی تبدیل می‌کند */
function classifyError(error: unknown): { code: string; message: string; retryable: boolean; status: number } {
  const raw = error instanceof Error ? error.message : ''
  if (/کد 40[13]|کد 429/.test(raw)) {
    return {
      code: 'blocked',
      message: 'منبع کشف دسترسی این برنامه را محدود کرده (فیلتر/محدودیت نرخ درخواست).',
      retryable: true,
      status: 503
    }
  }
  if (/timeout|پاسخ نداد/i.test(raw)) {
    return {
      code: 'timeout',
      message: 'منبع کشف در زمان مقرر پاسخ نداد.',
      retryable: true,
      status: 504
    }
  }
  if (/در دسترس نیست|برقرار نشد|قابل‌خواندن|ناموفق/i.test(raw)) {
    return {
      code: 'unreachable',
      message: 'ارتباط با منبع کشف برقرار نشد (اینترنت، فیلترینگ یا قطعی موقت منبع).',
      retryable: true,
      status: 502
    }
  }
  if (/آدرس|نامعتبر/.test(raw)) {
    return { code: 'bad_request', message: raw || 'درخواست نامعتبر است', retryable: false, status: 400 }
  }
  return {
    code: 'unknown',
    message: raw || 'خطا در ارتباط با منبع کشف',
    retryable: true,
    status: 502
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action')

    switch (action) {
      case 'health': {
        const health = await getF2MHealth(searchParams.get('force') === '1')
        return NextResponse.json(health)
      }

      case 'list': {
        const type = (searchParams.get('type') as F2MType) || 'all'
        const genre = searchParams.get('genre') || undefined
        const query = searchParams.get('q') || undefined
        const page = parseInt(searchParams.get('page') || '1', 10) || 1
        const rawSort = searchParams.get('sortby') as F2MSort | null
        const sortby = rawSort && SORTS.includes(rawSort) ? rawSort : 'popular'

        const result = await fetchList({ type, genre, sortby, page, query })
        return NextResponse.json(result)
      }

      case 'genres': {
        const genres = await fetchGenres()
        return NextResponse.json({ genres })
      }

      case 'details': {
        const url = searchParams.get('url')
        if (!url) {
          return NextResponse.json({ error: 'آدرس مورد نیاز است', code: 'bad_request', retryable: false }, { status: 400 })
        }
        const details = await fetchDetails(url)
        return NextResponse.json(details)
      }

      case 'links': {
        // آدرسِ دقیق را داریم؟ سریع. نداریم؟ با عنوان + سال پیدا می‌کنیم.
        const knownUrl = searchParams.get('detailUrl') || ''
        const title = searchParams.get('title') || ''
        const year = searchParams.get('year') || ''
        const mediaType = searchParams.get('mediaType') || ''

        const url = knownUrl || (await resolveDetailUrl(title, year, mediaType))
        if (!url) {
          return NextResponse.json(
            { error: 'این عنوان در منبع کشف پیدا نشد', code: 'not_found', retryable: false },
            { status: 404 }
          )
        }

        const details = await fetchDetails(url)
        return NextResponse.json({ ...details, detailUrl: url })
      }

      default:
        return NextResponse.json({ error: 'درخواست نامعتبر است', code: 'bad_request', retryable: false }, { status: 400 })
    }
  } catch (error) {
    console.error('F2M API error:', error)
    const info = classifyError(error)
    return NextResponse.json(
      { error: info.message, code: info.code, retryable: info.retryable },
      { status: info.status }
    )
  }
}
