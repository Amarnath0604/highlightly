import type { Highlight, InstagramProvider, Profile, Story } from './types'

function art(w: number, h: number, hue: number, emoji: string, txt?: string) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')!
  const g = x.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, `hsl(${hue},75%,62%)`)
  g.addColorStop(1, `hsl(${hue + 50},70%,42%)`)
  x.fillStyle = g
  x.fillRect(0, 0, w, h)
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.font = `${Math.round(Math.min(w, h) * 0.42)}px sans-serif`
  x.fillText(emoji, w / 2, h * 0.46)
  if (txt) {
    x.fillStyle = 'rgba(255,255,255,.9)'
    x.font = `600 ${Math.round(w * 0.07)}px sans-serif`
    x.fillText(txt, w / 2, h * 0.82)
  }
  return c.toDataURL('image/jpeg', 0.85)
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const mockProvider: InstagramProvider = {
  async getProfile(u) {
    await wait(350)
    if (u === 'private') throw new Error('This account is private. Highlightly can only read public accounts.')
    if (u === 'notfound') throw new Error('Account not found. Check the spelling and try again.')
    return {
      username: u,
      displayName: u[0].toUpperCase() + u.slice(1) + ' (sample)',
      profileImage: art(120, 120, 12, '😊'),
    }
  },
  async getHighlights(u) {
    if (u === 'empty') return []
    const d = [
      ['Udupi', '🏖️'],
      ['Netravati', '⛰️'],
      ['Marayoor', '🌲'],
      ['Pondy', '🌅'],
      ['Yelagiri', '🏍️'],
      ['Kolli Hills', '🌿'],
      ['Tirupathi', '💧'],
      ['Palani', '🛣️'],
      ['Siruvani', '🌊'],
      ['Ooty', '☁️'],
      ['Hogenakkal', '🪨'],
      ['Chikmagalur', '⛰️'],
      ['Chennai', '🌃'],
      ['Banglore', '🍰'],
      ['Goa', '🎆'],
      ['Yercaud', '🌫️'],
      ['Gandikota', '🌄'],
      ['Valparai', '🍃'],
      ['Gokarna', '🌴'],
      ['Velliangiri', '🌙'],
      ['Kotagiri', '🏘️'],
      ['Kanyakumari', '🌊'],
      ['Bandipur', '🏍️'],
      ['Keralakund', '🚗'],
      ['Nelliyampathy', '🍵'],
      ['Kochi', '🏯'],
      ['Palakkad', '☕'],
      ['Kodai', '🌧️'],
      ['Kasol', '🏔️'],
      ['Shimla', '🌲'],
      ['Manali', '❄️'],
      ['Kullu', '🌫️'],
      ['Delhi', '🕌'],
      ['Coorg', '🛣️'],
    ]
    return d.map(([t, e], i) => ({
      id: 'h' + i,
      title: t,
      coverImage: art(400, 400, i * 11, e),
      mediaCount: 3,
      stories: [0, 1, 2].map((j) => ({
        id: `s${i}${j}`,
        type: 'image' as const,
        mediaUrl: art(270, 480, i * 11 + j * 14, e, `${t} · ${j + 1}`),
      })),
    }))
  },
}

export class FetchHighlightsError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function isExtensionReady(): boolean {
  return typeof document !== 'undefined' && Boolean(document.documentElement.dataset.highlightlyExt)
}

export function fetchViaExtension(
  u: string,
): Promise<{ profile: Profile; hls: Highlight[]; demo: boolean }> {
  return new Promise((resolve, reject) => {
    const requestId = `hl_${Date.now()}_${Math.random().toString(36).slice(2)}`
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMsg)
      reject(new FetchHighlightsError('EXT_TIMEOUT', 'Chrome extension timed out fetching highlights.'))
    }, 25000)

    function onMsg(event: MessageEvent) {
      if (event.source !== window || event.data?.type !== 'HIGHLIGHTLY_FETCH_RESPONSE') return
      if (event.data.requestId !== requestId) return
      clearTimeout(timer)
      window.removeEventListener('message', onMsg)
      if (event.data.ok && event.data.payload?.highlights) {
        resolve({
          profile: event.data.payload.profile,
          hls: event.data.payload.highlights,
          demo: false,
        })
      } else {
        reject(
          new FetchHighlightsError(
            'EXT_ERROR',
            String(event.data.error || 'Extension could not fetch highlights for this profile.'),
          ),
        )
      }
    }

    window.addEventListener('message', onMsg)
    window.postMessage({ type: 'HIGHLIGHTLY_FETCH_REQUEST', requestId, username: u }, '*')
  })
}

export async function fetchHighlights(
  u: string,
  opts?: { sessionId?: string; forceDemo?: boolean },
): Promise<{ profile: Profile; hls: Highlight[]; demo: boolean }> {
  if (opts?.forceDemo) {
    const profile = await mockProvider.getProfile(u)
    return { profile, hls: await mockProvider.getHighlights(u), demo: true }
  }

  if (isExtensionReady() && !opts?.sessionId?.trim()) {
    return fetchViaExtension(u)
  }

  const headers: Record<string, string> = {}
  if (opts?.sessionId?.trim()) {
    headers['x-ig-session-id'] = opts.sessionId.trim()
  }

  const r = await fetch(`/api/highlights?username=${encodeURIComponent(u)}`, { headers })
  const contentType = r.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')
  const j = isJson ? await r.json().catch(() => null) : null

  if (r.ok && j?.profile && Array.isArray(j?.highlights)) {
    return { profile: j.profile, hls: j.highlights, demo: false }
  }

  if (j?.error) {
    throw new FetchHighlightsError(
      String(j.error),
      String(j.message || 'Unable to fetch Instagram highlights.'),
    )
  }

  if (r.status === 429) {
    throw new FetchHighlightsError('RATE_LIMIT', 'Rate limit reached. Please wait a moment and try again.')
  }

  throw new FetchHighlightsError(
    'UNAVAILABLE',
    'Instagram API backend is unavailable here. You can connect a session cookie or preview with sample highlights.',
  )
}

export async function fetchHighlightStories(highlightId: string, sessionId?: string): Promise<Story[]> {
  try {
    const headers: Record<string, string> = {}
    if (sessionId?.trim()) headers['x-ig-session-id'] = sessionId.trim()
    const r = await fetch(`/api/stories?id=${encodeURIComponent(highlightId)}`, { headers })
    if (!r.ok) return []
    const j = await r.json()
    return Array.isArray(j?.stories) ? j.stories : []
  } catch {
    return []
  }
}
