import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import {
  ApiError,
  fetchHighlightStories,
  fetchInstagramHighlights,
  isAllowedImageHost,
} from './api/_lib/instagram'

function sendJson(res: any, status: number, payload: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function attachInstagramApi(middlewares: Connect.Server, mode: string) {
  middlewares.use(async (req, res, next) => {
    const rawUrl = req.url || ''
    if (!rawUrl.startsWith('/api/')) return next()

    // Reload .env / .env.local per API request in dev so edits apply without restarting Vite
    const env = loadEnv(mode, process.cwd(), '')
    const url = new URL(rawUrl, 'http://localhost')
    const headerSession = req.headers['x-ig-session-id']
    const sessionId =
      (typeof headerSession === 'string' ? headerSession.trim() : '') || env.INSTAGRAM_SESSION_ID?.trim()

    if (url.pathname === '/api/highlights') {
      const username = url.searchParams.get('username') || ''
      try {
        const data = await fetchInstagramHighlights(username, {
          providerKey: env.INSTAGRAM_PROVIDER_KEY?.trim(),
          providerUrl: env.INSTAGRAM_PROVIDER_URL?.trim(),
          sessionId,
        })
        return sendJson(res, 200, data)
      } catch (err) {
        if (err instanceof ApiError) {
          return sendJson(res, err.status, { error: err.code, message: err.message })
        }
        return sendJson(res, 502, {
          error: 'FETCH_FAILED',
          message: err instanceof Error ? err.message : 'Unable to reach Instagram right now.',
        })
      }
    }

    if (url.pathname === '/api/stories') {
      const id = url.searchParams.get('id') || ''
      if (!id) return sendJson(res, 400, { error: 'MISSING_ID', stories: [] })
      try {
        const stories = await fetchHighlightStories(id, { sessionId })
        return sendJson(res, 200, { stories })
      } catch {
        return sendJson(res, 200, { stories: [] })
      }
    }

    if (url.pathname === '/api/image') {
      const target = url.searchParams.get('url') || ''
      if (!target || !isAllowedImageHost(target)) {
        return sendJson(res, 400, { error: 'INVALID_IMAGE_URL' })
      }
      try {
        const upstream = await fetch(target, {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            referer: 'https://www.instagram.com/',
          },
          signal: AbortSignal.timeout(15000),
        })
        if (!upstream.ok) {
          return sendJson(res, upstream.status, { error: 'UPSTREAM_ERROR' })
        }
        const buf = new Uint8Array(await upstream.arrayBuffer())
        res.statusCode = 200
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg')
        res.setHeader('Cache-Control', 'public, max-age=86400')
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.end(buf)
        return
      } catch {
        return sendJson(res, 502, { error: 'IMAGE_PROXY_FAILED' })
      }
    }

    return next()
  })
}

function instagramApiPlugin(mode: string): Plugin {
  return {
    name: 'highlightly-instagram-api',
    configureServer(server) {
      attachInstagramApi(server.middlewares, mode)
    },
    configurePreviewServer(server) {
      attachInstagramApi(server.middlewares, mode)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), instagramApiPlugin(mode)],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
