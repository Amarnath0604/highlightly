export interface StoryItem {
  id: string
  type: 'image' | 'video'
  mediaUrl: string
  thumbnailUrl?: string
  timestamp?: string
}

export interface HighlightItem {
  id: string
  title: string
  coverImage: string
  mediaCount?: number
  stories: StoryItem[]
}

export interface ProfileItem {
  username: string
  profileImage?: string
  displayName?: string
}

export interface HighlightsPayload {
  profile: ProfileItem
  highlights: HighlightItem[]
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const IG_WEB_APP_ID = '936619743392459'
const IG_ASBD_ID = '129477'
const WEB_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MOBILE_USER_AGENT =
  'Instagram 317.0.0.34.109 Android (33/13; 420dpi; 1080x2400; Google; Pixel 7; panther; gs201; en_US; 562413584)'

export function isValidUsername(u: string): boolean {
  return /^[a-z0-9._]{1,30}$/.test(u)
}

export function isAllowedImageHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    const host = parsed.hostname.toLowerCase()
    return (
      host.endsWith('.cdninstagram.com') ||
      host === 'cdninstagram.com' ||
      host.endsWith('.fbcdn.net') ||
      host === 'fbcdn.net' ||
      host.endsWith('.instagram.com') ||
      host === 'instagram.com'
    )
  } catch {
    return false
  }
}

export function toProxiedImage(url?: string): string {
  if (!url) return ''
  if (url.startsWith('data:') || url.startsWith('/api/image')) return url
  if (isAllowedImageHost(url)) {
    return `/api/image?url=${encodeURIComponent(url)}`
  }
  return url
}

function cleanSessionId(raw?: string): string | undefined {
  if (!raw) return undefined
  let s = raw.trim().replace(/^["']|["']$/g, '')
  if (s.toLowerCase().startsWith('sessionid=')) {
    s = s.slice('sessionid='.length)
  }
  s = s.split(';')[0].trim()
  return s || undefined
}

function extractDsUserId(sessionId?: string): string | undefined {
  if (!sessionId) return undefined
  const m = sessionId.match(/^(\d+)(?::|%3A)/i)
  return m?.[1]
}

function extractCookies(res: Response): Record<string, string> {
  const out: Record<string, string> = {}
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[]; get(k: string): string | null }
  const rawCookies: string[] =
    typeof anyHeaders.getSetCookie === 'function'
      ? anyHeaders.getSetCookie()
      : (res.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/)

  for (const entry of rawCookies) {
    const first = entry.split(';')[0]?.trim()
    if (!first) continue
    const eq = first.indexOf('=')
    if (eq > 0) {
      out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim()
    }
  }
  return out
}

function buildCookieHeader(jar: Record<string, string>, sessionId?: string): string | undefined {
  const merged = { ...jar }
  if (sessionId) {
    merged.sessionid = sessionId
    const dsId = extractDsUserId(sessionId)
    if (dsId && !merged.ds_user_id) merged.ds_user_id = dsId
  }
  const parts = Object.entries(merged)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`)
  return parts.length ? parts.join('; ') : undefined
}

function webHeaders(
  opts: { sessionId?: string; cookies?: Record<string, string>; referer?: string } = {},
): Record<string, string> {
  const cookies = opts.cookies || {}
  const headers: Record<string, string> = {
    'user-agent': WEB_USER_AGENT,
    'x-ig-app-id': IG_WEB_APP_ID,
    'x-asbd-id': IG_ASBD_ID,
    'x-ig-www-claim': '0',
    'x-requested-with': 'XMLHttpRequest',
    accept: '*/*',
    'accept-language': 'en-US,en;q=0.9',
    referer: opts.referer || 'https://www.instagram.com/',
    origin: 'https://www.instagram.com',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
  }
  if (cookies.csrftoken) {
    headers['x-csrftoken'] = cookies.csrftoken
  }
  const cookieHeader = buildCookieHeader(cookies, opts.sessionId)
  if (cookieHeader) {
    headers.cookie = cookieHeader
  }
  return headers
}

function mobileHeaders(
  opts: { sessionId?: string; cookies?: Record<string, string> } = {},
): Record<string, string> {
  const cookies = opts.cookies || {}
  const headers: Record<string, string> = {
    'user-agent': MOBILE_USER_AGENT,
    'x-ig-app-id': IG_WEB_APP_ID,
    accept: '*/*',
    'accept-language': 'en-US,en;q=0.9',
  }
  if (cookies.csrftoken) {
    headers['x-csrftoken'] = cookies.csrftoken
  }
  const cookieHeader = buildCookieHeader(cookies, opts.sessionId)
  if (cookieHeader) {
    headers.cookie = cookieHeader
  }
  return headers
}

async function fetchJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  })
  const cookies = extractCookies(res)
  const loc = res.headers.get('location') || ''
  if (res.status >= 300 && res.status < 400 && (loc.includes('login') || loc.includes('challenge'))) {
    return { status: 401, ok: false, json: { require_login: true }, text: '', cookies, loginRedirect: true }
  }
  const text = await res.text()
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, ok: res.ok, json, text, cookies, loginRedirect: false }
}

function pickCoverUrl(node: any): string {
  return (
    node?.cover_media?.cropped_image_version?.url ||
    node?.cover_media_cropped_thumbnail?.url ||
    node?.cover_media?.full_image_version?.url ||
    node?.cover_media?.thumbnail_src ||
    node?.cover_image ||
    node?.coverImage ||
    ''
  )
}

function normalizeHighlightId(rawId: string | number): string {
  const s = String(rawId)
  return s.startsWith('highlight:') ? s : `highlight:${s}`
}

function normalizeStories(items: any[]): StoryItem[] {
  if (!Array.isArray(items)) return []
  return items
    .map((item, idx): StoryItem | null => {
      const isVideo = item?.media_type === 2 || Boolean(item?.video_versions?.length) || item?.is_video === true
      const videoUrl = item?.video_versions?.[0]?.url || item?.video_url || ''
      const imageUrl =
        item?.image_versions2?.candidates?.[0]?.url ||
        item?.display_url ||
        item?.thumbnail_src ||
        item?.mediaUrl ||
        ''
      const mediaUrl = isVideo && videoUrl ? toProxiedImage(videoUrl) : toProxiedImage(imageUrl)
      const thumbUrl = imageUrl ? toProxiedImage(imageUrl) : undefined
      if (!mediaUrl) return null
      const ts =
        typeof item?.taken_at === 'number'
          ? new Date(item.taken_at * 1000).toISOString()
          : typeof item?.taken_at_timestamp === 'number'
            ? new Date(item.taken_at_timestamp * 1000).toISOString()
            : item?.timestamp
      return {
        id: String(item?.id || item?.pk || `story-${idx}`),
        type: isVideo && videoUrl ? 'video' : 'image',
        mediaUrl,
        thumbnailUrl: thumbUrl,
        timestamp: ts,
      }
    })
    .filter((x): x is StoryItem => x !== null)
}

async function fetchFromCustomProvider(
  username: string,
  providerKey: string,
  providerUrl?: string,
): Promise<HighlightsPayload> {
  if (!providerUrl) {
    throw new ApiError(
      501,
      'PROVIDER_URL_MISSING',
      'INSTAGRAM_PROVIDER_KEY is set, but INSTAGRAM_PROVIDER_URL is missing.',
    )
  }

  const endpoint = providerUrl.includes('{username}')
    ? providerUrl.replace('{username}', encodeURIComponent(username))
    : `${providerUrl}${providerUrl.includes('?') ? '&' : '?'}username=${encodeURIComponent(username)}`

  const parsedUrl = new URL(endpoint)
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': WEB_USER_AGENT,
  }
  if (parsedUrl.hostname.includes('rapidapi.com')) {
    headers['x-rapidapi-key'] = providerKey
    headers['x-rapidapi-host'] = parsedUrl.hostname
  } else {
    headers.authorization = `Bearer ${providerKey}`
    headers['x-api-key'] = providerKey
    headers['x-access-key'] = providerKey
  }

  const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(20000) })
  if (res.status === 429) {
    throw new ApiError(429, 'RATE_LIMIT', 'Instagram provider rate limit reached. Please wait a moment and try again.')
  }
  if (res.status === 404) {
    throw new ApiError(404, 'NOT_FOUND', `Instagram user "@${username}" was not found.`)
  }
  if (!res.ok) {
    throw new ApiError(502, 'PROVIDER_ERROR', `Instagram provider returned status ${res.status}.`)
  }

  const data: any = await res.json()

  if (data?.profile && Array.isArray(data?.highlights)) {
    return {
      profile: {
        username: data.profile.username || username,
        displayName: data.profile.displayName || data.profile.full_name || username,
        profileImage: toProxiedImage(data.profile.profileImage || data.profile.profile_pic_url),
      },
      highlights: data.highlights.map((h: any, i: number) => ({
        id: String(h.id || `h${i}`),
        title: String(h.title || 'Highlight'),
        coverImage: toProxiedImage(pickCoverUrl(h)),
        mediaCount: typeof h.mediaCount === 'number' ? h.mediaCount : h.media_count,
        stories: Array.isArray(h.stories) ? h.stories : [],
      })),
    }
  }

  const rawTray: any[] =
    data?.tray ||
    data?.response?.body?.tray ||
    data?.data?.tray ||
    data?.data?.items ||
    data?.items ||
    data?.highlights ||
    (Array.isArray(data) ? data : [])

  const firstOwner = rawTray[0]?.user || data?.user || data?.profile || {}
  const highlights: HighlightItem[] = rawTray
    .map((node, i): HighlightItem | null => {
      const cover = toProxiedImage(pickCoverUrl(node))
      if (!cover) return null
      return {
        id: normalizeHighlightId(node.id || node.pk || `h${i}`),
        title: String(node.title || 'Highlight'),
        coverImage: cover,
        mediaCount: typeof node.media_count === 'number' ? node.media_count : undefined,
        stories: normalizeStories(node.items || []),
      }
    })
    .filter((x): x is HighlightItem => x !== null)

  return {
    profile: {
      username: firstOwner.username || username,
      displayName: firstOwner.full_name || firstOwner.displayName || username,
      profileImage: toProxiedImage(firstOwner.profile_pic_url_hd || firstOwner.profile_pic_url),
    },
    highlights,
  }
}

interface ResolvedUser {
  id: string
  username: string
  displayName: string
  profileImage: string
  isPrivate: boolean
  viewerLoggedIn?: boolean
}

function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function resolveProfileFromHtml(
  username: string,
  jar: Record<string, string>,
  sessionId?: string,
): Promise<{
  user: ResolvedUser | null
  status: number
  title: string
  viewerLoggedIn: boolean
  notFoundText: boolean
  authBlocked: boolean
}> {
  try {
    const cookieHeader = buildCookieHeader(jar, sessionId)
    const res = await fetch(`https://www.instagram.com/${encodeURIComponent(username)}/`, {
      headers: {
        'user-agent': WEB_USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'sec-fetch-site': 'none',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
        'upgrade-insecure-requests': '1',
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    })

    Object.assign(jar, extractCookies(res))
    const loc = res.headers.get('location') || ''
    if (res.status >= 300 && res.status < 400 && (loc.includes('login') || loc.includes('challenge'))) {
      return {
        user: null,
        status: res.status,
        title: 'redirect:login',
        viewerLoggedIn: false,
        notFoundText: false,
        authBlocked: true,
      }
    }

    const html = await res.text()
    const csrfMatch =
      html.match(/"csrf_token":"([^"]+)"/) || html.match(/\\"csrf_token\\":\\"([^"\\]+)\\"/)
    if (csrfMatch?.[1] && !jar.csrftoken) {
      jar.csrftoken = csrfMatch[1]
    }

    const viewerIdMatch = html.match(/"viewerId":"(\d+)"/) || html.match(/"actorID":"(\d+)"/)
    const viewerLoggedIn =
      Boolean(viewerIdMatch?.[1] && viewerIdMatch[1] !== '0') ||
      /"is_logged_in":true/.test(html) ||
      /\\"is_logged_in\\":true/.test(html)

    const htmlTitleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i)
    const htmlTitle = htmlTitleMatch ? unescapeHtml(htmlTitleMatch[1]).trim() : ''

    const notFoundText =
      html.includes("Sorry, this page isn't available.") || /Page Not Found/i.test(htmlTitle)

    const uEsc = escapeRegExp(username)
    const idMatch =
      html.match(/"profile_id":"(\d+)"/) ||
      html.match(/\\"profile_id\\":\\"(\d+)\\"/) ||
      html.match(/"logging_page_id":"profilePage_(\d+)"/) ||
      html.match(/\\"logging_page_id\\":\\"profilePage_(\d+)\\"/) ||
      html.match(/"page_id":"profilePage_(\d+)"/) ||
      html.match(new RegExp(`"id":"(\\d+)"[^}]{0,250}"username":"${uEsc}"`, 'i')) ||
      html.match(new RegExp(`"username":"${uEsc}"[^}]{0,250}"id":"(\\d+)"`, 'i')) ||
      html.match(new RegExp(`"pk":"(\\d+)"[^}]{0,250}"username":"${uEsc}"`, 'i')) ||
      html.match(/"target_id":"(\d+)"/) ||
      html.match(/"user_id":"(\d+)"/) ||
      html.match(/\\"user_id\\":\\"(\d+)\\"/) ||
      html.match(/"props":\{"id":"(\d+)"/)

    const titleMatch = html.match(/<meta property="og:title" content="([^"]+)"/i)
    const imgMatch = html.match(/<meta property="og:image" content="([^"]+)"/i)
    const userPrivateMatch =
      html.match(new RegExp(`"username":"${uEsc}"[^}]{0,400}"is_private":(true|false)`, 'i')) ||
      html.match(new RegExp(`"is_private":(true|false)[^}]{0,400}"username":"${uEsc}"`, 'i'))
    const isPrivate = userPrivateMatch?.[1]?.toLowerCase() === 'true'

    if (idMatch?.[1]) {
      const rawTitle = titleMatch ? unescapeHtml(titleMatch[1]) : htmlTitle || username
      const displayName = rawTitle.split('(@')[0]?.trim() || username
      const pic = imgMatch?.[1] ? unescapeHtml(imgMatch[1]) : ''
      return {
        user: {
          id: idMatch[1],
          username,
          displayName,
          profileImage: toProxiedImage(pic),
          isPrivate,
        },
        status: res.status,
        title: htmlTitle,
        viewerLoggedIn,
        notFoundText: false,
        authBlocked: false,
      }
    }

    const isLoginWall =
      html.includes('/accounts/login') || /Login/i.test(htmlTitle) || html.includes('challenge')
    return { user: null, status: res.status, title: htmlTitle, viewerLoggedIn, notFoundText, authBlocked: isLoginWall }
  } catch {
    return { user: null, status: 0, title: 'fetch-error', viewerLoggedIn: false, notFoundText: false, authBlocked: false }
  }
}

async function resolveUserProfile(
  username: string,
  jar: Record<string, string>,
  sessionId?: string,
): Promise<ResolvedUser> {
  const referer = `https://www.instagram.com/${username}/`
  const trace: string[] = []
  let sawRateLimit = false
  let sawAuthBlock = false

  // 1. Bootstrap cookies & try HTML profile page
  const htmlProbe = await resolveProfileFromHtml(username, jar, sessionId)
  trace.push(
    `html:${htmlProbe.status}${htmlProbe.user ? '(ok)' : htmlProbe.authBlocked ? '(login)' : htmlProbe.title ? `(${htmlProbe.title.slice(0, 32)})` : ''}`,
  )
  if (htmlProbe.authBlocked) sawAuthBlock = true

  // Ensure csrftoken if still missing
  if (!jar.csrftoken) {
    try {
      const homeRes = await fetch('https://www.instagram.com/', {
        headers: { 'user-agent': WEB_USER_AGENT, ...(sessionId ? { cookie: `sessionid=${sessionId}` } : {}) },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      })
      Object.assign(jar, extractCookies(homeRes))
    } catch {
      // ignore
    }
  }

  // 2. Try web_profile_info (web headers) and mobile usernameinfo (mobile headers)
  const profileAttempts: [string, string, Record<string, string>][] = [
    [
      'www_info',
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      webHeaders({ sessionId, cookies: jar, referer }),
    ],
    [
      'i_info',
      `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      mobileHeaders({ sessionId, cookies: jar }),
    ],
    [
      'usernameinfo',
      `https://i.instagram.com/api/v1/users/${encodeURIComponent(username)}/usernameinfo/`,
      mobileHeaders({ sessionId, cookies: jar }),
    ],
  ]

  for (const [label, url, hdrs] of profileAttempts) {
    const res = await fetchJson(url, hdrs)
    Object.assign(jar, res.cookies)
    trace.push(`${label}:${res.status}`)

    if (res.status === 429) {
      sawRateLimit = true
      continue
    }
    const msg = String((res.json as any)?.message || '')
    if (
      res.loginRedirect ||
      res.status === 401 ||
      res.status === 403 ||
      (res.json as any)?.require_login ||
      /login|wait a few minutes|checkpoint|challenge/i.test(msg)
    ) {
      sawAuthBlock = true
      continue
    }

    const u = (res.json as any)?.data?.user || (res.json as any)?.user
    if (u?.id || u?.pk) {
      return {
        id: String(u.id || u.pk),
        username: u.username || username,
        displayName: u.full_name || u.username || username,
        profileImage: toProxiedImage(u.profile_pic_url_hd || u.profile_pic_url),
        isPrivate: Boolean(u.is_private && !u.followed_by_viewer),
      }
    }
  }

  // 3. Fallback to HTML probe result if it extracted the numeric profile ID
  if (htmlProbe.user) {
    return { ...htmlProbe.user, viewerLoggedIn: htmlProbe.viewerLoggedIn }
  }

  // 4. Fallback to Instagram search endpoints (both web & mobile)
  const searchAttempts: [string, string, Record<string, string>][] = [
    [
      'topsearch',
      `https://www.instagram.com/api/v1/web/search/topsearch/?context=blended&query=${encodeURIComponent(username)}`,
      webHeaders({ sessionId, cookies: jar, referer }),
    ],
    [
      'users_search',
      `https://i.instagram.com/api/v1/users/search/?q=${encodeURIComponent(username)}`,
      mobileHeaders({ sessionId, cookies: jar }),
    ],
  ]

  for (const [label, searchUrl, hdrs] of searchAttempts) {
    const searchRes = await fetchJson(searchUrl, hdrs)
    trace.push(`${label}:${searchRes.status}`)
    if (searchRes.status === 429) sawRateLimit = true
    if (
      searchRes.loginRedirect ||
      searchRes.status === 401 ||
      searchRes.status === 403 ||
      (searchRes.json as any)?.require_login
    ) {
      sawAuthBlock = true
    }

    const usersList: any[] = (searchRes.json as any)?.users || []
    const exact = usersList
      .map((entry) => entry?.user || entry)
      .find((u) => u?.username?.toLowerCase() === username)

    if (exact?.pk || exact?.id) {
      return {
        id: String(exact.pk || exact.id),
        username: exact.username || username,
        displayName: exact.full_name || exact.username || username,
        profileImage: toProxiedImage(exact.profile_pic_url),
        isPrivate: Boolean(exact.is_private && !exact.friendship_status?.following),
      }
    }
  }

  if (sawRateLimit) {
    throw new ApiError(429, 'RATE_LIMIT', 'Instagram rate limit reached. Please wait a moment and try again.')
  }
  if (sawAuthBlock || !sessionId) {
    throw new ApiError(
      401,
      'AUTH_REQUIRED',
      sessionId
        ? `Instagram rejected the profile lookup (${trace.join(', ')}). Your sessionid cookie may have expired or needs refreshing.`
        : `Instagram blocked unauthenticated access (${trace.join(', ')}). Connect your Instagram sessionid cookie or API provider key.`,
    )
  }

  if (htmlProbe.notFoundText || htmlProbe.status === 404) {
    throw new ApiError(404, 'NOT_FOUND', `Instagram user "@${username}" was not found (${trace.join(', ')}).`)
  }

  throw new ApiError(
    404,
    'NOT_FOUND',
    `Could not resolve "@${username}" (${trace.join(', ')}). Check the username or refresh your Instagram sessionid.`,
  )
}

async function fetchDirectInstagram(username: string, sessionId?: string): Promise<HighlightsPayload> {
  const jar: Record<string, string> = {}
  const resolved = await resolveUserProfile(username, jar, sessionId)

  const profile: ProfileItem = {
    username: resolved.username,
    displayName: resolved.displayName,
    profileImage: resolved.profileImage,
  }

  const wHeaders = webHeaders({ sessionId, cookies: jar, referer: `https://www.instagram.com/${resolved.username}/` })
  const mHeaders = mobileHeaders({ sessionId, cookies: jar })
  let highlights: HighlightItem[] = []
  let authBlocked = false
  const trayTrace: string[] = []

  // 1. Try modern POST GraphQL doc_id endpoint (used by Instagram Web Polaris)
  const docVars = JSON.stringify({
    after: null,
    before: null,
    first: 100,
    last: null,
    max_highlights_to_fetch_on_pagination: null,
    user_id: resolved.id,
  })
  const gqlPostEndpoints: [string, string][] = [
    ['gql_post', 'https://www.instagram.com/graphql/query'],
    ['api_gql', 'https://www.instagram.com/api/graphql'],
  ]

  for (const [label, gqlEndpoint] of gqlPostEndpoints) {
    try {
      const body = new URLSearchParams({
        variables: docVars,
        doc_id: '9532867876840543',
        fb_api_req_friendly_name: 'PolarisProfileHighlightsTrayContentQuery',
      }).toString()
      const postRes = await fetch(gqlEndpoint, {
        method: 'POST',
        headers: {
          ...wHeaders,
          'content-type': 'application/x-www-form-urlencoded',
          'x-fb-friendly-name': 'PolarisProfileHighlightsTrayContentQuery',
        },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      })
      trayTrace.push(`${label}:${postRes.status}`)
      if (postRes.status === 401 || postRes.status === 403 || (postRes.status >= 300 && postRes.status < 400)) {
        authBlocked = true
        continue
      }
      const postJson: any = await postRes.json().catch(() => null)
      const edges =
        postJson?.data?.highlights?.edges ||
        postJson?.data?.user?.edge_highlight_reels?.edges
      if (Array.isArray(edges) && edges.length) {
        highlights = edges
          .map((edge: any, idx: number): HighlightItem | null => {
            const node = edge?.node
            if (!node) return null
            const cover = toProxiedImage(pickCoverUrl(node))
            if (!cover) return null
            return {
              id: normalizeHighlightId(node.id || `h${idx}`),
              title: String(node.title || 'Highlight'),
              coverImage: cover,
              stories: [],
            }
          })
          .filter((x: HighlightItem | null): x is HighlightItem => x !== null)
        break
      }
    } catch {
      trayTrace.push(`${label}:err`)
    }
  }

  // 2. Try highlights tray endpoints (mobile UA on i.instagram.com, web UA on www.instagram.com)
  const trayAttempts: [string, string, Record<string, string>][] = [
    ['i_tray', `https://i.instagram.com/api/v1/highlights/${encodeURIComponent(resolved.id)}/highlights_tray/`, mHeaders],
    ['www_tray', `https://www.instagram.com/api/v1/highlights/${encodeURIComponent(resolved.id)}/highlights_tray/`, wHeaders],
  ]

  for (const [label, trayUrl, hdrs] of trayAttempts) {
    if (highlights.length) break
    const trayRes = await fetchJson(trayUrl, hdrs)
    trayTrace.push(`${label}:${trayRes.status}`)
    if (trayRes.loginRedirect || trayRes.status === 401 || trayRes.status === 403 || (trayRes.json as any)?.require_login) {
      authBlocked = true
      continue
    }
    if (trayRes.ok && Array.isArray((trayRes.json as any)?.tray)) {
      highlights = (trayRes.json as any).tray
        .map((item: any, idx: number): HighlightItem | null => {
          const cover = toProxiedImage(pickCoverUrl(item))
          if (!cover) return null
          return {
            id: normalizeHighlightId(item.id || `h${idx}`),
            title: String(item.title || 'Highlight'),
            coverImage: cover,
            mediaCount: typeof item.media_count === 'number' ? item.media_count : undefined,
            stories: normalizeStories(item.items || []),
          }
        })
        .filter((x: HighlightItem | null): x is HighlightItem => x !== null)
      break
    }
  }

  // 3. Fallback to legacy GET GraphQL query_hash
  if (!highlights.length) {
    const variables = JSON.stringify({
      user_id: resolved.id,
      include_chaining: false,
      include_reel: false,
      include_suggested_users: false,
      include_logged_out_extras: false,
      include_highlight_reels: true,
      include_live_status: false,
    })
    const gqlUrl = `https://www.instagram.com/graphql/query/?query_hash=d4d88dc1500312af6f937f7b804c68c3&variables=${encodeURIComponent(variables)}`
    const gqlRes = await fetchJson(gqlUrl, wHeaders)
    trayTrace.push(`gql:${gqlRes.status}`)

    if (gqlRes.loginRedirect || gqlRes.status === 401 || gqlRes.status === 403 || (gqlRes.json as any)?.require_login) {
      authBlocked = true
    }

    const edges = (gqlRes.json as any)?.data?.user?.edge_highlight_reels?.edges
    if (Array.isArray(edges)) {
      highlights = edges
        .map((edge: any, idx: number): HighlightItem | null => {
          const node = edge?.node
          if (!node) return null
          return {
            id: normalizeHighlightId(node.id || `h${idx}`),
            title: String(node.title || 'Highlight'),
            coverImage: toProxiedImage(pickCoverUrl(node)),
            stories: [],
          }
        })
        .filter((x): x is HighlightItem => x !== null && Boolean(x.coverImage))
    }
  }

  if (!highlights.length && resolved.isPrivate) {
    throw new ApiError(
      403,
      'PRIVATE_ACCOUNT',
      `@${resolved.username} is a private account. Highlightly can only read public profiles.`,
    )
  }

  if (!highlights.length && (authBlocked || !sessionId)) {
    const viewerStatus = resolved.viewerLoggedIn === false ? 'session:rejected-as-guest' : 'session:accepted'
    throw new ApiError(
      401,
      'AUTH_REQUIRED',
      sessionId
        ? `Instagram blocked the highlights tray request for @${resolved.username} (id:${resolved.id}, ${viewerStatus}, ${trayTrace.join(', ')}). Your sessionid may be expired or challenged.`
        : `Found @${resolved.username}, but Instagram requires a session cookie (sessionid) to fetch profile highlights.`,
    )
  }

  return { profile, highlights }
}

export async function fetchInstagramHighlights(
  rawUsername: string,
  opts: {
    providerKey?: string
    providerUrl?: string
    sessionId?: string
  },
): Promise<HighlightsPayload> {
  const username = rawUsername.trim().replace(/^@+/, '').toLowerCase()
  if (!isValidUsername(username)) {
    throw new ApiError(400, 'INVALID_USERNAME', 'Invalid Instagram username.')
  }

  const sessionId = cleanSessionId(opts.sessionId)

  if (opts.providerKey) {
    return fetchFromCustomProvider(username, opts.providerKey, opts.providerUrl)
  }

  return fetchDirectInstagram(username, sessionId)
}

export async function fetchHighlightStories(
  highlightId: string,
  opts: { sessionId?: string },
): Promise<StoryItem[]> {
  const sessionId = cleanSessionId(opts.sessionId)
  if (!sessionId) return []
  const reelId = normalizeHighlightId(highlightId)
  const headers = mobileHeaders({ sessionId })
  const url = `https://i.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`
  const res = await fetchJson(url, headers)
  if (!res.ok || !res.json) return []
  const reels = (res.json as any)?.reels || (res.json as any)?.reels_media || {}
  const reel = Array.isArray(reels) ? reels[0] : reels[reelId]
  return normalizeStories(reel?.items || [])
}
