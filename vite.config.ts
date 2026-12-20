import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const root = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }

function buildStamp(): string {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

const stamp = buildStamp()
const appVersion = `${pkg.version}+${stamp}`

function readReleaseNote(): { title?: string; notes?: string } {
  const path = join(root, 'release-note.json')
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as { title?: string; notes?: string }
  } catch {
    return {}
  }
}

function listDistFiles(dir: string, prefix = ''): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (statSync(full).isDirectory()) files.push(...listDistFiles(full, rel))
    else files.push(rel)
  }
  return files
}

function offlinePrecachePlugin(): Plugin {
  return {
    name: 'offline-precache',
    closeBundle() {
      const dist = join(root, 'dist')
      const swPath = join(dist, 'sw.js')
      if (!existsSync(swPath)) return
      const files = listDistFiles(dist)
        .filter((file) => file !== 'sw.js' && file !== '.nojekyll')
        .map((file) => `./${file}`)
      files.unshift('./', './index.html')
      const sw = readFileSync(swPath, 'utf8')
      writeFileSync(swPath, sw.replace('/* PRECACHE */[]', JSON.stringify([...new Set(files)])))
    },
  }
}

function pagesVersionPlugin(): Plugin {
  const release = readReleaseNote()
  return {
    name: 'pages-version',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({
          version: appVersion,
          title: release.title ?? 'Новая версия',
          notes: release.notes ?? '',
        })}\n`,
      })
    },
    closeBundle() {
      const manifestPath = join(root, 'dist/manifest.webmanifest')
      if (!existsSync(manifestPath)) return
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        start_url?: string
      }
      manifest.start_url = `./?v=${stamp}`
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    },
  }
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [react(), pagesVersionPlugin(), offlinePrecachePlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    headers: {
      'Cache-Control': 'no-store',
    },
    watch: {
      usePolling: true,
      interval: 400,
    },
  },
})
