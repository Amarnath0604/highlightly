import { useEffect, useRef, useState } from 'react'
import type { Cfg, Highlight, Profile } from './types'
import { FetchHighlightsError, fetchHighlightStories, fetchHighlights, isExtensionReady } from './provider'
import { draw, exportBlob, EXT, layout, PRESETS } from './collage'
import { StoryViewer } from '@/components/ui/story-viewer'

const DEF: Cfg = {
  cols: 7,
  size: 1,
  gap: 1.2,
  bg: '#0b0e13',
  labels: true,
  border: 2,
  bc: '#2a303b',
  preset: '1080x1350',
  w: 1080,
  h: 1350,
  fmt: 'image/png',
  q: 90,
  rg: 2.8,
  top: true,
  center: false,
}

type View = 'home' | 'select' | 'edit'
const SESSION_KEY = 'highlightly_ig_session_id'

const Seg = <T extends string | number>({
  v,
  opts,
  on,
}: {
  v: T
  opts: [T, string][]
  on: (v: T) => void
}) => (
  <div className="seg">
    {opts.map(([o, l]) => (
      <button key={String(o)} type="button" className={o === v ? 'on' : ''} onClick={() => on(o)}>
        {l}
      </button>
    ))}
  </div>
)

function ExportModal({
  c,
  L,
  user,
  close,
}: {
  c: Cfg
  L: Highlight[]
  user: string
  close: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (ref.current) draw(ref.current, c.w, c.h, c, L)
  }, [c, L])

  const dl = async () => {
    setBusy(true)
    try {
      const b = await exportBlob(c, L)
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = `highlightly-${user}-collage.${EXT[c.fmt]}`
      a.click()
      URL.revokeObjectURL(a.href)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mo" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="in">
        <b>Final Image Preview</b>
        <div className="ws" style={{ margin: '12px 0' }}>
          <canvas ref={ref} />
        </div>
        <div className="note">
          {c.w} × {c.h}px · {PRESETS[c.preset]?.[1] ?? 'custom'} · {EXT[c.fmt].toUpperCase()} · {L.length}{' '}
          highlights · {c.cols} per row
        </div>
        <div className="bar">
          <button type="button" className="gh" onClick={close}>
            ← Back to editor
          </button>
          <span className="sp" />
          <button type="button" className="btn" disabled={busy} onClick={dl}>
            {busy ? 'Exporting…' : 'Download Final Image'}
          </button>
        </div>
      </div>
    </div>
  )
}

function SessionModal({
  sessionId,
  extReady,
  onSave,
  close,
}: {
  sessionId: string
  extReady: boolean
  onSave: (val: string) => void
  close: () => void
}) {
  const [val, setVal] = useState(sessionId)

  return (
    <div className="mo" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="in" style={{ maxWidth: 560 }}>
        <b>Instagram Connection Settings</b>
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 12,
            border: '1px solid var(--bd)',
            background: 'var(--bg)',
          }}
        >
          <b>
            Option 1: Chrome Extension {extReady ? '(✓ Connected)' : '(Recommended — no cookie copying)'}
          </b>
          <div className="note" style={{ marginTop: 6, lineHeight: 1.5 }}>
            1. Open <code>chrome://extensions</code> in Chrome and enable <b>Developer mode</b>.
            <br />
            2. Click <b>Load unpacked</b> and select this project&apos;s <code>extension/</code> folder.
            <br />
            3. Keep Instagram logged in inside Chrome, then enter any username here or click the extension icon on
            any Instagram profile tab.
          </div>
        </div>

        <div className="ctl" style={{ marginTop: 14 }}>
          <label>Option 2: Instagram sessionid cookie (fallback if not using the extension)</label>
          <input
            type="password"
            placeholder="Paste Instagram sessionid cookie"
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
          <div className="note">
            Or configure <code>INSTAGRAM_PROVIDER_KEY</code> / <code>INSTAGRAM_SESSION_ID</code> in{' '}
            <code>.env.local</code>.
          </div>
        </div>
        <div className="bar">
          {sessionId && (
            <button
              type="button"
              className="gh"
              onClick={() => {
                onSave('')
                close()
              }}
            >
              Clear saved cookie
            </button>
          )}
          <span className="sp" />
          <button type="button" className="gh" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSave(val.trim())
              close()
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [view, setView] = useState<View>('home')
  const [user, setUser] = useState('')
  const [err, setErr] = useState('')
  const [authNeeded, setAuthNeeded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [hls, setHls] = useState<Highlight[]>([])
  const [demo, setDemo] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [order, setOrder] = useState<string[]>([])
  const [cfg, setCfg] = useState<Cfg>(DEF)
  const [exp, setExp] = useState(false)
  const [showAuthModal, setShowAuthModal] = useState(false)
  const [extReady, setExtReady] = useState(() => isExtensionReady())
  const [sessionId, setSessionId] = useState(() => localStorage.getItem(SESSION_KEY) || '')
  const [inlineSession, setInlineSession] = useState('')

  const cv = useRef<HTMLCanvasElement>(null)
  const drag = useRef<number | null>(null)
  const from = useRef(-1)

  const L = order.map((id) => hls.find((h) => h.id === id)).filter((h): h is Highlight => !!h)
  const set = (p: Partial<Cfg>) => setCfg((c) => ({ ...c, ...p }))

  const saveSession = (next: string) => {
    setSessionId(next)
    if (next) localStorage.setItem(SESSION_KEY, next)
    else localStorage.removeItem(SESSION_KEY)
  }

  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || !event.data) return
      if (event.data.type === 'HIGHLIGHTLY_EXT_READY') {
        setExtReady(true)
      }
      if (event.data.type === 'HIGHLIGHTLY_PUSH_HIGHLIGHTS' && event.data.payload?.highlights?.length) {
        const p = event.data.payload
        setErr('')
        setAuthNeeded(false)
        setProfile(p.profile)
        setHls(p.highlights)
        setDemo(false)
        setUser(p.profile?.username || '')
        const allIds = p.highlights.map((h: Highlight) => h.id)
        setSel(new Set(allIds))
        setOrder(allIds)
        setView('select')
      }
    }
    window.addEventListener('message', onMsg)
    window.postMessage({ type: 'HIGHLIGHTLY_PING_EXT' }, '*')
    return () => window.removeEventListener('message', onMsg)
  }, [])

  useEffect(() => {
    if (view === 'edit' && cv.current) {
      const W = Math.min(cfg.w, 1200)
      draw(cv.current, W, Math.round((W * cfg.h) / cfg.w), cfg, L)
    }
  }, [view, cfg, order, hls])

  async function fetchH(override?: { sessionId?: string; forceDemo?: boolean }) {
    const u = user.trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase() || (override?.forceDemo ? 'sample' : '')
    setErr('')
    setAuthNeeded(false)
    if (!/^[a-z0-9._]{1,30}$/.test(u)) {
      return setErr('Invalid username. Use letters, numbers, periods and underscores (max 30).')
    }
    setUser(u)
    setLoading(true)
    try {
      const sid = override?.sessionId ?? sessionId
      const r = await fetchHighlights(u, { sessionId: sid, forceDemo: override?.forceDemo })
      if (!r.hls.length) throw new Error(`No highlights found for @${u}.`)
      setProfile(r.profile)
      setHls(r.hls)
      setDemo(r.demo)
      // Select ALL highlights by default so the generated collage takes all highlights unless customized
      const allIds = r.hls.map((h) => h.id)
      setSel(new Set(allIds))
      setOrder(allIds)
      setView('select')
    } catch (e) {
      if (e instanceof FetchHighlightsError && (e.code === 'AUTH_REQUIRED' || e.code === 'UNAVAILABLE')) {
        setAuthNeeded(true)
      }
      setErr(e instanceof Error ? e.message : 'Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const move = (a: number, b: number) => {
    if (a < 0 || b < 0 || a === b) return
    setOrder((o) => {
      const n = [...o]
      const [x] = n.splice(a, 1)
      n.splice(b, 0, x)
      return n
    })
  }

  const hit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = cv.current!
    const b = el.getBoundingClientRect()
    const x = ((e.clientX - b.left) * el.width) / b.width
    const y = ((e.clientY - b.top) * el.height) / b.height
    return layout(cfg, el.width, el.height, order.length).findIndex(
      (p) => Math.hypot(p.x - x, p.y - y) <= p.d / 2 + p.lab,
    )
  }

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })

  const theme = () => {
    const r = document.documentElement
    const d = r.dataset.theme === 'dark' || (!r.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches)
    r.dataset.theme = d ? 'light' : 'dark'
  }

  const quickDownload = async () => {
    const b = await exportBlob(cfg, L)
    if (!b) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = `highlightly-${profile?.username ?? 'user'}-collage.${EXT[cfg.fmt]}`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const titles: Record<View, string> = {
    home: 'Home',
    select: 'Create Collage › Configure & Select Highlights',
    edit: 'Create Collage › Final Image Editor',
  }

  const selectedCount = sel.size
  const estRows = selectedCount > 0 ? Math.ceil(selectedCount / Math.max(1, cfg.cols)) : 0

  return (
    <>
      <aside>
        <div className="logo">
          Highlight<i>ly</i>
        </div>
        <nav>
          <button type="button" className={view === 'home' ? 'on' : ''} onClick={() => setView('home')}>
            Home
          </button>
          <button
            type="button"
            className={view !== 'home' ? 'on' : ''}
            onClick={() => setView(hls.length ? 'select' : 'home')}
          >
            Create Collage
          </button>
          <button type="button" onClick={() => setShowAuthModal(true)}>
            <span>Instagram Auth</span>
            <small>{extReady ? 'Ext' : sessionId ? 'Set' : 'Setup'}</small>
          </button>
          {['My Projects', 'Templates'].map((n) => (
            <button type="button" key={n} disabled>
              <span>{n}</span>
              <small>Soon</small>
            </button>
          ))}
        </nav>
        <div className="aside-foot">
          <div className="note" style={{ marginTop: 0 }}>
            Desktop studio ready · 1080px+ export
          </div>
        </div>
      </aside>

      <main>
        <header>
          <h2>{titles[view]}</h2>
          <div className="hdr-act">
            <button type="button" className="gh" onClick={() => setShowAuthModal(true)}>
              {extReady ? '✓ Chrome Extension' : sessionId ? '✓ IG Cookie Saved' : 'Connect Instagram'}
            </button>
            <button type="button" className="gh" onClick={theme}>
              ◐ Theme
            </button>
          </div>
        </header>

        <div className="pg">
          {view === 'home' && (
            <>
              <div className="hero">
                <h1>Your Instagram Highlights, beautifully together.</h1>
                <p>
                  Enter any public Instagram username to fetch all profile highlights, choose your image size and
                  highlights per row, and export one clean collage image.
                </p>
                <div className="uf">
                  <input
                    placeholder="Enter Instagram username (e.g. natgeo)"
                    value={user}
                    onChange={(e) => setUser(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchH()}
                  />
                  <button type="button" className="btn" disabled={loading} onClick={() => fetchH()}>
                    {loading ? 'Fetching…' : 'Fetch Highlights'}
                  </button>
                </div>
                <div className="note">
                  Enter a public Instagram username.{' '}
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 0,
                      padding: 0,
                      color: 'var(--ac)',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                    onClick={() => fetchH({ forceDemo: true })}
                  >
                    Or load the 34-highlight sample set
                  </button>
                </div>

                {err && <div className="err">{err}</div>}

                {authNeeded && (
                  <div className="auth-box">
                    <b>Connect Instagram to fetch live profiles</b>
                    <p className="note" style={{ marginTop: 6 }}>
                      Load the included <code>extension/</code> folder in <code>chrome://extensions</code> (no cookie
                      copying needed), or paste your Instagram <code>sessionid</code> below:
                    </p>
                    <div className="uf" style={{ marginTop: 10 }}>
                      <input
                        type="password"
                        placeholder="Paste Instagram sessionid cookie"
                        value={inlineSession}
                        onChange={(e) => setInlineSession(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn"
                        disabled={!inlineSession.trim() || loading}
                        onClick={() => {
                          const s = inlineSession.trim()
                          saveSession(s)
                          fetchH({ sessionId: s })
                        }}
                      >
                        Save &amp; Fetch
                      </button>
                      <button
                        type="button"
                        className="gh"
                        onClick={() => fetchH({ forceDemo: true })}
                      >
                        Use Sample
                      </button>
                    </div>
                  </div>
                )}

                {loading && <div className="spin" />}
              </div>

              <div className="steps">
                {[
                  'Fetch|Enter any public Instagram username.',
                  'Configure|Pick image size & highlights per row.',
                  'Arrange|All highlights included; preview or reorder.',
                  'Download|Export crisp PNG, JPG or WebP.',
                ].map((s, i) => {
                  const [a, b] = s.split('|')
                  return (
                    <div className="card" key={a}>
                      <b>{i + 1}</b> {a}
                      <br />
                      <span className="note">{b}</span>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {view === 'select' && profile && (
            <>
              {demo && (
                <div className="demo">
                  <span>
                    Sample data mode: showing the 34 reference highlights. Connect your Instagram cookie or API key to
                    load live profiles.
                  </span>
                  <button type="button" className="gh" onClick={() => setView('home')}>
                    ← Fetch Live Profile
                  </button>
                </div>
              )}

              <div className="ph">
                {profile.profileImage && <img src={profile.profileImage} alt={profile.username} />}
                <div>
                  <b>@{profile.username}</b>
                  <div className="note" style={{ marginTop: 2 }}>
                    {profile.displayName} · {hls.length} highlights fetched
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="bar" style={{ marginTop: 0, marginBottom: 12 }}>
                  <b>
                    All Highlights ({selectedCount} of {hls.length} selected)
                  </b>
                  <span className="note" style={{ marginTop: 0 }}>
                    Click a circle to preview stories, or toggle ✓ to include/exclude
                  </span>
                  <span className="sp" />
                  <button type="button" className="gh" onClick={() => setSel(new Set(hls.map((h) => h.id)))}>
                    Select all
                  </button>
                  <button type="button" className="gh" onClick={() => setSel(new Set())}>
                    Clear
                  </button>
                </div>

                <div className="row">
                  {hls.map((h) => (
                    <div key={h.id} className={'tile ' + (sel.has(h.id) ? 'sel' : '')}>
                      <StoryViewer
                        stories={h.stories.map((x) => ({ id: x.id, type: x.type, src: x.mediaUrl }))}
                        username={h.title}
                        avatar={h.coverImage}
                        timestamp={h.stories[0]?.timestamp ?? new Date().toISOString()}
                        onOpen={async () => {
                          const list = await fetchHighlightStories(h.id, sessionId)
                          return list.map((x) => ({ id: x.id, type: x.type, src: x.mediaUrl }))
                        }}
                      />
                      <button
                        type="button"
                        className="ck"
                        aria-label={`Select ${h.title}`}
                        onClick={() => toggle(h.id)}
                      >
                        {sel.has(h.id) ? '✓' : '+'}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="cfg-grid">
                  <div className="ctl" style={{ marginBottom: 0 }}>
                    <label>1. Image Size (Final Output Resolution)</label>
                    <select
                      value={cfg.preset}
                      onChange={(e) => {
                        const k = e.target.value
                        set(
                          k === 'custom'
                            ? { preset: k }
                            : { preset: k, w: +k.split('x')[0], h: +k.split('x')[1] },
                        )
                      }}
                    >
                      {Object.entries(PRESETS).map(([k, [n, r]]) => (
                        <option key={k} value={k}>
                          {n} ({k === 'custom' ? 'custom' : `${k.replace('x', ' × ')} · ${r}`})
                        </option>
                      ))}
                    </select>
                    {cfg.preset === 'custom' && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <input
                          type="number"
                          min={200}
                          max={6000}
                          value={cfg.w}
                          aria-label="Custom width"
                          onChange={(e) => set({ w: Math.max(200, Math.min(6000, +e.target.value || 1080)) })}
                        />
                        <input
                          type="number"
                          min={200}
                          max={6000}
                          value={cfg.h}
                          aria-label="Custom height"
                          onChange={(e) => set({ h: Math.max(200, Math.min(6000, +e.target.value || 1350)) })}
                        />
                      </div>
                    )}
                    <div className="note">
                      Circle size:{' '}
                      <span style={{ display: 'inline-flex', gap: 6, marginLeft: 4 }}>
                        {(
                          [
                            [0.7, 'Small'],
                            [0.85, 'Medium'],
                            [1, 'Large'],
                          ] as [number, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={lbl}
                            type="button"
                            className={cfg.size === val ? 'gh on' : 'gh'}
                            style={{
                              padding: '2px 8px',
                              fontSize: 12,
                              background: cfg.size === val ? 'var(--ac)' : undefined,
                              color: cfg.size === val ? '#fff' : undefined,
                              borderColor: cfg.size === val ? 'var(--ac)' : undefined,
                            }}
                            onClick={() => set({ size: val })}
                          >
                            {lbl}
                          </button>
                        ))}
                      </span>
                    </div>
                  </div>

                  <div className="ctl" style={{ marginBottom: 0 }}>
                    <label>2. Number of Highlights per Row</label>
                    <div className="seg">
                      {[3, 4, 5, 6, 7, 8].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={cfg.cols === n ? 'on' : ''}
                          onClick={() => set({ cols: n })}
                        >
                          {n}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={cfg.cols}
                        aria-label="Custom highlights per row"
                        style={{ width: 64 }}
                        onChange={(e) => set({ cols: Math.max(1, Math.min(12, +e.target.value || 1)) })}
                      />
                    </div>
                    <div className="note">
                      {selectedCount > 0
                        ? `${selectedCount} highlights → ${estRows} row${estRows > 1 ? 's' : ''} (up to ${cfg.cols} per row)`
                        : 'Select at least 1 highlight to generate the image.'}
                    </div>
                  </div>
                </div>

                <div className="bar">
                  <button type="button" className="gh" onClick={() => setView('home')}>
                    ← Change Username
                  </button>
                  <span className="sp" />
                  <button
                    type="button"
                    className="btn"
                    disabled={!sel.size}
                    onClick={() => {
                      setOrder(hls.filter((h) => sel.has(h.id)).map((h) => h.id))
                      setView('edit')
                    }}
                  >
                    Generate Final Image ({selectedCount} highlights)
                  </button>
                </div>
              </div>
            </>
          )}

          {view === 'edit' && (
            <div className="ed">
              <div className="card">
                <b>Highlights ({L.length})</b>
                <div className="note" style={{ marginTop: 2, marginBottom: 10 }}>
                  Drag to reorder
                </div>
                <div className="ed-list">
                  {L.map((h, i) => (
                    <div
                      key={h.id}
                      className="li"
                      draggable
                      onDragStart={() => {
                        drag.current = i
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => move(drag.current ?? -1, i)}
                    >
                      <span>⠿</span>
                      <img src={h.coverImage} alt="" />
                      <span>{h.title}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${h.title}`}
                        onClick={() => {
                          const n = order.filter((x) => x !== h.id)
                          setOrder(n)
                          setSel(new Set(n))
                          if (!n.length) setView('select')
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="gh"
                  style={{ marginTop: 12, width: '100%' }}
                  onClick={() => setView('select')}
                >
                  ← Change selection
                </button>
              </div>

              <div>
                <div className="ws">
                  <canvas
                    ref={cv}
                    onPointerDown={(e) => {
                      from.current = hit(e)
                      e.currentTarget.setPointerCapture(e.pointerId)
                    }}
                    onPointerUp={(e) => {
                      const t = hit(e)
                      if (from.current >= 0 && t >= 0) move(from.current, t)
                      from.current = -1
                    }}
                  />
                </div>
                <div className="note" style={{ textAlign: 'center', marginTop: 8 }}>
                  {cfg.w} × {cfg.h}px · {cfg.cols} per row · drag circles on canvas to swap
                </div>
              </div>

              <div className="card ed-ctrl">
                <div className="ctl">
                  <label>Highlights per row</label>
                  <div className="seg">
                    {[3, 4, 5, 6, 7, 8].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={cfg.cols === n ? 'on' : ''}
                        onClick={() => set({ cols: n })}
                      >
                        {n}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={cfg.cols}
                      style={{ width: 60 }}
                      onChange={(e) => set({ cols: Math.max(1, Math.min(12, +e.target.value || 1)) })}
                    />
                  </div>
                </div>

                <div className="ctl">
                  <label>Image size</label>
                  <select
                    value={cfg.preset}
                    onChange={(e) => {
                      const k = e.target.value
                      set(
                        k === 'custom'
                          ? { preset: k }
                          : { preset: k, w: +k.split('x')[0], h: +k.split('x')[1] },
                      )
                    }}
                  >
                    {Object.entries(PRESETS).map(([k, [n, r]]) => (
                      <option key={k} value={k}>
                        {n} ({k === 'custom' ? 'custom' : `${k.replace('x', ' × ')} · ${r}`})
                      </option>
                    ))}
                  </select>
                  {cfg.preset === 'custom' && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <input
                        type="number"
                        min={200}
                        max={6000}
                        value={cfg.w}
                        onChange={(e) => set({ w: Math.max(200, Math.min(6000, +e.target.value || 1080)) })}
                      />
                      <input
                        type="number"
                        min={200}
                        max={6000}
                        value={cfg.h}
                        onChange={(e) => set({ h: Math.max(200, Math.min(6000, +e.target.value || 1080)) })}
                      />
                    </div>
                  )}
                </div>

                <div className="ctl">
                  <label>Circle size</label>
                  <Seg
                    v={cfg.size}
                    opts={[
                      [0.7, 'S'],
                      [0.85, 'M'],
                      [1, 'L'],
                    ]}
                    on={(size) => set({ size })}
                  />
                </div>

                <div className="ctl">
                  <label>Column spacing ({cfg.gap})</label>
                  <Seg
                    v={cfg.gap}
                    opts={[
                      [1.2, 'Compact'],
                      [2.5, 'Normal'],
                      [5, 'Wide'],
                    ]}
                    on={(gap) => set({ gap })}
                  />
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.1}
                    value={cfg.gap}
                    onChange={(e) => set({ gap: +e.target.value })}
                  />
                </div>

                <div className="ctl">
                  <label>Row spacing ({cfg.rg})</label>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.1}
                    value={cfg.rg}
                    onChange={(e) => set({ rg: +e.target.value })}
                  />
                </div>

                <div className="ctl">
                  <label>Style</label>
                  <div className="seg">
                    <button
                      type="button"
                      className={cfg.bg === '#0b0e13' ? 'on' : ''}
                      onClick={() => set({ bg: '#0b0e13', bc: '#2a303b' })}
                    >
                      Dark ring
                    </button>
                    <button
                      type="button"
                      className={cfg.bg === '#ffffff' ? 'on' : ''}
                      onClick={() => set({ bg: '#ffffff', bc: '#e4e4e7' })}
                    >
                      Light
                    </button>
                  </div>
                </div>

                <div className="ctl">
                  <label>Background</label>
                  <div className="seg">
                    {[
                      ['#0b0e13', 'Dark'],
                      ['#000000', 'Black'],
                      ['#ffffff', 'White'],
                    ].map(([v, l]) => (
                      <button
                        key={v}
                        type="button"
                        className={cfg.bg === v ? 'on' : ''}
                        onClick={() => set({ bg: v })}
                      >
                        {l}
                      </button>
                    ))}
                    <input type="color" value={cfg.bg} onChange={(e) => set({ bg: e.target.value })} />
                  </div>
                </div>

                <div className="ctl">
                  <label>Border ring</label>
                  <div className="seg">
                    {(
                      [
                        [0, 'None'],
                        [1, 'Thin'],
                        [2, 'Medium'],
                      ] as [number, string][]
                    ).map(([v, l]) => (
                      <button
                        key={v}
                        type="button"
                        className={cfg.border === v ? 'on' : ''}
                        onClick={() => set({ border: v })}
                      >
                        {l}
                      </button>
                    ))}
                    <input type="color" value={cfg.bc} onChange={(e) => set({ bc: e.target.value })} />
                  </div>
                </div>

                <div className="ctl">
                  <label className="inline">
                    <input
                      type="checkbox"
                      checked={cfg.labels}
                      onChange={(e) => set({ labels: e.target.checked })}
                    />
                    Show highlight names
                  </label>
                  <label className="inline">
                    <input type="checkbox" checked={cfg.top} onChange={(e) => set({ top: e.target.checked })} />
                    Align to top
                  </label>
                  <label className="inline">
                    <input
                      type="checkbox"
                      checked={cfg.center}
                      onChange={(e) => set({ center: e.target.checked })}
                    />
                    Centre incomplete last row
                  </label>
                </div>

                <div className="ctl">
                  <label>Format</label>
                  <select value={cfg.fmt} onChange={(e) => set({ fmt: e.target.value })}>
                    <option value="image/png">PNG</option>
                    <option value="image/jpeg">JPG</option>
                    <option value="image/webp">WebP</option>
                  </select>
                  {cfg.fmt !== 'image/png' && (
                    <>
                      <label style={{ marginTop: 8 }}>Quality {cfg.q}%</label>
                      <input
                        type="range"
                        min={50}
                        max={100}
                        value={cfg.q}
                        onChange={(e) => set({ q: +e.target.value })}
                      />
                    </>
                  )}
                </div>

                <div style={{ display: 'grid', gap: 8 }}>
                  <button type="button" className="btn" style={{ width: '100%' }} onClick={quickDownload}>
                    Download Final Image
                  </button>
                  <button type="button" className="gh" style={{ width: '100%' }} onClick={() => setExp(true)}>
                    Preview Full Resolution
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {exp && <ExportModal c={cfg} L={L} user={profile?.username ?? 'user'} close={() => setExp(false)} />}
      {showAuthModal && (
        <SessionModal
          sessionId={sessionId}
          extReady={extReady}
          onSave={saveSession}
          close={() => setShowAuthModal(false)}
        />
      )}
    </>
  )
}
