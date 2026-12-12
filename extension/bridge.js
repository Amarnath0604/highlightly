(() => {
  document.documentElement.dataset.highlightlyExt = '1.0.0'

  function notifyReady() {
    window.postMessage({ type: 'HIGHLIGHTLY_EXT_READY', version: '1.0.0' }, '*')
  }

  notifyReady()
  window.addEventListener('DOMContentLoaded', notifyReady)

  // Check if extension opened this Highlightly tab with pending imported highlights
  chrome.runtime.sendMessage({ type: 'EXT_CONSUME_PENDING' }, (res) => {
    if (chrome.runtime.lastError || !res?.payload) return
    const sendPending = () =>
      window.postMessage({ type: 'HIGHLIGHTLY_PUSH_HIGHLIGHTS', payload: res.payload }, '*')
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => setTimeout(sendPending, 50), { once: true })
    } else {
      setTimeout(sendPending, 50)
    }
  })

  // Listen for fetch requests initiated from the Highlightly web app
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return
    if (event.data.type === 'HIGHLIGHTLY_PING_EXT') {
      notifyReady()
      return
    }
    if (event.data.type === 'HIGHLIGHTLY_FETCH_REQUEST') {
      const { requestId, username } = event.data
      chrome.runtime.sendMessage({ type: 'EXT_FETCH_USER', username }, (res) => {
        if (chrome.runtime.lastError) {
          window.postMessage(
            {
              type: 'HIGHLIGHTLY_FETCH_RESPONSE',
              requestId,
              ok: false,
              error: chrome.runtime.lastError.message || 'Extension communication error.',
            },
            '*',
          )
          return
        }
        window.postMessage(
          {
            type: 'HIGHLIGHTLY_FETCH_RESPONSE',
            requestId,
            ok: Boolean(res?.ok),
            payload: res?.payload || null,
            error: res?.error || null,
          },
          '*',
        )
      })
    }
  })

  // Listen for direct pushes from the extension popup
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'HIGHLIGHTLY_PUSH_HIGHLIGHTS' && msg.payload) {
      window.postMessage({ type: 'HIGHLIGHTLY_PUSH_HIGHLIGHTS', payload: msg.payload }, '*')
    }
  })
})()
