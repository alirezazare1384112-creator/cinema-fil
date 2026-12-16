import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/** دامنهٔ نمایشیِ منبع خبر (بدون www) */
function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const q = searchParams.get('q')?.trim()

    if (id) {
      const item = await prisma.news.findUnique({ where: { id } })
      if (!item) {
        return NextResponse.json({ error: 'خبر پیدا نشد' }, { status: 404 })
      }
      return NextResponse.json(item)
    }

    const where: Record<string, unknown> = {}
    if (q) {
      where.OR = [
        { title: { contains: q } },
        { summary: { contains: q } },
        { source: { contains: q } }
      ]
    }

    const items = await prisma.news.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    })

    return NextResponse.json(items)
  } catch (error) {
    console.error('Error fetching news:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''

    if (!rawUrl) {
      return NextResponse.json({ error: 'لینک خبر الزامی است' }, { status: 400 })
    }

    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return NextResponse.json({ error: 'لینک نامعتبر است' }, { status: 400 })
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NextResponse.json({ error: 'لینک باید با http:// یا https:// شروع شود' }, { status: 400 })
    }

    const existing = await prisma.news.findUnique({ where: { url: rawUrl } })
    if (existing) {
      return NextResponse.json({ error: 'این لینک قبلاً در اخبار ثبت شده است', item: existing }, { status: 409 })
    }

    const title = (typeof body.title === 'string' ? body.title.trim() : '') || hostOf(rawUrl) || 'خبر'

    const item = await prisma.news.create({
      data: {
        title: title.slice(0, 300),
        url: rawUrl,
        source: (typeof body.source === 'string' && body.source.trim()) || hostOf(rawUrl),
        imageUrl: (typeof body.imageUrl === 'string' && body.imageUrl.trim()) || null,
        summary: (typeof body.summary === 'string' && body.summary.trim())?.slice(0, 600) || null,
        category: (typeof body.category === 'string' && body.category.trim()) || null
      }
    })

    return NextResponse.json(item, { status: 201 })
  } catch (error) {
    console.error('Error creating news:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json()
    const { id, ...updateData } = body

    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 })
    }

    const item = await prisma.news.update({
      where: { id },
      data: updateData
    })

    return NextResponse.json(item)
  } catch (error) {
    console.error('Error updating news:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 })
    }

    await prisma.news.delete({ where: { id } })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting news:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
