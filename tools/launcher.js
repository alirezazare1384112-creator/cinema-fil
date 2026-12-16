/**
 * Cinephile Vault — launcher helpers (called from start-cinephile.bat).
 *
 *   node tools/launcher.js up     -> exit 0 if the app is already answering
 *   node tools/launcher.js mode   -> prints "start" (production) or "dev"
 *   node tools/launcher.js open   -> waits until the app answers, then opens
 *                                    the browser (and exits)
 *
 * Why a helper instead of PowerShell / timeout loops in the .bat:
 *   - Node is already a hard requirement, so no extra dependency.
 *   - `node -e` startup is ~40 ms; a PowerShell round-trip is ~400 ms.
 *   - The readiness probe doubles as a warm-up: the first HTTP request to the
 *     dev server is what triggers the route compilation, so doing it here
 *     makes the browser's first paint much faster.
 */

'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { spawn } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const PORT = Number(process.env.PORT || 3000)
const BASE = `http://127.0.0.1:${PORT}`
const URL = `${BASE}/`
// Address shown to the user (and reused by bookmarks / the Electron shell).
const OPEN_URL = `http://localhost:${PORT}/`

/**
 * Ask the local server on PORT what it is.
 *   responded – any HTTP status came back (the port is serving something)
 *   ok        – 2xx/3xx, i.e. a page the browser can actually show
 *   isNext    – the answer looks like this Next.js app (not a stray server)
 */
function probe(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const done = (value) => resolve({ responded: false, ok: false, isNext: false, ...value })
    const req = http.get(URL, { timeout: timeoutMs, headers: { connection: 'close' } }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        if (body.length < 200000) body += chunk
      })
      res.on('end', () => {
        const poweredBy = String(res.headers['x-powered-by'] || '')
        const isNext = /next/i.test(poweredBy) || body.includes('_next/') || body.includes('__NEXT_DATA__')
        done({
          responded: true,
          ok: res.statusCode >= 200 && res.statusCode < 400,
          isNext,
        })
      })
      res.on('error', () => done({}))
    })
    req.on('timeout', () => {
      req.destroy()
      done({})
    })
    req.on('error', () => done({}))
  })
}

function openBrowser() {
  if (process.env.CINEPHILE_NO_BROWSER === '1') return
  // `start` with an empty title opens the URL in the user's default browser.
  const child = spawn('cmd.exe', ['/c', 'start', '', OPEN_URL], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.on('error', () => {
    // Very locked-down shells: fall back to Edge, which ships with Windows.
    spawn('cmd.exe', ['/c', 'start', '', 'msedge', OPEN_URL], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
  })
  child.unref()
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ── mode: is the existing production build still up to date? ─────────────── */

const WATCHED_FILES = [
  'package.json',
  'package-lock.json',
  'next.config.ts',
  'tsconfig.json',
  'postcss.config.mjs',
  'prisma.config.ts',
  'prisma/schema.prisma',
]
const WATCHED_DIRS = ['src']
const SKIP_EXT = new Set(['.db', '.db-journal', '.log', '.tsbuildinfo'])

function newestMtime(dir, newest = 0) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return newest
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      newest = newestMtime(full, newest)
    } else if (!SKIP_EXT.has(path.extname(entry.name).toLowerCase())) {
      try {
        const t = fs.statSync(full).mtimeMs
        if (t > newest) newest = t
      } catch {
        /* ignore raced deletes */
      }
    }
  }
  return newest
}

function mode() {
  // `npm run build:fast` writes here (electron packing keeps using .next).
  const buildId = path.join(ROOT, '.next-prod', 'BUILD_ID')
  if (!fs.existsSync(buildId)) return 'dev'
  let builtAt = 0
  try {
    builtAt = fs.statSync(buildId).mtimeMs
  } catch {
    return 'dev'
  }
  let newest = 0
  for (const rel of WATCHED_FILES) {
    try {
      const t = fs.statSync(path.join(ROOT, rel)).mtimeMs
      if (t > newest) newest = t
    } catch {
      /* optional file */
    }
  }
  for (const rel of WATCHED_DIRS) newest = newestMtime(path.join(ROOT, rel), newest)
  return newest > builtAt ? 'dev' : 'start'
}

/* ── commands ─────────────────────────────────────────────────────────────── */

async function main() {
  const cmd = process.argv[2] || ''

  if (cmd === 'up') {
    const res = await probe(2500)
    process.exit(res.ok && res.isNext ? 0 : 1)
  }

  if (cmd === 'mode') {
    process.stdout.write(mode())
    process.exit(0)
  }

  if (cmd === 'open') {
    const deadline = Date.now() + 180000
    while (Date.now() < deadline) {
      const res = await probe(2000)
      // Any HTTP answer means the server is listening. Even a 500 (e.g. a
      // dev-mode compile error) is worth showing: the error page explains
      // itself, while a silent launcher does not.
      if (res.responded) {
        openBrowser()
        process.exit(0)
      }
      await sleep(250)
    }
    process.exit(2)
  }

  process.stderr.write(`unknown command: ${cmd}\n`)
  process.exit(64)
}

main().catch((err) => {
  process.stderr.write(`${err && err.stack ? err.stack : err}\n`)
  process.exit(1)
})
