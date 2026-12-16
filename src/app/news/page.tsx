'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Newspaper,
  Plus,
  Link as LinkIcon,
  Loader2,
  X,
  Trash2,
  ExternalLink,
  Search,
  Sparkles,
  CalendarDays,
  Rss,
  Globe,
  RefreshCw
} from 'lucide-react'
import { useToast } from '@/components/Toast'
import type { NewsItem } from '@/types'

interface LinkPreview {
  platform: string | null
  thumbnail?: string | null
  pageTitle?: string | null
  pageDescription?: string | null
  watchUrl?: string | null
  blocked?: boolean
}

const hostOf = (rawUrl: string) => {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

const faDate = (value: Date | string) => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
}

const faNum = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])

export default function NewsPage() {
  const { toast } = useToast()
  const [items, setItems] = useState<NewsItem[]>([])
  const [loading, setLoading] = useState(true)
  const [url, setUrl] = useState('')
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  const [previewFor, setPreviewFor] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [syncing, setSyncing] = useState(false)
  const syncedOnce = useRef(false)
  const previewSeq = useRef(0)

  const fetchNews = useCallback(async () => {
    try {
      const res = await fetch('/api/news')
      const data = await res.json()
      setItems(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching news:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchNews()
  }, [fetchNews])

  /** همگام‌سازی اخبار از زومیت — خودکار در نخستین بازدید و با دکمهٔ دستی */
  const syncFromZoomit = useCallback(
    async (silent = false) => {
      if (syncing) return
      setSyncing(true)
      try {
        const res = await fetch('/api/news/zoomit', { method: 'POST' })
        const data = (await res.json().catch(() => ({}))) as {
          added?: number
          total?: number
          existing?: number
          error?: string
        }
        if (!res.ok) {
          if (!silent) toast(data.error || 'همگام‌سازی با زومیت انجام نشد', 'warning')
          return
        }
        const added = data.added ?? 0
        if (added > 0) {
          void fetchNews()
          toast(`همگام‌سازی شد: ${faNum(added)} خبر جدید از زومیت`, 'success')
        } else if (!silent) {
          toast('همهٔ اخبار زومیت قبلاً اضافه شده‌اند', 'info')
        }
        syncedOnce.current = true
      } catch {
        if (!silent) toast('خطا در ارتباط با سرور', 'error')
      } finally {
        setSyncing(false)
      }
    },
    [syncing, fetchNews, toast]
  )

  // خودکار: اولین بار که صفحه باز می‌شود و خبری نیست، از زومیت بیاور
  useEffect(() => {
    if (!loading && items.length === 0 && !syncedOnce.current) {
      void syncFromZoomit(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, items.length])

  // پیش‌نمایش زندهٔ لینک: عنوان/تصویر/خلاصه از خودِ صفحه خوانده می‌شود
  useEffect(() => {
    const raw = url.trim()
    if (!/^https?:\/\//i.test(raw)) {
      setPreview(null)
      setPreviewFor('')
      setPreviewLoading(false)
      return
    }

    const seq = ++previewSeq.current
    const timer = setTimeout(async () => {
      setPreviewLoading(true)
      try {
        const res = await fetch(`/api/link-preview?url=${encodeURIComponent(raw)}`)
        const data = (await res.json()) as LinkPreview
        if (previewSeq.current !== seq) return
        setPreview(data)
        setPreviewFor(raw)
      } catch {
        if (previewSeq.current === seq) setPreview(null)
      } finally {
        if (previewSeq.current === seq) setPreviewLoading(false)
      }
    }, 650)

    return () => clearTimeout(timer)
  }, [url])

  const handleAdd = async () => {
    const raw = url.trim()
    if (!raw) {
      toast('لینک خبر را وارد کن', 'warning')
      return
    }
    if (!/^https?:\/\//i.test(raw)) {
      toast('لینک باید با https:// شروع شود', 'warning')
      return
    }
    if (adding) return

    setAdding(true)
    try {
      const fresh = previewFor === raw ? preview : null
      const res = await fetch('/api/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: raw,
          title: fresh?.pageTitle || undefined,
          imageUrl: fresh?.thumbnail || undefined,
          summary: fresh?.pageDescription || undefined,
          source: hostOf(raw) || undefined
        })
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        if (res.status === 409) {
          toast('این لینک قبلاً ثبت شده است', 'warning')
          void fetchNews()
        } else {
          toast(typeof data.error === 'string' ? data.error : 'خطا در افزودن خبر', 'error')
        }
        return
      }

      setItems((prev) => [data as NewsItem, ...prev.filter((n) => n.id !== (data as NewsItem).id)])
      setUrl('')
      setPreview(null)
      setPreviewFor('')
      toast('خبر اضافه شد', 'success')
    } catch {
      toast('خطا در ارتباط با سرور', 'error')
    } finally {
      setAdding(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/news?id=${id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast('خطا در حذف خبر', 'error')
        return
      }
      setItems((prev) => prev.filter((n) => n.id !== id))
      toast('خبر حذف شد', 'success')
    } catch {
      toast('خطا در حذف خبر', 'error')
    }
  }

  const sources = useMemo(() => {
    const set = new Set<string>()
    for (const item of items) {
      if (item.source) set.add(item.source)
      else {
        const host = hostOf(item.url)
        if (host) set.add(host)
      }
    }
    return set.size
  }, [items])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return items
    return items.filter((item) =>
      [item.title, item.summary, item.source, hostOf(item.url)]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    )
  }, [items, query])

  return (
    <div className="p-8">
      <div className="pointer-events-none fixed -top-40 -right-40 h-96 w-96 rounded-full bg-sky-600/10 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-40 -left-40 h-96 w-96 rounded-full bg-violet-600/10 blur-3xl" />

      <div className="relative mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="mb-2 flex items-center gap-3 text-3xl font-bold text-white">
            <span className="rounded-xl bg-gradient-to-br from-sky-500 to-violet-500 p-2.5 shadow-lg shadow-sky-500/25">
              <Newspaper className="h-6 w-6 text-white" />
            </span>
            اخبار سینما
          </h1>
          <p className="text-gray-400">خبرها و مطالب سینمایی را با یک لینک ذخیره کن — بقیه‌اش خودکار است</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-sm text-gray-300">
              <Rss className="h-3.5 w-3.5 text-sky-400" />
              {faNum(items.length)} خبر
            </span>
            <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-sm text-gray-300">
              <Globe className="h-3.5 w-3.5 text-violet-400" />
              {faNum(sources)} منبع
            </span>
          </div>
        </div>
        <button
          onClick={() => void syncFromZoomit()}
          disabled={syncing}
          title="آخرین اخبار سینما و تلویزیون را از زومیت بیاور"
          className="flex items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-sm font-medium text-sky-200 shadow-lg shadow-sky-500/10 transition-all hover:bg-sky-500/20 hover:shadow-sky-500/25 disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'در حال همگام‌سازی…' : 'همگام‌سازی با زومیت'}
        </button>
      </div>

      {/* افزودن خبر فقط با لینک */}
      <div className="glass-card relative mb-8 overflow-hidden p-5">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-l from-transparent via-sky-400/50 to-transparent" />
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-medium text-white">
            <Plus className="h-4 w-4 text-sky-400" />
            افزودن خبر با لینک
          </h3>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 text-[10px] text-sky-200">
            <Sparkles className="h-3 w-3" />
            عنوان و تصویر خودکار
          </span>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <LinkIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-400/80" />
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleAdd()
                }
              }}
              placeholder="https://… لینک خبر یا مقاله را اینجا بچسبان"
              className="w-full rounded-xl border border-sky-500/25 bg-white/5 py-3 pl-4 pr-10 text-white placeholder-gray-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
          <button
            onClick={handleAdd}
            disabled={adding || !url.trim()}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-sky-500 to-violet-500 px-5 py-3 font-medium text-white shadow-lg shadow-sky-500/20 transition-all hover:from-sky-400 hover:to-violet-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            افزودن خبر
          </button>
        </div>

        {/^https?:\/\//i.test(url.trim()) && (
          <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
            {previewLoading ? (
              <p className="flex items-center gap-2 text-xs text-gray-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                در حال خواندن عنوان و تصویر از لینک…
              </p>
            ) : preview && (preview.pageTitle || preview.thumbnail || preview.pageDescription) ? (
              <div className="flex items-start gap-3">
                {preview.thumbnail ? (
                  <img
                    src={preview.thumbnail}
                    alt=""
                    className="h-20 w-32 shrink-0 rounded-lg border border-white/10 object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-br from-sky-500/20 to-violet-500/20">
                    <Newspaper className="h-6 w-6 text-sky-300" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium text-white">
                    {preview.pageTitle || hostOf(url.trim()) || 'خبر'}
                  </p>
                  {preview.pageDescription && (
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-gray-400">{preview.pageDescription}</p>
                  )}
                  <p className="mt-1.5 text-[11px] text-sky-300/80">منبع: {hostOf(url.trim()) || '—'}</p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] leading-5 text-gray-500">
                عنوان این صفحه از سرور خوانده نشد؛ خبر با نام دامنه ذخیره می‌شود و بعداً هم قابل مشاهده است.
              </p>
            )}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-medium text-white">
            <Newspaper className="h-4 w-4 text-sky-400" />
            آخرین خبرها
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجو در خبرها…"
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pl-3 pr-9 text-sm text-white placeholder-gray-500 focus:border-sky-500/60 focus:outline-none"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-500 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-24 text-gray-500">
          <Loader2 className="ml-2 h-5 w-5 animate-spin text-sky-400" />
          در حال بارگذاری اخبار…
        </div>
      ) : items.length === 0 ? (
        <div className="relative py-24 text-center">
          <Newspaper className="absolute -top-2 left-1/2 h-40 w-40 -translate-x-1/2 text-white/5" />
          <Newspaper className="mx-auto mb-4 h-14 w-14 text-sky-500/60" />
          <h3 className="mb-2 text-xl font-medium text-gray-300">در حال دریافت اخبار از زومیت…</h3>
          <p className="mx-auto max-w-md text-gray-500">
            آخرین اخبار سینما و تلویزیونِ زومیت به‌صورت خودکار به اینجا اضافه می‌شود. اگر شبکه در دسترس نبود، می‌توانی
            لینک یک خبر را هم دستی در کادر بالا بچسبانی.
          </p>
          <button
            onClick={() => void syncFromZoomit()}
            disabled={syncing}
            className="mx-auto mt-6 flex items-center gap-2 rounded-xl bg-gradient-to-l from-sky-500 to-violet-500 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-sky-500/20 transition-all hover:from-sky-400 hover:to-violet-400 disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'در حال همگام‌سازی…' : 'هم‌اکنون از زومیت بیاور'}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center">
          <Search className="mx-auto mb-4 h-12 w-12 text-gray-600" />
          <h3 className="mb-2 text-lg font-medium text-gray-400">نتیجه‌ای پیدا نشد</h3>
          <p className="text-gray-500">عبارت دیگری را جستجو کن.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] transition-all duration-300 hover:-translate-y-1 hover:border-sky-400/35 hover:shadow-[0_18px_40px_-20px_rgba(56,189,248,0.55)]"
            >
              <a href={item.url} target="_blank" rel="noopener noreferrer" className="block">
                <div className="relative aspect-video overflow-hidden bg-gradient-to-br from-sky-600/25 via-violet-600/15 to-pink-600/20">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Newspaper className="h-12 w-12 text-sky-300/70" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-sky-200 backdrop-blur-sm">
                    <Rss className="h-3 w-3" />
                    {item.source || hostOf(item.url)}
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="line-clamp-2 font-medium leading-6 text-white transition-colors group-hover:text-sky-300">
                    {item.title}
                  </h3>
                  {item.summary && (
                    <p className="mt-2 line-clamp-2 text-xs leading-5 text-gray-400">{item.summary}</p>
                  )}
                  <div className="mt-3 flex items-center justify-between text-[11px] text-gray-500">
                    <span className="flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5" />
                      {faDate(item.createdAt)}
                    </span>
                    <span className="flex items-center gap-1.5 text-sky-300/90">
                      مشاهدهٔ خبر
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </a>
              <button
                onClick={() => handleDelete(item.id)}
                title="حذف خبر"
                className="absolute left-2 top-2 rounded-full bg-black/60 p-2 text-gray-300 opacity-0 backdrop-blur-sm transition-all hover:bg-red-500/90 hover:text-white group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
