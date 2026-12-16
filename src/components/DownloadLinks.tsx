'use client'

import { useState } from 'react'
import {
  Download,
  Subtitles,
  Copy,
  Check,
  Play,
  X,
  MonitorPlay,
  Layers,
  Sparkles,
  Globe
} from 'lucide-react'
import {
  pickPlayable,
  isHevcQuality,
  isBrowserPlayable,
  buildSeries,
  type PlayCandidate
} from '@/lib/playable'
import SeriesStream from '@/components/SeriesStream'

export interface DownloadItem {
  group: string
  quality: string
  url: string
}

export interface SubtitleLink {
  label: string
  url: string
}

const faNum = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d])

/**
 * لینک دانلود از مسیرِ خودِ برنامه می‌رود (`/api/play?…&download=1`).
 *
 * لینکِ مستقیمِ سایت مبدأ را مرورگر باید خودش بگیرد؛ مرورگر معمولاً پشتِ
 * فیلترشکنِ سیستم (Psiphon و…) است و همان دامنه را رد می‌کند → دانلود با
 * خطای «۰ بایت» شکست می‌خورد. سرور (Node) از پروکسی سیستم استفاده نمی‌کند،
 * پس فایل را می‌گیرد و با هدر `attachment` به مرورگر تحویل می‌دهد.
 */
function proxiedDownload(url: string): string {
  return /^https?:\/\//i.test(url) ? `/api/play?url=${encodeURIComponent(url)}&download=1` : url
}

/** رنگ‌بندی هر گروه بر اساس نوع نسخه (دوبله / زیرنویس / زبان اصلی / سایر) */
function groupTone(group: string) {
  if (/زیرنویس/.test(group)) {
    return {
      text: 'text-sky-300',
      dot: 'bg-sky-400',
      ring: 'border-sky-400/25',
      glow: 'from-sky-500/20 via-sky-500/10 to-transparent',
      badge: 'bg-sky-500/15 border-sky-400/25 text-sky-200'
    }
  }
  if (/دوبله/.test(group)) {
    return {
      text: 'text-violet-300',
      dot: 'bg-violet-400',
      ring: 'border-violet-400/25',
      glow: 'from-violet-500/20 via-violet-500/10 to-transparent',
      badge: 'bg-violet-500/15 border-violet-400/25 text-violet-200'
    }
  }
  if (/زبان اصلی|original|english/i.test(group)) {
    return {
      text: 'text-amber-300',
      dot: 'bg-amber-400',
      ring: 'border-amber-400/25',
      glow: 'from-amber-500/20 via-amber-500/10 to-transparent',
      badge: 'bg-amber-500/15 border-amber-400/25 text-amber-200'
    }
  }
  return {
    text: 'text-emerald-300',
    dot: 'bg-emerald-400',
    ring: 'border-emerald-400/25',
    glow: 'from-emerald-500/20 via-emerald-500/10 to-transparent',
    badge: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-200'
  }
}

/**
 * کاشیِ «دانلود + کپی» — مشترک بین نمای فیلم و نمای فصل/نسخهٔ سریال.
 * گرادیان سبز، آیکون برجسته و بازخوردِ hover (بالا آمدن + هالهٔ نور).
 */
function DownloadTile({
  quality,
  url,
  copied,
  onCopy,
  onDownloadStart
}: {
  quality: string
  url: string
  copied: boolean
  onCopy: (url: string) => void
  onDownloadStart?: (url: string, quality: string) => void
}) {
  return (
    <div
      className="group/tile relative flex items-stretch overflow-hidden rounded-xl border border-emerald-400/25
                 bg-gradient-to-br from-emerald-500/[0.18] via-emerald-500/[0.08] to-teal-500/[0.04]
                 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300/60
                 hover:shadow-[0_10px_28px_-10px_rgba(16,185,129,0.65)]"
    >
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-transparent via-white/[0.03] to-transparent opacity-0 group-hover/tile:opacity-100 transition-opacity" />
      <a
        href={proxiedDownload(url)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onDownloadStart?.(url, quality)}
        title={`دانلود ${quality}`}
        className="relative flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg
                     bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-md shadow-emerald-500/30
                     transition-transform duration-200 group-hover/tile:scale-110"
        >
          <Download className="w-3.5 h-3.5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[12px] font-semibold text-white">{quality}</span>
          <span className="block text-[10px] font-medium text-emerald-200/70">دانلود</span>
        </span>
      </a>
      <button
        onClick={() => onCopy(url)}
        title={copied ? 'کپی شد' : 'کپی لینک مستقیم'}
        className="relative flex w-8 shrink-0 items-center justify-center border-r border-emerald-400/20
                   text-emerald-300/70 transition-colors hover:bg-emerald-400/20 hover:text-emerald-100"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  )
}

interface DownloadLinksProps {
  downloads?: DownloadItem[]
  subtitles?: SubtitleLink[]
  /** لینک مستقیم تریلر (معمولاً MP4) */
  trailer?: string | null
  /** کلید تریلر یوتیوب */
  trailerKey?: string
  title?: string
  posterSrc?: string | null
  className?: string
  /** فراخوانی وقتی کاربر روی هر لینک دانلود کلیک می‌کند —
   *  برای فعال‌کردنِ «اگه دانلود تمام شد، فایل رو پیوند بده» UI در مودال کتابخانه */
  onDownloadStart?: (url: string, quality: string) => void
}

/**
 * بلوک «پخش آنلاین + لینک دانلود + زیرنویس + تریلر» — هم در پیش‌نمایشِ کشف و
 * هم در پنجرهٔ رسانهٔ کتابخانه استفاده می‌شود تا ظاهر و رفتار یکسان بماند.
 *
 * پخش آنلاین حالا انتخابِ کیفیت دارد: همهٔ نسخه‌های قابل‌پخش به‌صورت چیپ
 * نمایش داده می‌شوند و کاربر قبل از شروع (و حتی وسطِ پخش) کیفیت را عوض می‌کند.
 */
export default function DownloadLinks({
  downloads,
  subtitles,
  trailer,
  trailerKey,
  title,
  posterSrc,
  className = '',
  onDownloadStart
}: DownloadLinksProps) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null)
  const [playingUrl, setPlayingUrl] = useState<string | null>(null)
  const [streaming, setStreaming] = useState<{ group: string; quality: string; url: string } | null>(null)
  const [streamBusy, setStreamBusy] = useState(false)
  const [subsOn, setSubsOn] = useState(false)
  const [playError, setPlayError] = useState('')
  /** کیفیتی که کاربر انتخاب کرده است (قبل از شروع پخش) */
  const [pickedUrl, setPickedUrl] = useState<string | null>(null)

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(url)
      setTimeout(() => setCopiedUrl((prev) => (prev === url ? null : prev)), 1600)
    } catch {
      // مرورگر اجازهٔ کپی نداد
    }
  }

  const youtubeKey =
    trailerKey || (trailer ? (trailer.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|embed\/)([\w-]{6,})/) || [])[1] : undefined)
  const trailerMp4 = !youtubeKey && trailer && !trailer.includes('youtube') ? trailer : null
  const subtitleLinks = subtitles || []

  // سریال یا فیلم؟ اگر لینک‌ها قسمت‌دار باشند، بخش پخش آنلاین به
  // «فصل / نسخه / قسمت» تبدیل می‌شود تا همهٔ قسمت‌ها قابل تماشا باشند.
  const series = buildSeries(downloads)
  // فقط وقتی «لیست قسمت» واقعی داریم (دست‌کم دو قسمت در یک نسخه) سریال حساب می‌شود؛
  // فیلمی که برچسب کیفیتش عددی است نباید اشتباهی سریال شود.
  const isSeries = series.seasons.some((s) => s.variants.some((v) => v.episodes.length >= 2))

  // گروه‌بندی بر اساس نوع نسخه / فصل — برای سریال لازم نیست، چون نمایش
  // فصل/نسخه از همان ساختار buildSeries می‌آید (۳۰۰ لینک = ۳۰۰ آبجکت اضافه).
  const groups: { group: string; items: { quality: string; url: string }[] }[] = []
  if (!isSeries) {
    for (const d of downloads || []) {
      const key = d.group || 'سایر'
      let group = groups.find((x) => x.group === key)
      if (!group) {
        group = { group: key, items: [] }
        groups.push(group)
      }
      group.items.push({ quality: d.quality, url: d.url })
    }
  }

  // پخش آنلاین فیلم: mp4 غیر-HEVC داخل مرورگر، بقیه (MKV/x265) در پلیر سیستم
  const playable = isSeries ? [] : pickPlayable(downloads)
  const browserList = playable.filter((p) => isBrowserPlayable(p))
  const best = playable.length > 0 ? playable[0] : null
  const selected = playable.find((p) => p.url === pickedUrl) || best
  const selectedIsBrowser = selected ? isBrowserPlayable(selected) : false
  const selectedIsHevc = selected ? isHevcQuality(`${selected.quality} ${selected.group}`) : false
  const subPageUrl = subtitles?.find((s) =>
    /^https:\/\/(?:www\.)?(?:subzone\.ir|subf2m\.co)\/subtitles\/[^/]+\/?$/.test(s.url)
  )?.url
  const trackUrl = subPageUrl ? `/api/subtitle?subzone=${encodeURIComponent(subPageUrl)}` : null

  const startPlay = (url: string) => {
    setPlayError('')
    setSubsOn(false)
    setStreaming(null)
    setPickedUrl(url)
    setPlayingUrl(url)
  }

  const startSelected = () => {
    if (!selected) return
    if (selectedIsBrowser) startPlay(selected.url)
    else void startStream(selected)
  }

  const startStream = async (item: { group: string; quality: string; url: string }) => {
    setPlayError('')
    setPlayingUrl(null)
    setSubsOn(false)
    setStreamBusy(true)
    try {
      const res = await fetch('/api/play-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: item.url, stream: true })
      })
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: unknown }
      if (!res.ok || !data.success) {
        setPlayError(typeof data.error === 'string' ? data.error : 'پخش در پلیر سیستم شروع نشد.')
      } else {
        setPickedUrl(item.url)
        setStreaming(item)
      }
    } catch {
      setPlayError('خطا در ارتباط با سرور.')
    } finally {
      setStreamBusy(false)
    }
  }

  const hasDownloads = (downloads || []).length > 0
  if (!hasDownloads && subtitleLinks.length === 0 && !youtubeKey && !trailerMp4) return null

  const current = browserList.find((p) => p.url === playingUrl)

  /**
   * ردیف انتخاب کیفیت پخش — قبل از شروع پخش و در حین پخش (برای عوض کردن کیفیت)
   * هر چیپ: کیفیت + نشانگرِ مسیر پخش (مرورگر / پلیر سیستم)
   */
  const renderQualityPicker = (activeUrl: string | null, onPick: (p: PlayCandidate) => void) => (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-gray-300">
          <Layers className="h-3.5 w-3.5 text-violet-400" />
          انتخاب کیفیت پخش
        </span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-gray-400">
          {faNum(playable.length)} نسخه
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {playable.map((p) => {
          const browser = isBrowserPlayable(p)
          const active = p.url === activeUrl
          return (
            <button
              key={p.url}
              onClick={() => onPick(p)}
              title={`${p.group} — ${p.quality}`}
              className={`group/q flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-all duration-200 ${
                active
                  ? 'border-violet-400/60 bg-violet-500/20 text-white shadow-[0_0_18px_-4px_rgba(139,92,246,0.75)]'
                  : 'border-white/10 bg-white/[0.04] text-gray-300 hover:-translate-y-0.5 hover:border-violet-400/40 hover:bg-white/[0.09]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${browser ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span className="font-semibold">{p.quality || p.group}</span>
              <span className={`text-[9px] ${active ? 'text-violet-200/90' : 'text-gray-500'}`}>
                {browser ? 'مرورگر' : 'پلیر سیستم'}
              </span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-[10px] text-gray-500">
        نسخه‌های دارای نقطهٔ سبز داخل خودِ برنامه پخش می‌شوند؛ نقطهٔ زرد یعنی با پلیر سیستم (PotPlayer/VLC)
        استریم می‌شود.
      </p>
    </div>
  )

  return (
    <div className={className}>
      {isSeries && (
        <SeriesStream
          seasons={series.seasons}
          title={title}
          posterSrc={posterSrc}
          trackUrl={trackUrl}
          className="mt-6"
        />
      )}

      {!isSeries && playable.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-pink-500 shadow-lg shadow-violet-500/25">
              <Play className="h-3.5 w-3.5 text-white" />
            </span>
            پخش آنلاین
            <span className="text-xs font-normal text-gray-500">({faNum(playable.length)} نسخه)</span>
          </h3>

          {!playingUrl && !streaming && selected && (
            <>
              {renderQualityPicker(selected.url, (p) => setPickedUrl(p.url))}

              <button
                onClick={startSelected}
                disabled={streamBusy}
                className="group/play mt-2 flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl
                           bg-gradient-to-l from-violet-600 via-fuchsia-600 to-pink-600 px-4 py-3 text-sm font-semibold text-white
                           shadow-[0_10px_30px_-12px_rgba(217,70,239,0.9)] transition-all
                           hover:from-violet-500 hover:via-fuchsia-500 hover:to-pink-500 hover:shadow-[0_14px_36px_-12px_rgba(217,70,239,1)]
                           disabled:opacity-60"
              >
                {streamBusy ? (
                  'در حال باز کردن پلیر…'
                ) : (
                  <>
                    {selectedIsBrowser ? <Play className="h-4 w-4" /> : <MonitorPlay className="h-4 w-4" />}
                    <span>
                      {selected.quality || selected.group}
                      {' — '}
                      {selectedIsBrowser ? 'پخش داخل برنامه' : 'پخش با پلیر سیستم'}
                    </span>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-normal text-white/90">
                      {selected.group}
                    </span>
                  </>
                )}
              </button>

              {!selectedIsBrowser && (
                <p className="mt-2 text-[11px] leading-5 text-gray-500">
                  {selectedIsHevc
                    ? 'این نسخه x265/10bit است و مرورگر تصویرش را نشان نمی‌دهد؛ با پلیر سیستم استریم می‌شود — بدون دانلود کامل، با جلو/عقب بردن و زیرنویسِ داخلِ فایل.'
                    : 'این نسخه در پلیر سیستم استریم می‌شود — بدون دانلود کامل، با جلو/عقب بردن و زیرنویسِ داخلِ فایل.'}
                  {' '}اگر نسخهٔ mp4 هم موجود باشد با کلیک روی چیپِ آن، داخل برنامه پخش می‌شود.
                </p>
              )}
              {playable.length > 1 && (
                <p className="mt-1 text-[11px] text-gray-500">
                  کیفیت را از ردیف بالا انتخاب کن؛ بعد از شروع پخش هم می‌توانی همان‌جا عوضش کنی.
                </p>
              )}
              {playError && <p className="mt-2 text-[12px] text-red-400">{playError}</p>}
            </>
          )}

          {streaming && !playingUrl && (
            <div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3">
                <span className="flex items-center gap-2 text-sm text-emerald-200">
                  <MonitorPlay className="h-4 w-4 shrink-0 text-emerald-300" />
                  در حال پخش در پلیر سیستم — {streaming.group} · {streaming.quality}
                </span>
                <button
                  onClick={() => {
                    setStreaming(null)
                    setPlayError('')
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                  بستن
                </button>
              </div>

              <div className="mt-2">
                {renderQualityPicker(streaming.url, (p) => {
                  void startStream(p)
                })}
              </div>

              <p className="mt-2 text-[11px] text-gray-500">
                استریم است و فیلم دانلود نمی‌شود؛ با انتخاب کیفیتِ دیگر، همان نسخه در پلیر باز می‌شود. در منوی
                پلیر می‌توانی زبان صدا و زیرنویس را انتخاب کنی.
              </p>
              {playError && <p className="mt-2 text-[12px] text-red-400">{playError}</p>}
            </div>
          )}

          {playingUrl && (
            <div>
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_18px_50px_-20px_rgba(0,0,0,0.9)]">
                <video
                  key={playingUrl}
                  src={`/api/play?url=${encodeURIComponent(playingUrl)}`}
                  poster={posterSrc || undefined}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-96 w-full bg-black"
                  onError={() => setPlayError('پخش آنلاین شروع نشد؛ احتمالاً نسخهٔ این فرمت در مرورگر پخش نمی‌شود.')}
                  onLoadedMetadata={(e) => {
                    // نسخه‌های HEVC بدون برچسب: ویدیو «پخش» می‌شود ولی فریمی رندر نمی‌شود
                    const el = e.currentTarget
                    setTimeout(() => {
                      if (el.isConnected && el.readyState >= 3 && !el.videoWidth) {
                        setPlayError('این نسخه در مرورگر تصویر ندارد (احتمالاً x265)؛ از دکمهٔ «پلیر سیستم» زیر ویدیو استفاده کن.')
                      }
                    }, 3500)
                  }}
                >
                  {subsOn && trackUrl && (
                    <track key={trackUrl} default kind="subtitles" srcLang="fa" label="فارسی" src={trackUrl} />
                  )}
                </video>
              </div>

              <div className="mt-2">
                {renderQualityPicker(playingUrl, (p) => {
                  if (isBrowserPlayable(p)) startPlay(p.url)
                  else void startStream(p)
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                {trackUrl && (
                  <button
                    onClick={() => setSubsOn((v) => !v)}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                      subsOn
                        ? 'border-sky-400/40 bg-sky-500/25 text-sky-200'
                        : 'border-white/10 bg-white/5 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    <Subtitles className="h-3.5 w-3.5" />
                    زیرنویس فارسی: {subsOn ? 'روشن' : 'خاموش'}
                  </button>
                )}
                {current && (
                  <button
                    onClick={() => startStream(current)}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/10"
                  >
                    <MonitorPlay className="h-3.5 w-3.5" />
                    پلیر سیستم
                  </button>
                )}
                <button
                  onClick={() => {
                    setPlayingUrl(null)
                    setSubsOn(false)
                    setPlayError('')
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                  بستن پخش
                </button>
              </div>

              {current?.group.includes('زیرنویس فارسی چسبیده') && (
                <p className="mt-2 text-[11px] text-emerald-300/80">
                  زیرنویس فارسیِ این نسخه روی تصویر چسبیده است؛ نیازی به دکمهٔ زیرنویس نیست.
                </p>
              )}
              {!current?.group.includes('زیرنویس فارسی چسبیده') && !subsOn && (
                <p className="mt-2 text-[11px] text-gray-500">
                  زیرنویس فارسیِ جداگانه (در صورت موجود بودن) با دکمهٔ بالا فعال می‌شود.
                </p>
              )}
              {playError && <p className="mt-2 text-[12px] text-red-400">{playError}</p>}
            </div>
          )}
        </div>
      )}

      {hasDownloads && (
        <div className="mt-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-500 shadow-lg shadow-emerald-500/30">
                <Download className="h-3.5 w-3.5 text-white" />
              </span>
              لینک دانلود
            </h3>
            <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-medium text-emerald-200">
              <Sparkles className="h-3 w-3" />
              {(downloads || []).length.toLocaleString('fa-IR')} لینک
            </span>
          </div>

          {/* برای سریال‌ها صدها لینک وجود دارد (۳۰۰+ لینک = ۳۰۰ دکمه در DOM).
              اینجا به‌جای رندر همه، فصل‌ها و نسخه‌ها جمع‌شده‌اند و فقط با باز
              کردن هر بخش، لینک‌های همان نسخه ساخته می‌شوند. */}
          {isSeries ? (
            <div className="space-y-2">
              {series.seasons.map((season) => (
                <details
                  key={season.key}
                  className="group/season overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] transition-colors open:border-violet-400/25 open:bg-white/[0.06]"
                >
                  <summary className="flex cursor-pointer select-none flex-wrap items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-violet-500/20 text-violet-300">
                      <Layers className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-violet-200">{season.label}</span>
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-gray-400">
                      {faNum(season.variants.length)} نسخه · {faNum(season.episodeCount)} قسمت
                    </span>
                  </summary>
                  <div className="space-y-2 px-3 pb-3">
                    {season.variants.map((v) => (
                      <details key={v.key} className="rounded-lg border border-white/5 bg-black/25">
                        <summary className="flex cursor-pointer select-none flex-wrap items-center gap-2 px-2.5 py-1.5 text-[11px] [&::-webkit-details-marker]:hidden">
                          <span className="text-sky-300">{[v.version, v.quality].filter(Boolean).join(' · ')}</span>
                          <span className="text-gray-500">({faNum(v.episodes.length)} لینک)</span>
                        </summary>
                        <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3">
                          {v.episodes.map((ep) => (
                            <DownloadTile
                              key={`${ep.episode}-${ep.url}`}
                              quality={ep.label}
                              url={ep.url}
                              copied={copiedUrl === ep.url}
                              onCopy={copyLink}
                              onDownloadStart={onDownloadStart}
                            />
                          ))}
                        </div>
                      </details>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {groups.map((g) => {
                const tone = groupTone(g.group)
                return (
                  <div
                    key={g.group}
                    className={`relative overflow-hidden rounded-2xl border ${tone.ring} bg-white/[0.03] p-3`}
                  >
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b ${tone.glow} opacity-60`}
                    />
                    <div className="relative mb-2.5 flex items-center justify-between gap-2">
                      <span className={`flex min-w-0 items-center gap-1.5 text-xs font-semibold ${tone.text}`}>
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                        <span className="truncate">{g.group}</span>
                      </span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${tone.badge}`}>
                        {faNum(g.items.length)} کیفیت
                      </span>
                    </div>
                    <div className="relative grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {g.items.map((d) => (
                        <DownloadTile
                          key={`${d.quality}-${d.url}`}
                          quality={d.quality}
                          url={d.url}
                          copied={copiedUrl === d.url}
                          onCopy={copyLink}
                          onDownloadStart={onDownloadStart}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-5 text-gray-500">
            <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/70" />
            دانلود از مسیر خودِ برنامه انجام می‌شود؛ نیازی به خاموش کردن فیلترشکن نیست. دکمهٔ کنار هر لینک، آدرس
            مستقیمِ سایت مبدأ را کپی می‌کند (برای استفاده در مدیران دانلود).
          </p>
        </div>
      )}

      {subtitleLinks.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-300">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-blue-500 shadow-lg shadow-sky-500/25">
              <Subtitles className="h-3.5 w-3.5 text-white" />
            </span>
            زیرنویس
          </h3>
          <div className="flex flex-wrap gap-2">
            {subtitleLinks.map((s) => (
              <a
                key={s.url}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-lg border border-sky-500/20 bg-sky-500/15 px-3 py-2 text-xs text-sky-200 transition-colors hover:bg-sky-500/25"
              >
                <Subtitles className="h-3.5 w-3.5" />
                {s.label}
              </a>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-gray-500">
            نسخه‌های «زیرنویس فارسی چسبیده» همان لینک‌های دانلود بالا هستند.
          </p>
        </div>
      )}

      {(youtubeKey || trailerMp4) && (
        <div className="mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-300">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-pink-500 to-rose-500 shadow-lg shadow-pink-500/25">
              <Play className="h-3.5 w-3.5 text-white" />
            </span>
            تریلر
          </h3>
          {youtubeKey ? (
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
              <iframe
                src={`https://www.youtube.com/embed/${youtubeKey}`}
                title={`تریلر ${title || ''}`}
                className="absolute inset-0 h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <video
              src={`/api/play?url=${encodeURIComponent(trailerMp4 as string)}`}
              poster={posterSrc || undefined}
              controls
              preload="none"
              className="max-h-80 w-full rounded-xl bg-black"
            />
          )}
        </div>
      )}
    </div>
  )
}
