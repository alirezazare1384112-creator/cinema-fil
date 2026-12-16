'use client'

import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Sparkles, TrendingUp, Film, Tv, ArrowUpDown, CalendarDays, Layers, RefreshCw, WifiOff, Database, Check, X, ChevronDown } from 'lucide-react'
import SearchBar from '@/components/SearchBar'
import MediaPreviewModal from '@/components/MediaPreviewModal'
import RatingsBadge from '@/components/RatingsBadge'
import { getPosterURL, genreLabels } from '@/lib/tmdb'
import { prefetchDetails } from '@/lib/details-cache'
import { sharedJson } from '@/lib/api-cache'
import type { Media, TMDBMovie, TMDBTVShow } from '@/types'

interface GenreOption {
  slug: string
  name: string
  type: 'movie' | 'tv'
  count: number
}

type SortBy = 'popularity' | 'rating' | 'year' | 'title'
type TypeFilter = 'all' | 'movie' | 'tv'

/** اعداد فارسی برای نمایش تعداد ژانرها */
const faNum = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])

const SORT_MAP: Record<SortBy, string> = {
  popularity: 'popular',
  rating: 'imdb_rate',
  year: 'release',
  title: 'newest'
}

/** گزینه‌های مرتب‌سازی — برای منوی کشویی سفارشی */
const SORT_OPTIONS: { key: SortBy; label: string; hint: string }[] = [
  { key: 'popularity', label: 'پرطرفدارترین', hint: 'بر اساس استقبالِ تماشاگران' },
  { key: 'rating', label: 'بالاترین امتیاز', hint: 'نمرهٔ IMDb' },
  { key: 'year', label: 'جدیدترین', hint: 'تازه‌ترین انتشار' },
  { key: 'title', label: 'نام فیلم', hint: 'مرتب‌سازی الفبایی' }
]

export default function DiscoverPage() {
  const [items, setItems] = useState<(TMDBMovie | TMDBTVShow)[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [isLoading, setIsLoading] = useState(true)
  const [trendingError, setTrendingError] = useState('')
  const [previewItem, setPreviewItem] = useState<(TMDBMovie | TMDBTVShow) | null>(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [activeFilter, setActiveFilter] = useState<TypeFilter>('all')
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<SortBy>('popularity')
  const [savedMedia, setSavedMedia] = useState<Media[]>([])
  const [genreOptions, setGenreOptions] = useState<GenreOption[]>([])
  /** باز/بسته بودن منوی کشوییِ مرتب‌سازی */
  const [sortOpen, setSortOpen] = useState(false)
  /** داده از کش ذخیره‌شده آمده چون منبع در دسترس نبود */
  const [fromCache, setFromCache] = useState(false)
  /** نتیجهٔ سنجش سلامت منبع برای پیام دقیق خطا */
  const [sourceInfo, setSourceInfo] = useState<{ ok: boolean; source: string; error?: string } | null>(null)
  /** برای لغو درخواست‌های قدیمی هنگام عوض کردن سریع فیلتر/ژانر */
  const requestRef = useRef(0)

  const fetchPage = async (
    type: TypeFilter,
    pageNum: number,
    signal?: AbortSignal
  ): Promise<{ results: (TMDBMovie | TMDBTVShow)[]; hasMore: boolean; stale: boolean }> => {
    const params = new URLSearchParams({
      action: 'list',
      type,
      page: String(pageNum),
      sortby: SORT_MAP[sortBy]
    })
    if (selectedGenre) params.set('genre', selectedGenre)

    const response = await fetch(`/api/f2m?${params.toString()}`, { signal })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(data?.error || 'خطا در دریافت محتوا')
    }
    return { results: data.results || [], hasMore: Boolean(data.hasMore), stale: Boolean(data.stale) }
  }

  /** پیام دقیق: شبکه/اینترنت قطع است یا منبع اصلی جواب نمی‌دهد؟ */
  const probeHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/f2m?action=health', { cache: 'no-store' })
      const data = await res.json()
      setSourceInfo({ ok: Boolean(data?.ok), source: String(data?.source || ''), error: data?.error })
    } catch {
      setSourceInfo({ ok: false, source: '', error: 'سرور داخلی پاسخ نداد' })
    }
  }, [])

  const fetchTrending = async (reset: boolean, requestedPage?: number) => {
    const requestId = ++requestRef.current
    setIsLoading(true)
    setTrendingError('')
    try {
      const nextPage = reset ? 1 : requestedPage || page
      const types: TypeFilter[] = activeFilter === 'all' ? ['movie', 'tv'] : [activeFilter]

      const parts = await Promise.all(types.map((t) => fetchPage(t, nextPage)))
      if (requestId !== requestRef.current) return
      const merged = parts.flatMap((part) => part.results)
      setHasMore(parts.some((part) => part.hasMore))
      setFromCache(parts.some((part) => part.stale))

      const seen = new Set<string>()
      const unique = merged.filter((item) => {
        const key = `${item.media_type || ('title' in item ? 'movie' : 'tv')}-${item.id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

      setItems((prev) => {
        if (reset || nextPage === 1) return unique
        const prevKeys = new Set(prev.map((i) => `${i.media_type || ('title' in i ? 'movie' : 'tv')}-${i.id}`))
        return [...prev, ...unique.filter((i) => {
          const k = `${i.media_type || ('title' in i ? 'movie' : 'tv')}-${i.id}`
          return !prevKeys.has(k)
        })]
      })
    } catch (error) {
      if (requestId !== requestRef.current) return
      console.error('Error fetching content:', error)
      setTrendingError(error instanceof Error ? error.message : 'خطا در دریافت محتوا')
      // آیتم‌های قبلی حفظ می‌شوند تا یک خطای موقت صفحه را خالی نکند
      void probeHealth()
    } finally {
      if (requestId === requestRef.current) setIsLoading(false)
    }
  }

  /** تلاش دوباره با دور زدن کش سلامت منبع */
  const retryNow = async () => {
    setSourceInfo(null)
    try {
      await fetch('/api/f2m?action=health&force=1', { cache: 'no-store' })
    } catch {
      /* بی‌اهمیت — خودِ بارگذاری نتیجه را نشان می‌دهد */
    }
    setPage(1)
    void fetchTrending(true, 1)
  }

  const fetchSavedMedia = async () => {
    try {
      const data = await sharedJson<Media[]>('/api/media')
      setSavedMedia(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching saved media:', error)
    }
  }

  useEffect(() => {
    fetchTrending(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilter, selectedGenre, sortBy])

  useEffect(() => {
    fetchSavedMedia()
  }, [])

  useEffect(() => {
    fetch('/api/f2m?action=genres')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('genres'))))
      .then((data) => setGenreOptions(Array.isArray(data?.genres) ? data.genres : []))
      .catch(() => setGenreOptions([]))
  }, [])

  const loadMore = () => {
    const next = page + 1
    setPage(next)
    fetchTrending(false, next)
  }

  const handleSearchSelect = (item: TMDBMovie | TMDBTVShow) => {
    setPreviewItem(item)
    setIsPreviewOpen(true)
  }

  /** بستن منوی مرتب‌سازی با کلیک بیرون یا کلید Escape */
  useEffect(() => {
    if (!sortOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('[data-sort-menu]')) setSortOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSortOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [sortOpen])

  const getTitle = (item: TMDBMovie | TMDBTVShow) => 'title' in item ? item.title : item.name

  const getYear = (item: TMDBMovie | TMDBTVShow) => {
    const date = 'release_date' in item ? item.release_date : item.first_air_date
    return date?.split('-')[0] || ''
  }

  const getType = (item: TMDBMovie | TMDBTVShow) => item.media_type || ('title' in item ? 'movie' : 'tv')

  const isMediaSaved = (tmdbId: number) => savedMedia.some((m) => m.tmdbId === tmdbId)

  const availableGenres = useMemo(() => {
    const wantedType = activeFilter === 'all' ? null : activeFilter
    const list = genreOptions.filter((genre) => !wantedType || genre.type === wantedType)
    const seen = new Set<string>()
    return list.filter((genre) => {
      if (seen.has(genre.slug)) return false
      seen.add(genre.slug)
      return true
    })
  }, [genreOptions, activeFilter])

  const selectedGenreName =
    availableGenres.find((genre) => genre.slug === selectedGenre)?.name || ''

  /** گزینهٔ مرتب‌سازیِ فعال — برای نمایش روی دکمهٔ کشویی */
  const activeSort = SORT_OPTIONS.find((option) => option.key === sortBy) || SORT_OPTIONS[0]

  const visibleItems = useMemo(() => {
    const sorted = [...items]
    switch (sortBy) {
      case 'rating':
        sorted.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))
        break
      case 'year': {
        const y = (i: TMDBMovie | TMDBTVShow) => Number(getYear(i)) || 0
        sorted.sort((a, b) => y(b) - y(a))
        break
      }
      case 'title': {
        const t = (i: TMDBMovie | TMDBTVShow) => getTitle(i).toLowerCase()
        sorted.sort((a, b) => t(a).localeCompare(t(b), 'fa'))
        break
      }
      default:
        sorted.sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    }
    return sorted
  }, [items, sortBy])

  const handleSelectGenre = (slug: string) => {
    setPage(1)
    setSelectedGenre((prev) => (prev === slug ? null : slug))
  }

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white mb-2 flex items-center gap-3">
          <Sparkles className="w-8 h-8 text-violet-400" />
          کشف
        </h1>
        <p className="text-gray-400">جستجو و کشف فیلم و سریال از سایت آنلاین — به‌همراه ژانر، مرتب‌سازی و جزئیات</p>
      </div>

      <div className="flex justify-center mb-8">
        <SearchBar
          onSelect={handleSearchSelect}
          placeholder="جستجوی فیلم و سریال در سایت آنلاین..."
        />
      </div>

      {fromCache && items.length > 0 && (
        <div className="mb-6 px-4 py-3 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-200 text-sm flex items-start gap-3">
          <Database className="w-4 h-4 mt-0.5 shrink-0" />
          <p className="flex-1">
            منبع کشف الان پاسخ نمی‌دهد؛ این فهرست از آخرین نسخهٔ ذخیره‌شده نمایش داده می‌شود و ممکن است تازه نباشد.
          </p>
          <button
            onClick={retryNow}
            disabled={isLoading}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            تلاش دوباره
          </button>
        </div>
      )}

      {trendingError && items.length === 0 && (
        <div className="mb-8 px-5 py-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-sm flex items-start gap-3">
          <WifiOff className="w-5 h-5 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="font-medium">
              {sourceInfo && !sourceInfo.ok ? 'منبع کشف در دسترس نیست' : 'دریافت فهرست ناموفق بود'}
            </p>
            <p className="text-amber-200/70 mt-1">{trendingError}</p>
            <p className="text-amber-200/60 mt-2 text-xs leading-relaxed">
              {sourceInfo && !sourceInfo.ok
                ? `منبع فعال: ${sourceInfo.source || 'نامشخص'} — ${sourceInfo.error || 'بدون پاسخ'}. منابع جایگزین به‌صورت خودکار امتحان شدند؛ اگر آدرس‌های پشتیبان داری، در فایل .env مقدار F2M_BASES را با کاما جدا کن.`
                : 'این خطا موقتی است. دوباره تلاش کن؛ اگر تکرار شد اتصال اینترنت یا فیلترشکن را بررسی کن.'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                onClick={retryNow}
                disabled={isLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-xs transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                تلاش دوباره
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center mb-6">
        {([
          { key: 'all', label: 'همه', icon: TrendingUp },
          { key: 'movie', label: 'فیلم‌ها', icon: Film },
          { key: 'tv', label: 'سریال‌ها', icon: Tv }
        ] as { key: TypeFilter; label: string; icon: typeof Film }[]).map((filter) => (
          <button
            key={filter.key}
            onClick={() => { setActiveFilter(filter.key); setSelectedGenre(null); setPage(1) }}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
              activeFilter === filter.key
                ? 'bg-violet-500 text-white'
                : 'bg-white/5 text-gray-400 hover:bg-white/10'
            }`}
          >
            <filter.icon className="w-4 h-4" />
            {filter.label}
          </button>
        ))}

        <div className="flex-1" />

        <div className="flex items-center gap-2" data-sort-menu>
          <ArrowUpDown className="hidden w-4 h-4 text-gray-500 sm:block" />

          <div className="relative">
            <button
              type="button"
              onClick={() => setSortOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              aria-label="مرتب‌سازی نتایج"
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 ${
                sortOpen
                  ? 'border-violet-400/60 bg-violet-500/15 text-white shadow-[0_0_18px_-6px_rgba(139,92,246,0.9)]'
                  : 'border-white/10 bg-white/5 text-white hover:border-violet-400/50 hover:bg-white/[0.09]'
              }`}
            >
              <span className="hidden text-[11px] font-medium text-gray-500 sm:block">مرتب‌سازی</span>
              <span className="font-medium">{activeSort.label}</span>
              <ChevronDown
                className={`h-4 w-4 text-gray-400 transition-transform duration-200 ${sortOpen ? 'rotate-180 text-violet-300' : ''}`}
              />
            </button>

            {sortOpen && (
              <ul
                role="listbox"
                aria-label="مرتب‌سازی نتایج"
                className="absolute left-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-white/10 bg-[#12121a]/95 p-1.5 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.95)] backdrop-blur-xl"
              >
                {SORT_OPTIONS.map((option) => {
                  const active = sortBy === option.key
                  return (
                    <li key={option.key}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSortBy(option.key)
                          setPage(1)
                          setSortOpen(false)
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-right transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 ${
                          active
                            ? 'bg-violet-500/20 text-white'
                            : 'text-gray-300 hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{option.label}</span>
                          <span
                            className={`mt-0.5 block text-[10px] ${active ? 'text-violet-200/80' : 'text-gray-500'}`}
                          >
                            {option.hint}
                          </span>
                        </span>
                        {active && <Check className="h-4 w-4 shrink-0 text-violet-300" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </div>

      {availableGenres.length > 0 && (
        <div className="mb-8 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.06] via-white/[0.03] to-white/[0.02] p-4 shadow-[0_18px_40px_-30px_rgba(0,0,0,0.9)] sm:p-5">
          {/* سربرگ: آیکون + عنوان + شمارنده + دکمهٔ حذف فیلتر فعال */}
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-pink-500 shadow-lg shadow-violet-500/30">
              <Layers className="h-4 w-4 text-white" />
            </span>
            <div className="leading-tight">
              <h2 className="text-sm font-semibold text-white">فیلتر ژانر</h2>
              <p className="mt-0.5 text-[11px] text-gray-500">
                برای محدود کردن فهرست، یک ژانر را انتخاب کن
              </p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-gray-400">
              {faNum(availableGenres.length)} ژانر
            </span>

            <div className="flex-1" />

            {selectedGenre && (
              <button
                onClick={() => { setSelectedGenre(null); setPage(1) }}
                className="flex items-center gap-1.5 rounded-full border border-pink-400/40 bg-pink-500/15 px-3 py-1.5 text-[12px] font-medium text-pink-200 transition-colors hover:bg-pink-500/25"
              >
                <X className="h-3.5 w-3.5" />
                حذف فیلتر «{selectedGenreName}»
              </button>
            )}
          </div>

          {/* چیپ‌های ژانر */}
          <div className="flex flex-wrap gap-2">
            {availableGenres.map((genre) => {
              const active = selectedGenre === genre.slug
              const count = typeof genre.count === 'number' && genre.count > 0 ? genre.count : null
              return (
                <button
                  key={`${genre.type}-${genre.slug}`}
                  onClick={() => handleSelectGenre(genre.slug)}
                  aria-pressed={active}
                  className={`group/g inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 ${
                    active
                      ? 'border-transparent bg-gradient-to-l from-violet-500 via-fuchsia-500 to-pink-500 text-white shadow-[0_8px_22px_-8px_rgba(139,92,246,0.95)]'
                      : 'border-white/10 bg-white/[0.04] text-gray-300 hover:-translate-y-0.5 hover:border-violet-400/50 hover:bg-white/[0.09] hover:text-white hover:shadow-[0_8px_18px_-12px_rgba(139,92,246,0.8)]'
                  }`}
                >
                  {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  <span>{genre.name}</span>
                  {count !== null && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums transition-colors ${
                        active
                          ? 'bg-white/20 text-white/90'
                          : 'bg-white/[0.06] text-gray-500 group-hover/g:bg-white/10 group-hover/g:text-gray-400'
                      }`}
                    >
                      {faNum(count)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <section>
        <h2 className="text-xl font-bold text-white mb-6 flex items-center justify-between">
          <span>
            {activeFilter === 'all' ? 'پرطرفدارهای الان' : activeFilter === 'movie' ? 'فیلم‌های پرطرفدار' : 'سریال‌های پرطرفدار'}
            {selectedGenre && selectedGenreName ? ` — ${selectedGenreName}` : ''}
          </span>
          <span className="text-sm font-normal text-gray-500">{visibleItems.length} عنوان</span>
        </h2>

        {isLoading && items.length === 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="aspect-[2/3] rounded-xl bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="text-center py-16">
            <Sparkles className="w-12 h-12 text-gray-600 mx-auto mb-4" />
            <p className="text-gray-400">
              {trendingError
                ? 'این فهرست بارگذاری نشد — دوباره تلاش کن یا فیلتر دیگری انتخاب کن'
                : selectedGenre && selectedGenreName
                  ? `عنوانی از ژانر «${selectedGenreName}» پیدا نشد`
                  : 'محتوا در دسترس نیست'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6">
            {visibleItems.map((item, index) => {
              const saved = isMediaSaved(item.id)
              const title = getTitle(item)
              const year = getYear(item)
              const type = getType(item)

              return (
                <div
                  key={`${type}-${item.id}-${index}`}
                  className="glass-card overflow-hidden group hover:scale-[1.02] transition-all duration-300 cursor-pointer"
                  onMouseEnter={() => prefetchDetails(item)}
                  onClick={() => {
                    setPreviewItem(item)
                    setIsPreviewOpen(true)
                  }}
                >
                  <div className="aspect-[2/3] relative">
                    <img
                      src={getPosterURL(item.poster_path)}
                      alt={title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" loading="lazy" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />

                    <div className="absolute top-2 right-2 flex flex-col gap-1 items-end">
                      {/* نمرهٔ IMDb واقعی از OMDb — با lazy loading و کشِ localStorage */}
                      <RatingsBadge
                        title={title}
                        year={year || null}
                        type={type as 'movie' | 'tv'}
                        fallbackRating={item.vote_average}
                      />
                    </div>

                    {saved && (
                      <div className="absolute top-2 left-2 px-2 py-1 rounded-full bg-green-500/80 backdrop-blur-sm">
                        <span className="text-xs font-medium text-white">ذخیره شده</span>
                      </div>
                    )}

                    <div className="absolute top-10 left-2 px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 bg-black/50 backdrop-blur-sm
                      text-sky-300">
                      {type === 'movie' ? <Film className="w-3 h-3" /> : <Tv className="w-3 h-3 text-pink-300" />}
                      {type === 'movie' ? 'فیلم' : 'سریال'}
                    </div>

                    <div className="absolute bottom-0 left-0 right-0 p-4">
                      <p className="font-medium text-white truncate">{title}</p>
                      <div className="flex items-center gap-2 mt-1 text-sm text-gray-400">
                        {year && <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{year}</span>}
                        {genreLabels(item.genre_ids, item.genre_names).slice(0, 2).map((g) => (
                          <span key={g} className="text-xs text-gray-500">{g}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {hasMore && visibleItems.length > 0 && (
          <div className="flex justify-center mt-8">
            <button
              onClick={loadMore}
              disabled={isLoading}
              className="px-6 py-2.5 bg-white/10 rounded-xl text-white font-medium hover:bg-white/20 transition-colors disabled:opacity-50 inline-flex items-center gap-2"
            >
              {isLoading ? 'در حال بارگذاری...' : 'بیشتر'}
            </button>
          </div>
        )}
      </section>

      <MediaPreviewModal
        item={previewItem}
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        onAdded={(m) =>
          setSavedMedia((prev) => (prev.find((x) => x.id === m.id) ? prev : [m, ...prev]))
        }
      />
    </div>
  )
}