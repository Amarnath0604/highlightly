(() => {
  const captured = {
    profilesByUsername: new Map(),
    highlightsByUserId: new Map(),
    latestHighlights: [],
    latestProfile: null,
  }

  function pickCover(node) {
    return (
      node?.cover_media?.cropped_image_version?.url ||
      node?.cover_media_cropped_thumbnail?.url ||
      node?.cover_media?.full_image_version?.url ||
      node?.cover_media?.thumbnail_src ||
      node?.cover_image ||
      ''
    )
  }

  function normalizeHighlightNode(node, idx) {
    if (!node || typeof node !== 'object') return null
    const coverImage = pickCover(node)
    if (!coverImage) return null
    const rawId = String(node.id || node.pk || `h${idx}`)
    const id = rawId.startsWith('highlight:') ? rawId : `highlight:${rawId}`
    return {
      id,
      title: String(node.title || 'Highlight'),
      coverImage,
      mediaCount: typeof node.media_count === 'number' ? node.media_count : undefined,
      stories: [],
    }
  }

  function walkObject(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 10) return

    // Profile object check
    if (typeof obj.username === 'string' && (obj.id || obj.pk) && (obj.profile_pic_url || obj.profile_pic_url_hd)) {
      const uname = obj.username.toLowerCase()
      const prof = {
        id: String(obj.id || obj.pk),
        username: obj.username,
        displayName: obj.full_name || obj.username,
        profileImage: obj.profile_pic_url_hd || obj.profile_pic_url,
        isPrivate: Boolean(obj.is_private && !obj.followed_by_viewer),
      }
      captured.profilesByUsername.set(uname, prof)
      captured.latestProfile = prof
    }

    // GraphQL highlights edges (Polaris or legacy)
    const edges =
      obj?.highlights?.edges ||
      obj?.edge_highlight_reels?.edges ||
      (Array.isArray(obj?.edges) && obj.edges[0]?.node?.cover_media ? obj.edges : null)
    if (Array.isArray(edges) && edges.length) {
      const list = edges.map((e, i) => normalizeHighlightNode(e?.node || e, i)).filter(Boolean)
      if (list.length) {
        captured.latestHighlights = list
        const uid = edges[0]?.node?.owner?.id || obj?.user?.id || obj?.id
        if (uid) captured.highlightsByUserId.set(String(uid), list)
      }
    }

    // Mobile/Web tray array
    if (Array.isArray(obj?.tray) && obj.tray.length && obj.tray[0]?.cover_media) {
      const list = obj.tray.map((item, i) => normalizeHighlightNode(item, i)).filter(Boolean)
      if (list.length) {
        captured.latestHighlights = list
        const uid = obj.tray[0]?.user?.pk || obj.tray[0]?.user?.id
        if (uid) captured.highlightsByUserId.set(String(uid), list)
      }
    }

    if (Array.isArray(obj)) {
      for (const item of obj) walkObject(item, depth + 1)
    } else {
      for (const key of Object.keys(obj)) {
        if (key === 'extensions' || key === 'viewer') continue
        walkObject(obj[key], depth + 1)
      }
    }
  }

  window.addEventListener('highlightly:ig-captured', (ev) => {
    const detail = ev?.detail
    if (detail?.data) walkObject(detail.data)
  })

  function scanEmbeddedScripts() {
    const scripts = document.querySelectorAll('script[type="application/json"]')
    for (const s of scripts) {
      const txt = s.textContent || ''
      if (!txt.includes('cover_media') && !txt.includes('profile_pic_url')) continue
      try {
        walkObject(JSON.parse(txt))
      } catch {
        // ignore
      }
    }
  }

  function getCookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
    return m ? decodeURIComponent(m[1]) : ''
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms))
  }

  async function inPageApiFetch(username) {
    const csrf = getCookie('csrftoken')
    const headers = {
      'x-ig-app-id': '936619743392459',
      'x-requested-with': 'XMLHttpRequest',
      ...(csrf ? { 'x-csrftoken': csrf } : {}),
    }

    let profile = captured.profilesByUsername.get(username.toLowerCase()) || null

    if (!profile) {
      try {
        const r = await fetch(
          `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
          { headers, credentials: 'include' },
        )
        if (r.ok) {
          const j = await r.json()
          const u = j?.data?.user
          if (u?.id) {
            profile = {
              id: String(u.id),
              username: u.username || username,
              displayName: u.full_name || u.username || username,
              profileImage: u.profile_pic_url_hd || u.profile_pic_url || '',
              isPrivate: Boolean(u.is_private && !u.followed_by_viewer),
            }
          }
          walkObject(j)
        }
      } catch {
        // ignore
      }
    }

    if (profile?.id && captured.highlightsByUserId.has(profile.id)) {
      return { profile, highlights: captured.highlightsByUserId.get(profile.id) }
    }

    if (profile?.id) {
      // Try GraphQL doc_id inside logged-in page context
      try {
        const body = new URLSearchParams({
          variables: JSON.stringify({
            after: null,
            before: null,
            first: 100,
            last: null,
            max_highlights_to_fetch_on_pagination: null,
            user_id: profile.id,
          }),
          doc_id: '9532867876840543',
          fb_api_req_friendly_name: 'PolarisProfileHighlightsTrayContentQuery',
        }).toString()
        const r = await fetch('https://www.instagram.com/graphql/query', {
          method: 'POST',
          headers: {
            ...headers,
            'content-type': 'application/x-www-form-urlencoded',
            'x-fb-friendly-name': 'PolarisProfileHighlightsTrayContentQuery',
          },
          body,
          credentials: 'include',
        })
        if (r.ok) {
          const j = await r.json()
          walkObject(j)
          const list = captured.highlightsByUserId.get(profile.id) || captured.latestHighlights
          if (list?.length) return { profile, highlights: list }
        }
      } catch {
        // ignore
      }
    }

    return { profile, highlights: captured.latestHighlights }
  }

  function readDomProfile(fallbackUsername) {
    const header = document.querySelector('header') || document.querySelector('main')
    const avatarImg =
      header?.querySelector('img[alt*="profile picture"]') ||
      header?.querySelector('img') ||
      document.querySelector('meta[property="og:image"]')
    const profileImage = avatarImg?.getAttribute('src') || avatarImg?.getAttribute('content') || ''
    const titleEl = header?.querySelector('h1, h2')
    const displayName = titleEl?.textContent?.trim() || fallbackUsername
    return {
      username: fallbackUsername,
      displayName,
      profileImage,
    }
  }

  function collectVisibleDomHighlights(seenMap) {
    // Instagram renders highlights in <ul> inside <main> above the profile tabs, with <li> items containing <img> + title
    const main = document.querySelector('main') || document.body
    const lists = Array.from(main.querySelectorAll('ul'))
    let targetUl = null

    for (const ul of lists) {
      const items = ul.querySelectorAll('li')
      if (!items.length) continue
      const hasHighlightLinks = ul.querySelector('a[href*="/stories/highlights/"]')
      const imgs = ul.querySelectorAll('img')
      // Highlight tray sits near top of main (before post grid) and each li has a single circular thumbnail + short label
      if (hasHighlightLinks || (imgs.length >= 1 && items[0].querySelector('img') && items[0].textContent.trim().length <= 40)) {
        // Skip post grid (3-column post grid has /p/ or /reel/ links)
        if (!ul.querySelector('a[href*="/p/"], a[href*="/reel/"]')) {
          targetUl = ul
          break
        }
      }
    }

    if (!targetUl) return { targetUl: null, added: 0 }

    let added = 0
    const lis = Array.from(targetUl.querySelectorAll('li'))
    for (const li of lis) {
      const img = li.querySelector('img')
      if (!img) continue
      const src = img.currentSrc || img.src || ''
      if (!src) continue

      const link = li.querySelector('a[href*="/stories/highlights/"]')
      const hrefMatch = link?.getAttribute('href')?.match(/\/stories\/highlights\/(\d+)/)
      let title = ''
      // Find shortest visible leaf text node inside li
      const spans = Array.from(li.querySelectorAll('span, div'))
        .map((el) => (el.children.length === 0 ? el.textContent?.trim() || '' : ''))
        .filter((t) => t && t !== 'New')
      if (spans.length) {
        title = spans[spans.length - 1]
      } else {
        title = (img.alt || '').replace(/'s story highlight$/i, '').trim() || 'Highlight'
      }

      const key = hrefMatch?.[1] ? `highlight:${hrefMatch[1]}` : `${title}::${src.split('?')[0]}`
      if (!seenMap.has(key)) {
        seenMap.set(key, {
          id: hrefMatch?.[1] ? `highlight:${hrefMatch[1]}` : `dom-${seenMap.size}`,
          title,
          coverImage: src,
          stories: [],
        })
        added++
      }
    }
    return { targetUl, added }
  }

  async function extractDomWithPagination() {
    const seen = new Map()
    let { targetUl } = collectVisibleDomHighlights(seen)
    if (!targetUl) return []

    // Find carousel container and click Next arrow if highlights paginate horizontally
    const container = targetUl.closest('div[role="presentation"], section, div') || targetUl.parentElement?.parentElement
    for (let step = 0; step < 25; step++) {
      const nextBtn =
        container?.parentElement?.querySelector('button[aria-label="Next"], button[aria-label*="Next"]') ||
        targetUl.parentElement?.parentElement?.querySelector('button[aria-label="Next"]')
      if (!nextBtn || nextBtn.disabled) break
      nextBtn.click()
      await sleep(450)
      const res = collectVisibleDomHighlights(seen)
      if (res.added === 0 && step > 1) break
    }

    return Array.from(seen.values())
  }

  async function extractHighlightsForPage(requestedUsername) {
    scanEmbeddedScripts()

    const pathUser = location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() || ''
    const username = (requestedUsername || pathUser).replace(/^@+/, '').toLowerCase()

    // Give Instagram SPA a short window to finish mounting highlights if page just loaded
    for (let wait = 0; wait < 8; wait++) {
      scanEmbeddedScripts()
      if (captured.latestHighlights.length || document.querySelector('main ul li img')) break
      await sleep(350)
    }

    const apiResult = await inPageApiFetch(username)
    let profile = apiResult.profile || captured.profilesByUsername.get(username) || readDomProfile(username)
    let highlights = apiResult.highlights || []

    if (!highlights.length) {
      highlights = await extractDomWithPagination()
    }

    return {
      profile: {
        username: profile.username || username,
        displayName: profile.displayName || username,
        profileImage: profile.profileImage || '',
      },
      highlights,
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'IG_EXTRACT_HIGHLIGHTS') {
      extractHighlightsForPage(msg.username)
        .then((payload) => sendResponse({ ok: true, payload }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Failed to extract highlights' }))
      return true
    }
    return false
  })
})()
