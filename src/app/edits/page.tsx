'use client'

import { useState, useEffect, useRef, type ChangeEvent } from 'react'
import { Scissors, Plus, Tag, Play, Trash2, Film, Upload, Loader2, Check, ArrowRight, Folder, FolderOpen, ImagePlus, Link as LinkIcon, X, ExternalLink, Pin, Camera, Clapperboard, Sparkles, ChevronDown } from 'lucide-react'
import type { MediaEdit, EditFolder } from '@/types'
import { useToast } from '@/components/Toast'
import { extractPoster } from '@/lib/videoPoster'
import { uploadFile, saveImageUrl } from '@/lib/uploadFile'

/** تشخیص پلتفرم لینک برای نمایش بج روی کارت/فرم */
function linkPlatform(url: string): string | null {
  try {
    const u = new URL(url.trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const h = u.hostname.toLowerCase().replace(/^www\./, '')
    if (h === 'instagram.com' || h.endsWith('.instagram.com')) return 'Instagram'
    if (h === 'pin.it' || h.endsWith('.pinimg.com') || h.startsWith('pinterest.') || h.includes('.pinterest.')) return 'Pinterest'
    return null
  } catch {
    return null
  }
}

/** اطلاعات پخش داخلی برای لینک‌های پینترست/اینستاگرام/ویدیوی مستقیم */
interface InlinePlayer {
  title: string
  platform: 'Pinterest' | 'Instagram' | 'Video' | null
  embedUrl: string | null
  videoUrl: string | null
  originalUrl: string
  /** صفحهٔ مبدأ از سرور در دسترس نبود (فیلتر شبکه / پست غیرعمومی) */
  blocked?: boolean
}

/** آیکون و رنگ بج هر پلتفرم */
function PlatformBadge({ platform, compact }: { platform: string; compact?: boolean }) {
  const style =
    platform === 'Pinterest'
      ? 'bg-gradient-to-l from-rose-600 to-pink-500'
      : platform === 'Instagram'
        ? 'bg-gradient-to-l from-purple-600 via-pink-500 to-orange-400'
        : 'bg-white/15'
  const Icon = platform === 'Pinterest' ? Pin : platform === 'Instagram' ? Camera : Clapperboard
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-white text-[11px] backdrop-blur-sm ${style}`}>
      <Icon className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {platform}
    </span>
  )
}

export default function EditsPage() {
  const { toast } = useToast()
  const [edits, setEdits] = useState<MediaEdit[]>([])
  const [folders, setFolders] = useState<EditFolder[]>([])
  const [currentFolder, setCurrentFolder] = useState<EditFolder | null>(null)
  const [isAddingEdit, setIsAddingEdit] = useState(false)
  const [activeTag, setActiveTag] = useState<string>('all')
  const [uploadingVideo, setUploadingVideo] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [videoFileName, setVideoFileName] = useState('')
  const videoInputRef = useRef<HTMLInputElement>(null)
  /** نام پوشهٔ در حال ساخت (جدا از فرم ادیت — ادیت دیگر «عنوان» دستی نمی‌خواهد) */
  const [folderName, setFolderName] = useState('')
  /** گزینه‌های اختیاری فرم ادیت (توضیح، برچسب، صدا) */
  const [showAdvanced, setShowAdvanced] = useState(false)
  /** فرم ادیت جدید — فقط لینک اجباری است؛ بقیه اختیاری */
  const [newEdit, setNewEdit] = useState({
    description: '',
    videoUrl: '',
    thumbnailUrl: '',
    tags: [] as string[],
    audioInfo: ''
  })
  /** مودال پخش داخلی (پینترست/اینستاگرام/ویدیوی مستقیم) */
  const [player, setPlayer] = useState<InlinePlayer | null>(null)
  /** فریمِ امبد لود شد؟ (برای نمایش راهنما وقتی شبکه/پلتفرم جواب نمی‌دهد) */
  const [embedLoaded, setEmbedLoaded] = useState(false)
  /** تازه باز شدن مودال — کلیک دومِ دابل‌کلیک نباید بیرون مودال را ببندد */
  const playerIgnoreBackdropClick = useRef(false)
  /** پیش‌نمایش زندهٔ لینک در فرم افزودن */
  const [linkPreview, setLinkPreview] = useState<{ platform: string; embedUrl: string | null; videoUrl: string | null; thumbnail?: string | null; watchUrl?: string | null; mediaType?: 'image' | 'video' | null; pageTitle?: string | null; pageDescription?: string | null } | null>(null)
  /** آخرین کاوری که خودکار از لینک پر شده — برای تمایز از کاور دستی کاربر */
  const autoThumbRef = useRef('')
  /** در حال محلی‌سازی کاورِ راه‌دور (جلوگیری از تلاش هم‌زمان روی یک ادیت) */
  const localizingRef = useRef<Set<string>>(new Set())
  /** ادیت‌هایی که یک‌بار برای درمان کاور راه‌دور بررسی شده‌اند */
  const healCheckedRef = useRef<Set<string>>(new Set())
  /** لینک در حال تشخیص در فرم */
  const [previewLoading, setPreviewLoading] = useState(false)

  // بستن مودال با Esc و قفل اسکرول صفحه هنگام باز بودن
  useEffect(() => {
    if (!player) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlayer(null)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [player])

  // پیش‌نمایش زنده: لینک پینترست/اینستاگرام را در فرم تشخیص بده و همان‌جا نشان بده
  useEffect(() => {
    const url = newEdit.videoUrl.startsWith('/api/uploads/') ? '' : newEdit.videoUrl.trim()
    const isHttp = /^https?:\/\//i.test(url)
    const timer = setTimeout(async () => {
      if (!isHttp) {
        setLinkPreview(null)
        setPreviewLoading(false)
        return
      }
      setPreviewLoading(true)
      try {
        const res = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`)
        const data = await res.json()
        setLinkPreview(data.embedUrl || data.videoUrl ? data : null)
        if (data.thumbnail) {
          setNewEdit((prev) => {
            if (!prev.thumbnailUrl.trim() || prev.thumbnailUrl === autoThumbRef.current) {
              autoThumbRef.current = data.thumbnail
              return { ...prev, thumbnailUrl: data.thumbnail }
            }
            return prev
          })
        }
      } catch {
        setLinkPreview(null)
      } finally {
        setPreviewLoading(false)
      }
    }, isHttp ? 700 : 50)
    return () => clearTimeout(timer)
  }, [newEdit.videoUrl])

  const availableTags = ['سینمایی', 'زیبا', 'هایپ', 'احساسی', 'حماسی', 'AMV', 'ویرایش', 'فن‌آرت']

  // تعریف تابع‌ها قبل از useEffectها — برای جلوگیری از TDZ
  const fetchFolders = async () => {
    try {
      const response = await fetch('/api/edits/folders')
      const data = await response.json()
      setFolders(data)
    } catch (error) {
      console.error('Error fetching folders:', error)
    }
  }

  const fetchEditsByFolder = async (folderId: string) => {
    try {
      const response = await fetch(`/api/edits?folderId=${folderId}`)
      const data = await response.json()
      setEdits(data)
      // کاورهای راه‌دور (پینترست قدیمی) در پس‌زمینه محلی شوند → کارت‌ها سریع و پایدار بارگذاری می‌شوند
      if (Array.isArray(data)) void healRemoteCovers(data)
    } catch (error) {
      console.error('Error fetching edits:', error)
    }
  }

  /** ذخیرهٔ محلیِ کاورِ راه‌دور در پس‌زمینه و جایگزینی بی‌صدا در state */
  const localizeCover = async (editId: string, remoteUrl: string) => {
    if (localizingRef.current.has(editId)) return
    localizingRef.current.add(editId)
    try {
      const local = await saveImageUrl(remoteUrl)
      const res = await fetch('/api/edits', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editId, thumbnailUrl: local })
      })
      if (!res.ok) throw new Error('PUT failed')
      setEdits((prev) => prev.map((e) => (e.id === editId ? { ...e, thumbnailUrl: local } : e)))
      setFolders((prev) => prev.map((f) => (f.thumbnailUrl === remoteUrl ? { ...f, thumbnailUrl: local } : f)))
    } catch {
      /* بی‌صدا — نسخهٔ راه‌دور می‌ماند و دفعهٔ بعد دوباره تلاش می‌شود */
    } finally {
      localizingRef.current.delete(editId)
    }
  }

  /** فقط کاورهای http(s)ی که هنوز محلی نشده‌اند، با هم‌زمانی محدود درمان می‌شوند */
  const healRemoteCovers = async (list: MediaEdit[]) => {
    const targets = list.filter(
      (e) => /^https?:\/\//i.test(e.thumbnailUrl || '') && !healCheckedRef.current.has(e.id)
    )
    for (const e of targets) healCheckedRef.current.add(e.id)
    for (let i = 0; i < targets.length; i += 2) {
      await Promise.all(targets.slice(i, i + 2).map((e) => localizeCover(e.id, e.thumbnailUrl as string)))
    }
  }

  useEffect(() => {
    void fetchFolders()
  }, [])

  useEffect(() => {
    if (currentFolder) {
      void fetchEditsByFolder(currentFolder.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFolder])

  const getFilteredEdits = () => {
    if (activeTag === 'all') {
      return edits
    }
    return edits.filter((e) => {
      const tags = e.tags ? JSON.parse(e.tags) : []
      return tags.includes(activeTag)
    })
  }

  /**
   * عنوانِ خودکار برای ادیت: اگر لینک، عنوان صفحه (og:title) داشت همان،
   * وگرنه نام پلتفرم + تاریخ شمسی. کاربر لازم نیست اسمی وارد کند.
   */
  const buildAutoTitle = (rawUrl: string) => {
    const fromLink = (linkPreview?.pageTitle || '').trim()
    if (fromLink) return fromLink.slice(0, 120)
    const platform = linkPlatform(rawUrl)
    const stamp = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long' }).format(new Date())
    return `${platform || 'ادیت'} — ${stamp}`
  }

  const handleAddEdit = async () => {
    if (!currentFolder) return

    const rawUrl = newEdit.videoUrl.trim()
    if (!rawUrl) {
      toast('لینک ادیت را وارد کن', 'warning')
      return
    }

    // اعتبارسنجی لینک: اگر http(s) است باید URL معتبر باشد
    const isExternal = /^https?:\/\//i.test(rawUrl)
    if (isExternal) {
      try {
        const u = new URL(rawUrl)
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol')
      } catch {
        toast('لینک ویدیو نامعتبر است', 'warning')
        return
      }
    } else if (rawUrl && !rawUrl.startsWith('/')) {
      toast('لینک باید با https:// شروع شود', 'warning')
      return
    }

    // عنوان خودکار — دیگر از کاربر اسم پرسیده نمی‌شود
    const autoTitle = buildAutoTitle(rawUrl)

    try {
      // افزودن بی‌درنگ: اول ردیف ساخته می‌شود و مودال می‌بندد؛
      // کاورِ راه‌دورِ لینکی بعداً در پس‌زمینه محلی می‌شود (دیگر منتظر دانلود تصویر نمی‌مانیم)
      const response = await fetch('/api/edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: currentFolder.id,
          title: autoTitle,
          description: newEdit.description || null,
          videoUrl: rawUrl,
          thumbnailUrl: newEdit.thumbnailUrl.trim() || null,
          tags: newEdit.tags.length > 0 ? newEdit.tags : null,
          audioInfo: newEdit.audioInfo || null
        })
      })

      const edit = await response.json()
      if (!response.ok) {
        toast(edit.error || 'خطا در افزودن ویرایش', 'error')
        return
      }
      setEdits((prev) => [edit, ...prev])
      setFolders((prev) => prev.map((f) =>
        f.id === currentFolder.id ? { ...f, editCount: (f.editCount || 0) + 1, thumbnailUrl: f.thumbnailUrl || edit.thumbnailUrl } : f
      ))
      setCurrentFolder((prev) => prev ? { ...prev, editCount: (prev.editCount || 0) + 1, thumbnailUrl: prev.thumbnailUrl || edit.thumbnailUrl } : prev)
      toast('ویرایش با موفقیت اضافه شد', 'success')
      resetNewEdit()
      setIsAddingEdit(false)
      const remoteThumb = (edit.thumbnailUrl || '').trim()
      if (/^https?:\/\//i.test(remoteThumb) && edit.id) {
        healCheckedRef.current.add(edit.id)
        void localizeCover(edit.id, remoteThumb)
      }
    } catch (error) {
      console.error('Error adding edit:', error)
      toast('خطا در ارتباط با سرور', 'error')
    }
  }

  const handleNewFolder = async () => {
    const name = folderName.trim()
    if (!name) {
      toast('ابتدا عنوان پوشه را وارد کنید', 'warning')
      return
    }
    try {
      const response = await fetch('/api/edits/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      })
      const folder = await response.json()
      if (!response.ok) {
        toast(folder.error || 'خطا در ساخت پوشه', 'error')
        return
      }
      await fetchFolders()
      autoThumbRef.current = ''
      setNewEdit({ description: '', videoUrl: '', thumbnailUrl: '', tags: [], audioInfo: '' })
      setFolderName('')
      setCurrentFolder({ ...folder, editCount: 0 })
      toast('پوشه ساخته شد', 'success')
    } catch (error) {
      console.error('Error creating folder:', error)
      toast('خطا در ارتباط با سرور', 'error')
    }
  }

  const handleDeleteEdit = async (id: string) => {
    try {
      await fetch(`/api/edits?id=${id}`, { method: 'DELETE' })
      setEdits((prev) => prev.filter((e) => e.id !== id))
      if (currentFolder) {
        setFolders((prev) => prev.map((f) =>
          f.id === currentFolder.id ? { ...f, editCount: Math.max(0, (f.editCount || 0) - 1) } : f
        ))
        setCurrentFolder((prev) => prev ? { ...prev, editCount: Math.max(0, (prev.editCount || 0) - 1) } : prev)
      }
      toast('ویرایش حذف شد', 'success')
    } catch (error) {
      console.error('Error deleting edit:', error)
      toast('خطا در حذف ویرایش', 'error')
    }
  }

  const handleDeleteFolder = async (id: string) => {
    if (!window.confirm('این پوشه و همه ادیت‌های داخلش حذف شود؟')) return
    try {
      await fetch(`/api/edits/folders?id=${id}`, { method: 'DELETE' })
      setFolders((prev) => prev.filter((f) => f.id !== id))
      toast('پوشه حذف شد', 'success')
    } catch (error) {
      console.error('Error deleting folder:', error)
      toast('خطا در حذف پوشه', 'error')
    }
  }

  const resetNewEdit = () => {
    autoThumbRef.current = ''
    setNewEdit({ description: '', videoUrl: '', thumbnailUrl: '', tags: [], audioInfo: '' })
    setVideoFileName('')
    setShowAdvanced(false)
  }

  const toggleTag = (tag: string) => {
    setNewEdit((prev) => ({
      ...prev,
      tags: prev.tags.includes(tag)
        ? prev.tags.filter((t) => t !== tag)
        : [...prev.tags, tag]
    }))
  }

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingVideo(true)
    setUploadProgress(0)
    setVideoFileName(file.name)
    try {
      const data = await uploadFile(file, { onProgress: setUploadProgress })
      if (!data.url) {
        toast('خطا در آپلود ویدیو', 'error')
        return
      }
      setNewEdit((prev) => ({ ...prev, videoUrl: data.url }))

      const poster = await extractPoster(file)
      if (poster) {
        const posterFile = new File([poster], 'poster.jpg', { type: 'image/jpeg' })
        const posterData = await uploadFile(posterFile)
        if (posterData.url) {
          setNewEdit((prev) => ({ ...prev, thumbnailUrl: posterData.url }))
          toast('کاور ویدیو به‌صورت خودکار ساخته شد', 'success')
        }
      }
      toast('ویدیو آپلود شد', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در آپلود ویدیو', 'error')
    } finally {
      setUploadingVideo(false)
      if (videoInputRef.current) videoInputRef.current.value = ''
    }
  }

  const handlePlayExternal = async (url: string) => {
    try {
      const res = await fetch('/api/play-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: url })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) toast(data.error || 'نمی‌توان پخش‌کننده را باز کرد', 'error')
      else if (data.url) toast('لینک در مرورگر پیش‌فرض باز شد', 'success')
      else toast('ویدیو در حال پخش است', 'success')
    } catch {
      toast('خطا در ارسال درخواست', 'error')
    }
  }

  /**
   * کلیک روی کارت: فایل محلی → پخش‌کننده سیستم؛
   * لینک پینترست/اینستاگرام/ویدیوی مستقیم → پخش داخلی در همان صفحه.
   */
  const openEdit = async (edit: MediaEdit) => {
    const url = edit.videoUrl
    if (!url) return
    if (url.startsWith('/api/uploads/')) {
      handlePlayExternal(url)
      return
    }
    if (!/^https?:\/\//i.test(url)) {
      handlePlayExternal(url)
      return
    }
    try {
      const res = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`)
      const data = await res.json()
      if (res.ok && (data.embedUrl || data.videoUrl)) {
        playerIgnoreBackdropClick.current = true
        window.setTimeout(() => { playerIgnoreBackdropClick.current = false }, 450)
        setEmbedLoaded(false)
        setPlayer({
          title: edit.title,
          platform: data.platform,
          embedUrl: data.embedUrl ?? null,
          videoUrl: data.videoUrl ?? null,
          originalUrl: url,
          blocked: Boolean(data.blocked)
        })
        return
      }
    } catch {
      /* اگر تشخیص لینک شکست خورد، همان مسیر قبلی (مرورگر) اجرا می‌شود */
    }
    handlePlayExternal(url)
  }

  const filteredEdits = getFilteredEdits()

  /* ---------- پوستر پوشه ---------- */
  const folderPosterInputRef = useRef<HTMLInputElement>(null)
  // شناسهٔ پوشهٔ در حال انتخاب در ref نگه داشته می‌شود تا بلافاصله قابل خواندن باشد
  const posterTargetRef = useRef<string | null>(null)
  const [savingPosterId, setSavingPosterId] = useState<string | null>(null)

  const pickFolderPoster = (folder: EditFolder) => {
    if (savingPosterId) return
    posterTargetRef.current = folder.id
    folderPosterInputRef.current?.click()
  }

  const handleFolderPosterChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    const targetId = posterTargetRef.current
    e.target.value = ''
    if (!file || !targetId) return

    setSavingPosterId(targetId)
    try {
      const { url } = await uploadFile(file)
      const res = await fetch('/api/edits/folders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: targetId, thumbnailUrl: url })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره پوستر')

      setFolders((prev) => prev.map((f) => (f.id === targetId ? { ...f, thumbnailUrl: url } : f)))
      setCurrentFolder((prev) => (prev && prev.id === targetId ? { ...prev, thumbnailUrl: url } : prev))
      toast('پوستر پوشه ذخیره شد', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در آپلود پوستر', 'error')
    } finally {
      setSavingPosterId(null)
      posterTargetRef.current = null
    }
  }

  const clearFolderPoster = async (folder: EditFolder) => {
    if (savingPosterId) return
    setSavingPosterId(folder.id)
    try {
      const res = await fetch('/api/edits/folders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: folder.id, thumbnailUrl: null })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'خطا در حذف پوستر')

      setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, thumbnailUrl: null } : f)))
      setCurrentFolder((prev) => (prev && prev.id === folder.id ? { ...prev, thumbnailUrl: null } : prev))
      toast('پوستر پوشه حذف شد', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف پوستر', 'error')
    } finally {
      setSavingPosterId(null)
    }
  }

  /* ---------- پوستر پوشه با لینک ---------- */
  const [posterUrlFor, setPosterUrlFor] = useState<string | null>(null)
  const [posterUrlValue, setPosterUrlValue] = useState('')

  const toggleFolderPosterUrl = (folder: EditFolder) => {
    if (savingPosterId) return
    const opening = posterUrlFor !== folder.id
    setPosterUrlFor(opening ? folder.id : null)
    // اگر پوستر فعلی خودِ لینک است، همان را پیش‌پر کن
    setPosterUrlValue(opening && folder.thumbnailUrl && /^https?:\/\//i.test(folder.thumbnailUrl) ? folder.thumbnailUrl : '')
  }

  const applyFolderPosterUrl = async (folder: EditFolder) => {
    const url = posterUrlValue.trim()
    if (!url) {
      toast('آدرس تصویر را وارد کنید', 'warning')
      return
    }
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) {
      toast('آدرس باید با http:// یا https:// شروع شود', 'warning')
      return
    }
    if (savingPosterId) return

    setSavingPosterId(folder.id)
    try {
      // لینک خارجی یک‌بار دانلود و به‌صورت محلی ذخیره می‌شود تا پوستر
      // به سایتِ مبدأ وابسته نماند (لینک‌های داخلی همان‌طور می‌مانند)
      const finalUrl = url.startsWith('/') ? url : await saveImageUrl(url)

      const res = await fetch('/api/edits/folders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: folder.id, thumbnailUrl: finalUrl })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره پوستر')

      setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, thumbnailUrl: finalUrl } : f)))
      setCurrentFolder((prev) => (prev && prev.id === folder.id ? { ...prev, thumbnailUrl: finalUrl } : prev))
      setPosterUrlFor(null)
      setPosterUrlValue('')
      toast(url.startsWith('/') ? 'پوستر پوشه ذخیره شد' : 'لینک دریافت و به‌صورت محلی ذخیره شد', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در دریافت تصویر از لینک', 'error')
    } finally {
      setSavingPosterId(null)
    }
  }

  return (
    <div className="p-8">
      <input
        ref={folderPosterInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFolderPosterChange}
      />
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2 flex items-center gap-3">
            <Scissors className="w-8 h-8 text-violet-400" />
            گالری ویرایش و فن‌آرت
          </h1>
          <p className="text-gray-400">{currentFolder ? 'ادیت‌های داخل پوشه' : 'مجموعه ویرایش‌های ویدیویی، کلیپ‌ها و محتوای طرفداران'}</p>
        </div>

        {currentFolder && (
          <button
            onClick={() => setCurrentFolder(null)}
            className="flex items-center gap-2 px-4 py-2 bg-white/10 rounded-lg font-medium text-white hover:bg-white/20 transition-colors"
          >
            <ArrowRight className="w-4 h-4" />
            بازگشت به پوشه‌ها
          </button>
        )}
      </div>

      {currentFolder ? (
        <>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold text-white flex items-center gap-2">
              <Folder className="w-6 h-6 text-violet-400" />
              {currentFolder.name}
              <span className="text-sm font-normal text-gray-400">({currentFolder.editCount || edits.length} ویرایش)</span>
            </h2>
            <button
              onClick={() => setIsAddingEdit(true)}
              className="flex items-center gap-2 px-4 py-2 bg-violet-500 rounded-lg font-medium text-white hover:bg-violet-600 transition-colors"
            >
              <Plus className="w-4 h-4" />
              افزودن ویرایش به این پوشه
            </button>
          </div>

          <div className="flex flex-wrap gap-2 mb-6">
            <button
              onClick={() => setActiveTag('all')}
              className={`px-4 py-2 rounded-lg font-medium transition-all ${
                activeTag === 'all'
                  ? 'bg-violet-500 text-white'
                  : 'bg-white/5 text-gray-400 hover:bg-white/10'
              }`}
            >
              همه
            </button>
            {availableTags.map((tag) => (
              <button
                key={tag}
                onClick={() => setActiveTag(tag)}
                className={`flex items-center gap-1 px-4 py-2 rounded-lg font-medium transition-all ${
                  activeTag === tag
                    ? 'bg-violet-500 text-white'
                    : 'bg-white/5 text-gray-400 hover:bg-white/10'
                }`}
              >
                <Tag className="w-3 h-3" />
                {tag}
              </button>
            ))}
          </div>

          {isAddingEdit && (
            <div className="glass-card p-6 mb-8 animate-fade-in">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-lg font-medium text-white">افزودن ادیت به «{currentFolder.name}»</h3>
                  <p className="text-xs text-gray-500 mt-1">
                    فقط لینک را بچسبان؛ عنوان خودکار ثبت می‌شود و لازم نیست اسمی وارد کنی.
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-[10px] text-violet-200 shrink-0">
                  <Sparkles className="w-3 h-3" /> افزودن سریع با لینک
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="block text-sm text-gray-400 mb-2">لینک ادیت *</label>
                  <div className="relative">
                    <LinkIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400/80" />
                    <input
                      type="text"
                      autoFocus
                      value={newEdit.videoUrl.startsWith('/api/uploads/') ? '' : newEdit.videoUrl}
                      onChange={(e) => setNewEdit({ ...newEdit, videoUrl: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleAddEdit()
                        }
                      }}
                      placeholder="https://www.instagram.com/reel/… یا https://pin.it/… یا لینک مستقیم ویدیو"
                      className="w-full bg-white/5 border border-violet-500/25 rounded-xl pr-10 pl-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                    />
                  </div>
                  {/^https?:\/\//i.test(newEdit.videoUrl.trim()) && (
                    <p className="text-[11px] text-gray-500 mt-2 flex items-center gap-1.5 min-w-0">
                      <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400/80" />
                      عنوان خودکار:
                      <span className="text-gray-300 truncate">{buildAutoTitle(newEdit.videoUrl.trim())}</span>
                    </p>
                  )}
                </div>
                <div className="col-span-2">
                  <label className="block text-sm text-gray-400 mb-2">یا آپلود ویدیو از کامپیوتر (اختیاری)</label>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      disabled={uploadingVideo}
                      className="flex items-center gap-2 px-4 py-2 bg-white/10 rounded-lg text-white font-medium hover:bg-white/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {uploadingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      {uploadingVideo ? `در حال آپلود... ${uploadProgress}%` : 'انتخاب فایل ویدیو'}
                    </button>
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/*"
                      onChange={handleVideoFileChange}
                      className="hidden"
                    />
                    {newEdit.videoUrl && (
                      <span className="text-sm text-green-400 flex items-center gap-1">
                        <Check className="w-4 h-4" /> {videoFileName || newEdit.videoUrl}
                      </span>
                    )}
                    {uploadingVideo && (
                      <div className="w-full">
                        <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-l from-violet-500 to-pink-500 transition-all duration-200"
                            style={{ width: `${Math.max(uploadProgress, 2)}%` }}
                          />
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{uploadProgress}% — لطفاً تا پایان آپلود صبر کنید</p>
                      </div>
                    )}
                  </div>
                  {previewLoading && (
                    <p className="text-xs text-gray-400 mt-2 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                      در حال تشخیص لینک…
                    </p>
                  )}
                  {!newEdit.videoUrl.startsWith('/api/uploads/') && newEdit.videoUrl && (
                    <div className="flex items-center gap-2 mt-2">
                      {(() => {
                        const platform = linkPlatform(newEdit.videoUrl)
                        const valid = /^https?:\/\//i.test(newEdit.videoUrl.trim())
                        if (platform) {
                          return (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pink-500/15 border border-pink-500/30 text-pink-300 text-xs">
                              <LinkIcon className="w-3.5 h-3.5" />
                              {platform} — پخش داخلی در همان صفحه
                            </span>
                          )
                        }
                        if (valid) {
                          return (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-gray-300 text-xs">
                              <LinkIcon className="w-3.5 h-3.5" />
                              لینک ویدیو — پخش داخلی در همان صفحه
                            </span>
                          )
                        }
                        return (
                          <span className="text-xs text-amber-400">
                            لینک باید با https:// شروع شود
                          </span>
                        )
                      })()}
                    </div>
                  )}
                  {/* پیش‌نمایش زندهٔ لینک: پین/ریل همین‌جا می‌آید تا قبل از افزودن ببینی */}
                  {linkPreview?.embedUrl && linkPreview.mediaType !== 'image' && (
                    <div className="flex items-center gap-4 mt-3 p-3 rounded-xl bg-white/5 border border-white/10">
                      <iframe
                        src={linkPreview.embedUrl}
                        title="پیش‌نمایش لینک"
                        className="w-40 h-56 rounded-lg border-0 bg-black shrink-0"
                        allow="autoplay; encrypted-media"
                      />
                      <div className="min-w-0">
                        <p className="text-sm text-white font-medium flex items-center gap-1.5">
                          <Check className="w-4 h-4 text-green-400" />
                          لینک شناخته شد — {linkPreview.platform}
                        </p>
                        <p className="text-xs text-gray-400 mt-2 leading-5">
                          این ویدیو بعد از افزودن، همین‌جا داخل برنامه پخش می‌شود؛
                          لازم نیست به پینترست یا اینستاگرام بروید.
                        </p>
                        {linkPreview.thumbnail && (
                          <p className="text-[11px] text-green-300/90 mt-2">
                            پوستر به‌صورت خودکار پیدا شد و روی کارت ذخیره می‌شود.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  {linkPreview?.mediaType === 'image' && (
                    <div className="flex items-center gap-4 mt-3 p-3 rounded-xl bg-white/5 border border-white/10">
                      {linkPreview.thumbnail ? (
                        <img
                          src={linkPreview.thumbnail}
                          alt="تصویر پین"
                          className="w-28 h-40 object-cover rounded-lg border border-white/10 shrink-0"
                        />
                      ) : (
                        <div className="w-28 h-40 rounded-lg bg-white/10 border border-white/10 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm text-white font-medium flex items-center gap-1.5">
                          <Check className="w-4 h-4 text-green-400" />
                          تصویر پین شناسایی شد — {linkPreview.platform}
                        </p>
                        <p className="text-xs text-gray-400 mt-2 leading-5">
                          تصویر به‌صورت خودکار کاورِ این ویرایش می‌شود؛ لازم نیست جداگانه وارد کنی.
                        </p>
                        {linkPreview.watchUrl && (
                          <a
                            href={linkPreview.watchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-violet-300 hover:text-violet-200 mt-2 inline-block"
                          >
                            مشاهدهٔ پین در پینترست ↗
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                  {linkPreview?.videoUrl && !linkPreview.embedUrl && (
                    <div className="flex items-center gap-2 mt-3 p-3 rounded-xl bg-white/5 border border-white/10">
                      <Check className="w-4 h-4 text-green-400 shrink-0" />
                      <p className="text-xs text-gray-400 leading-5">
                        ویدیوی مستقیم شناخته شد — بعد از افزودن، پخش آن داخل همان کارت انجام می‌شود.
                      </p>
                    </div>
                  )}
                  {showAdvanced && !newEdit.videoUrl.startsWith('/api/uploads/') && /^https?:\/\//i.test(newEdit.videoUrl.trim()) && (
                    <div className="flex items-center gap-2 mt-2">
                      <input
                        type="text"
                        value={newEdit.thumbnailUrl}
                        onChange={(e) => setNewEdit({ ...newEdit, thumbnailUrl: e.target.value })}
                        placeholder="کاور/تصویر شاخص (برای پینترست و اینستاگرام خودکار پیدا می‌شود)"
                        className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-violet-500"
                      />
                      {newEdit.thumbnailUrl.trim() && (
                        <img
                          src={newEdit.thumbnailUrl.trim()}
                          alt=""
                          className="w-10 h-14 object-cover rounded-lg border border-white/10 shrink-0"
                        />
                      )}
                    </div>
                  )}
                </div>
                <div className="col-span-2">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors"
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
                    گزینه‌های بیشتر (توضیح، برچسب، صدا، کاور)
                  </button>
                </div>
                {showAdvanced && (
                  <>
                <div className="col-span-2">
                  <label className="block text-sm text-gray-400 mb-2">توضیحات</label>
                  <textarea
                    value={newEdit.description}
                    onChange={(e) => setNewEdit({ ...newEdit, description: e.target.value })}
                    rows={2}
                    placeholder="توضیحات اختیاری..."
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-violet-500 resize-none"
                  />
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-2">اطلاعات صدا</label>
                  <input
                    type="text"
                    value={newEdit.audioInfo}
                    onChange={(e) => setNewEdit({ ...newEdit, audioInfo: e.target.value })}
                    placeholder="نام آهنگ، هنرمند..."
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm text-gray-400 mb-2">برچسب‌ها</label>
                  <div className="flex flex-wrap gap-2">
                    {availableTags.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1 rounded-full text-sm font-medium transition-all ${
                          newEdit.tags.includes(tag)
                            ? 'bg-violet-500 text-white'
                            : 'bg-white/5 text-gray-400 hover:bg-white/10'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-5">
                <button
                  onClick={handleAddEdit}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-violet-500 to-pink-500 text-white font-medium shadow-lg shadow-violet-500/20 hover:opacity-90 transition-opacity"
                >
                  <Plus className="w-4 h-4" />
                  افزودن ادیت
                </button>
                <button
                  onClick={() => { setIsAddingEdit(false); resetNewEdit(); }}
                  className="px-4 py-2 bg-white/10 rounded-lg text-white font-medium hover:bg-white/20 transition-colors"
                >
                  انصراف
                </button>
              </div>
            </div>
          )}

          {filteredEdits.length === 0 ? (
            <div className="text-center py-20">
              <Scissors className="w-16 h-16 text-gray-600 mx-auto mb-4" />
              <h3 className="text-xl font-medium text-gray-400 mb-2">ویرایشی یافت نشد</h3>
              <p className="text-gray-500">
                {edits.length === 0
                  ? 'هنوز ویرایشی به این پوشه اضافه نشده است'
                  : `ویرایشی با برچسب "${activeTag}" یافت نشد`}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredEdits.map((edit) => {
                const tags = edit.tags ? JSON.parse(edit.tags) : []

                return (
                  <div
                    key={edit.id}
                    className="glass-card overflow-hidden group hover:scale-[1.02] transition-all duration-300"
                  >
                    <div
                      className={`relative aspect-video cursor-pointer ${
                        linkPlatform(edit.videoUrl) ? 'hover:ring-1 hover:ring-pink-500/40' : ''
                      }`}
                      onClick={() => openEdit(edit)}
                    >
                      {edit.thumbnailUrl ? (
                        <img
                          src={edit.thumbnailUrl}
                          alt={edit.title}
                          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" loading="lazy" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-violet-500/20 to-pink-500/20 flex items-center justify-center">
                          <Film className="w-12 h-12 text-violet-400" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5">
                        <div className="w-16 h-16 rounded-full bg-violet-500/80 flex items-center justify-center">
                          <Play className="w-8 h-8 text-white mr-1" />
                        </div>
                        {linkPlatform(edit.videoUrl) && (
                          <span className="text-[11px] text-white/90 bg-black/50 backdrop-blur-sm px-2 py-0.5 rounded-full">
                            پخش در همین صفحه
                          </span>
                        )}
                      </div>
                      {linkPlatform(edit.videoUrl) && (
                        <span className="absolute top-2 right-2">
                          <PlatformBadge platform={linkPlatform(edit.videoUrl)!} compact />
                        </span>
                      )}
                    </div>

                    <div className="p-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-medium text-white group-hover:text-violet-400 transition-colors">
                            {edit.title}
                          </h3>
                          <p className="text-sm text-gray-400 mt-1">{edit.media?.title}</p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeleteEdit(edit.id)
                          }}
                          className="p-2 text-gray-400 hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {edit.description && (
                        <p className="text-sm text-gray-500 mt-2 line-clamp-2">{edit.description}</p>
                      )}

                      {tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-3">
                          {tags.map((tag: string, index: number) => (
                            <span
                              key={index}
                              className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-xs"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {edit.audioInfo && (
                        <p className="text-xs text-gray-500 mt-2">♪ {edit.audioInfo}</p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-medium text-gray-300 flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-violet-400" />
              همه پوشه‌ها
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleNewFolder()
                  }
                }}
                placeholder="نام پوشه (مثلاً: اینتراستلار)..."
                className="w-64 bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-violet-500"
              />
              <button
                onClick={handleNewFolder}
                className="flex items-center gap-2 px-4 py-2 bg-violet-500 rounded-lg font-medium text-white hover:bg-violet-600 transition-colors"
              >
                <Plus className="w-4 h-4" />
                ساخت پوشه
              </button>
            </div>
          </div>

          {folders.length === 0 ? (
            <div className="text-center py-20">
              <Folder className="w-16 h-16 text-gray-600 mx-auto mb-4" />
              <h3 className="text-xl font-medium text-gray-400 mb-2">هنوز پوشه‌ای ساخته نشده است</h3>
              <p className="text-gray-500">
                یک نام (مثل اسم فیلم موردعلاقه‌ات) بنویس و «ساخت پوشه» را بزن تا ادیت‌هایت را داخلش جمع کنی
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {folders.map((folder) => (
                <div
                  key={folder.id}
                  onClick={() => setCurrentFolder(folder)}
                  className="glass-card overflow-hidden group hover:scale-[1.02] transition-all duration-300 cursor-pointer"
                >
                  <div className="relative aspect-video">
                    {folder.thumbnailUrl ? (
                      <img
                        src={folder.thumbnailUrl}
                        alt={folder.name}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" loading="lazy" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-violet-500/20 to-pink-500/20 flex items-center justify-center">
                        <Folder className="w-16 h-16 text-violet-400" />
                      </div>
                    )}
                    {/* پوستر پوشه: افزودن با فایل / با لینک / حذف — کلیک روی کارت را متوقف می‌کند */}
                    <div className="absolute top-2 left-2 z-20 flex gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          pickFolderPoster(folder)
                        }}
                        title={folder.thumbnailUrl ? 'تغییر پوستر پوشه (از سیستم)' : 'افزودن پوستر پوشه (از سیستم)'}
                        disabled={savingPosterId === folder.id}
                        className="p-2 rounded-full bg-black/60 backdrop-blur-sm text-white hover:bg-violet-500/90 transition-colors disabled:opacity-70"
                      >
                        {savingPosterId === folder.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ImagePlus className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleFolderPosterUrl(folder)
                        }}
                        title="پوستر پوشه با لینک"
                        disabled={savingPosterId === folder.id}
                        className={`p-2 rounded-full bg-black/60 backdrop-blur-sm text-white transition-colors disabled:opacity-70 ${
                          posterUrlFor === folder.id ? 'bg-violet-500/90' : 'hover:bg-violet-500/90'
                        }`}
                      >
                        <LinkIcon className="w-4 h-4" />
                      </button>
                      {folder.thumbnailUrl && savingPosterId !== folder.id && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            clearFolderPoster(folder)
                          }}
                          title="حذف پوستر پوشه"
                          className="p-2 rounded-full bg-black/60 backdrop-blur-sm text-white hover:bg-red-500/90 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {/* ورودی لینک پوستر */}
                    {posterUrlFor === folder.id && (
                      <div
                        className="absolute bottom-2 left-2 right-2 z-20 flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          value={posterUrlValue}
                          onChange={(e) => setPosterUrlValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              applyFolderPosterUrl(folder)
                            }
                            if (e.key === 'Escape') setPosterUrlFor(null)
                          }}
                          placeholder="https://... آدرس تصویر"
                          autoFocus
                          className="flex-1 min-w-0 bg-black/75 backdrop-blur-sm border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-violet-400"
                        />
                        <button
                          onClick={() => applyFolderPosterUrl(folder)}
                          disabled={savingPosterId === folder.id}
                          className="px-2.5 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-600 text-white text-xs font-medium transition-colors disabled:opacity-60"
                        >
                          {savingPosterId === folder.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'اعمال'}
                        </button>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="bg-violet-500/80 rounded-full px-4 py-2 text-white font-medium flex items-center gap-2">
                        <FolderOpen className="w-4 h-4" />
                        باز کردن
                      </div>
                    </div>
                  </div>
                  <div className="p-4 flex items-center justify-between">
                    <h3 className="font-medium text-white group-hover:text-violet-400 transition-colors">
                      {folder.name}
                    </h3>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-xs">
                        {folder.editCount || 0} ویرایش
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDeleteFolder(folder.id)
                        }}
                        className="p-1.5 text-gray-400 hover:text-red-400 transition-colors"
                        title="حذف پوشه"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* مودال پخش داخلی — ویدیوی پینترست/اینستاگرام همین‌جا اجرا می‌شود */}
      {player && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in"
          onClick={() => {
            // کلیک دومِ دابل‌کلیک روی کارت نباید مودالِ تازه‌بازشده را ببندد
            if (!playerIgnoreBackdropClick.current) setPlayer(null)
          }}
        >
          <div className="relative w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setPlayer(null)}
              title="بستن (Esc)"
              className="absolute -top-11 right-0 p-2 text-gray-400 hover:text-white transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="rounded-2xl overflow-hidden border border-white/10 shadow-[0_0_80px_rgba(236,72,153,0.18)] bg-black">
              {player.videoUrl ? (
                <video
                  src={player.videoUrl}
                  controls
                  autoPlay
                  className="w-full max-h-[72vh] bg-black"
                />
              ) : player.embedUrl ? (
                <div className="relative">
                  <iframe
                    src={player.embedUrl}
                    title={player.title}
                    className="w-full h-[72vh] max-h-[760px] border-0"
                    allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
                    // ریفرر پیش‌فرض (origin) فرستاده می‌شود؛ اینستاگرام برای
                    // اعتبارسنجی امبد به همین تکیه می‌کند.
                    onLoad={() => setEmbedLoaded(true)}
                    allowFullScreen
                  />
                  {(!embedLoaded || player.blocked) && (
                    <div className="absolute inset-x-0 bottom-0 p-3 pointer-events-none">
                      <p className="rounded-lg bg-black/80 border border-amber-500/30 px-3 py-2 text-[12px] leading-6 text-amber-200">
                        {player.blocked
                          ? 'این محتوا از سرور در دسترس نیست. اگر VPN داری، روشن کن و دوباره روی کارت بزن.'
                          : 'در حال بارگذاری پلیر… اگر بالا نیامد، VPN را روشن کن.'}
                      </p>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
            <div className="flex items-center justify-between gap-3 mt-3">
              <div className="min-w-0 flex items-center gap-2">
                {player.platform && <PlatformBadge platform={player.platform} />}
                <p className="text-white font-medium truncate text-sm">{player.title}</p>
              </div>
              <div className="flex gap-2 shrink-0">
                {player.originalUrl && (
                  <button
                    onClick={() => window.open(player.originalUrl, '_blank', 'noopener,noreferrer')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 text-white text-xs font-medium hover:bg-violet-600 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    باز کردن در سایت
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}