const DEFAULT_APP_URL = 'http://localhost:5173'

async function urlToDataUrl(url) {
  if (!url || url.startsWith('data:')) return url || ''
  try {
    const res = await fetch(url, { credentials: 'omit' })
    if (!res.ok) return url
    const blob = await res.blob()
    const buf = await blob.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    const mime = blob.type || 'image/jpeg'
    return `data:${mime};base64,${btoa(bin)}`
  } catch {
    return url
  }
}

async function inlineImages(payload) {
  const profileImage = await urlToDataUrl(payload.profile?.profileImage)
  const highlights = payload.highlights || []
  const out = new Array(highlights.length)

  // Convert in batches of 6 so large profiles load quickly
  const batchSize = 6
  for (let i = 0; i < highlights.length; i += batchSize) {
    const slice = highlights.slice(i, i + batchSize)
    const converted = await Promise.all(
      slice.map(async (h) => ({
        ...h,
        coverImage: await urlToDataUrl(h.coverImage),
      })),
    )
    converted.forEach((item, idx) => {
      out[i + idx] = item
    })
  }

  return {
    profile: {
      ...payload.profile,
      profileImage,
    },
    highlights: out,
  }
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated)
      reject(new Error('Timed out loading Instagram profile tab.'))
    }, timeoutMs)

    function onUpdated(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
  })
}

async function sendExtractWithRetry(tabId, username) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: 'IG_EXTRACT_HIGHLIGHTS', username })
      if (res) return res
    } catch {
      await new Promise((r) => setTimeout(r, 400))
    }
  }
  throw new Error('Could not communicate with Instagram page script.')
}

async function fetchHighlightsForUsername(username) {
  const clean = String(username || '').trim().replace(/^@+/, '').toLowerCase()
  if (!clean) throw new Error('Username is required.')

  const targetUrl = `https://www.instagram.com/${encodeURIComponent(clean)}/`
  const existingTabs = await chrome.tabs.query({ url: `https://www.instagram.com/${clean}*` })
  let tab = existingTabs[0]
  let created = false

  if (!tab) {
    tab = await chrome.tabs.create({ url: targetUrl, active: false })
    created = true
    await waitForTabComplete(tab.id)
  }

  try {
    const res = await sendExtractWithRetry(tab.id, clean)
    if (!res?.ok) {
      throw new Error(res?.error || 'Failed to extract highlights from Instagram.')
    }
    const payload = res.payload
    if (!payload?.highlights?.length) {
      throw new Error(
        `No highlights found for @${clean}. Make sure you are logged into Instagram in Chrome and the account is public.`,
      )
    }
    return await inlineImages(payload)
  } finally {
    if (created && tab?.id) {
      chrome.tabs.remove(tab.id).catch(() => {})
    }
  }
}

async function getAppUrl() {
  const stored = await chrome.storage.local.get(['highlightlyAppUrl'])
  return stored.highlightlyAppUrl || DEFAULT_APP_URL
}

async function pushPayloadToHighlightly(payload, preferredUrl) {
  const appUrl = preferredUrl || (await getAppUrl())
  await chrome.storage.local.set({ pendingImport: payload })

  const origin = new URL(appUrl).origin
  const tabs = await chrome.tabs.query({ url: `${origin}/*` })
  if (tabs.length && tabs[0].id) {
    await chrome.tabs.update(tabs[0].id, { active: true })
    chrome.tabs.sendMessage(tabs[0].id, { type: 'HIGHLIGHTLY_PUSH_HIGHLIGHTS', payload }).catch(() => {})
    return
  }

  await chrome.tabs.create({ url: appUrl, active: true })
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'EXT_FETCH_USER') {
    fetchHighlightsForUsername(msg.username)
      .then((payload) => sendResponse({ ok: true, payload }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Extension fetch failed.' }))
    return true
  }

  if (msg?.type === 'EXT_EXTRACT_AND_SEND_TAB') {
    ;(async () => {
      const res = await sendExtractWithRetry(msg.tabId, msg.username)
      if (!res?.ok) throw new Error(res?.error || 'Failed to read highlights.')
      if (!res.payload?.highlights?.length) {
        throw new Error('No highlights found on this Instagram profile page.')
      }
      const inlined = await inlineImages(res.payload)
      await pushPayloadToHighlightly(inlined, msg.appUrl)
      return inlined
    })()
      .then((payload) => sendResponse({ ok: true, count: payload.highlights.length }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Failed to send highlights.' }))
    return true
  }

  if (msg?.type === 'EXT_FETCH_AND_OPEN') {
    fetchHighlightsForUsername(msg.username)
      .then(async (payload) => {
        await pushPayloadToHighlightly(payload, msg.appUrl)
        sendResponse({ ok: true, count: payload.highlights.length })
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Extension fetch failed.' }))
    return true
  }

  if (msg?.type === 'EXT_CONSUME_PENDING') {
    chrome.storage.local
      .get(['pendingImport'])
      .then(async ({ pendingImport }) => {
        if (pendingImport) {
          await chrome.storage.local.remove(['pendingImport'])
        }
        sendResponse({ payload: pendingImport || null })
      })
      .catch(() => sendResponse({ payload: null }))
    return true
  }

  return false
})
