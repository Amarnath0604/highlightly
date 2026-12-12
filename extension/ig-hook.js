(() => {
  if (window.__highlightlyHooked) return
  window.__highlightlyHooked = true

  function emit(detail) {
    try {
      window.dispatchEvent(new CustomEvent('highlightly:ig-captured', { detail }))
    } catch {
      // ignore
    }
  }

  function looksInterestingUrl(url) {
    return (
      typeof url === 'string' &&
      (url.includes('/graphql') ||
        url.includes('web_profile_info') ||
        url.includes('highlights_tray') ||
        url.includes('reels_media'))
    )
  }

  function inspectPayload(url, data) {
    if (!data || typeof data !== 'object') return
    emit({ url: String(url || ''), data })
  }

  const origFetch = window.fetch
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args)
    try {
      const req = args[0]
      const url = typeof req === 'string' ? req : req && req.url ? req.url : ''
      if (looksInterestingUrl(url)) {
        res
          .clone()
          .json()
          .then((json) => inspectPayload(url, json))
          .catch(() => {})
      }
    } catch {
      // ignore
    }
    return res
  }

  const origOpen = XMLHttpRequest.prototype.open
  const origSend = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__hlUrl = typeof url === 'string' ? url : String(url || '')
    return origOpen.call(this, method, url, ...rest)
  }
  XMLHttpRequest.prototype.send = function (...args) {
    if (looksInterestingUrl(this.__hlUrl)) {
      this.addEventListener('load', () => {
        try {
          if (typeof this.responseText === 'string' && this.responseText.trim().startsWith('{')) {
            inspectPayload(this.__hlUrl, JSON.parse(this.responseText))
          }
        } catch {
          // ignore
        }
      })
    }
    return origSend.apply(this, args)
  }
})()
