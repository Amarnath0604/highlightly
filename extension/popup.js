const statusEl = document.getElementById('status')
const appUrlInput = document.getElementById('appUrlInput')
const usernameInput = document.getElementById('usernameInput')
const fetchBtn = document.getElementById('fetchBtn')
const activeCard = document.getElementById('activeCard')
const activeLabel = document.getElementById('activeLabel')
const sendCurrentBtn = document.getElementById('sendCurrentBtn')

function setStatus(msg, kind = '') {
  statusEl.textContent = msg
  statusEl.className = `status ${kind}`
}

async function init() {
  const { highlightlyAppUrl } = await chrome.storage.local.get(['highlightlyAppUrl'])
  if (highlightlyAppUrl) appUrlInput.value = highlightlyAppUrl

  appUrlInput.addEventListener('change', () => {
    const val = appUrlInput.value.trim().replace(/\/+$/, '') || 'http://localhost:5173'
    appUrlInput.value = val
    chrome.storage.local.set({ highlightlyAppUrl: val })
  })

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (tab?.url) {
    try {
      const u = new URL(tab.url)
      if (u.hostname.endsWith('instagram.com')) {
        const seg = u.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || ''
        if (seg && !['explore', 'reels', 'direct', 'accounts', 'stories', 'p'].includes(seg)) {
          activeCard.style.display = 'block'
          activeLabel.textContent = `Current tab: @${seg}`
          sendCurrentBtn.onclick = () => {
            sendCurrentBtn.disabled = true
            setStatus(`Reading @${seg} highlights…`)
            chrome.runtime.sendMessage(
              {
                type: 'EXT_EXTRACT_AND_SEND_TAB',
                tabId: tab.id,
                username: seg,
                appUrl: appUrlInput.value.trim(),
              },
              (res) => {
                sendCurrentBtn.disabled = false
                if (res?.ok) {
                  setStatus(`Sent ${res.count} highlights to Highlightly!`, 'ok')
                } else {
                  setStatus(res?.error || 'Could not extract highlights.', 'err')
                }
              },
            )
          }
        }
      }
    } catch {
      // ignore
    }
  }
}

fetchBtn.addEventListener('click', () => {
  const username = usernameInput.value.trim().replace(/^@+/, '').toLowerCase()
  if (!username) return setStatus('Enter an Instagram username.', 'err')
  fetchBtn.disabled = true
  setStatus(`Fetching @${username} via Chrome session…`)
  chrome.runtime.sendMessage(
    {
      type: 'EXT_FETCH_AND_OPEN',
      username,
      appUrl: appUrlInput.value.trim(),
    },
    (res) => {
      fetchBtn.disabled = false
      if (res?.ok) {
        setStatus(`Opened Highlightly with ${res.count} highlights!`, 'ok')
      } else {
        setStatus(res?.error || 'Failed to fetch highlights.', 'err')
      }
    },
  )
})

usernameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') fetchBtn.click()
})

init()
