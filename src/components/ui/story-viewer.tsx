/**
 * STAND-IN for the 21st.dev "story-viewer" (osiris-balonga). It exposes the same props as the published demo
 * (stories, username, avatar, timestamp, onStoryView, onAllStoriesViewed) so the app compiles and runs.
 * The original source needs a 21st API key; install it over this file with:
 *   npx shadcn@latest add "https://21st.dev/r/osiris-balonga/story-viewer?api_key=$API_KEY_21ST"
 */
import * as React from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { X, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface Story {
  id: string
  type: 'image' | 'video'
  src: string
}

export interface StoryViewerProps {
  stories: Story[]
  username: string
  avatar?: string
  timestamp?: string
  onStoryView?: (s: Story) => void
  onAllStoriesViewed?: () => void
  onOpen?: () => Promise<Story[]>
  className?: string
}

export function StoryViewer({
  stories,
  username,
  avatar,
  timestamp,
  onStoryView,
  onAllStoriesViewed,
  onOpen,
  className,
}: StoryViewerProps) {
  const [open, setOpen] = React.useState(false)
  const [i, setI] = React.useState(0)
  const [loaded, setLoaded] = React.useState<Story[] | null>(null)
  const [loading, setLoading] = React.useState(false)

  const activeStories: Story[] = React.useMemo(() => {
    const base = loaded ?? stories
    if (base.length) return base
    return avatar ? [{ id: 'cover', type: 'image', src: avatar }] : []
  }, [loaded, stories, avatar])

  const s = activeStories[i]
  const close = () => {
    setOpen(false)
    setI(0)
  }
  const next = () => {
    if (i < activeStories.length - 1) setI(i + 1)
    else {
      close()
      onAllStoriesViewed?.()
    }
  }

  const handleOpen = async () => {
    setOpen(true)
    if (!stories.length && onOpen && !loaded) {
      setLoading(true)
      try {
        const fetched = await onOpen()
        if (fetched.length) setLoaded(fetched)
      } finally {
        setLoading(false)
      }
    }
  }

  React.useEffect(() => {
    if (!open || !s) return
    onStoryView?.(s)
    if (s.type === 'video') return
    const t = setTimeout(next, 4000)
    return () => clearTimeout(t)
  }, [open, i, activeStories.length])

  React.useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight') next()
      if (e.key === 'ArrowLeft') setI(Math.max(0, i - 1))
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })

  return (
    <>
      <button
        type="button"
        aria-label={`View ${username} stories`}
        onClick={handleOpen}
        className={cn('flex flex-col items-center gap-2 cursor-pointer border-0 bg-transparent p-0', className)}
      >
        <span className="block w-[72px] h-[72px] rounded-full p-[3px] bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600">
          <img
            src={avatar}
            alt=""
            className="block w-full h-full rounded-full object-cover border-2 border-solid border-background"
          />
        </span>
        <span className="text-xs text-muted-foreground truncate max-w-[84px]">{username}</span>
      </button>
      {open &&
        s &&
        createPortal(
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80"
            onClick={(e) => e.target === e.currentTarget && close()}
          >
            <div className="relative w-[min(360px,90vw)] aspect-[9/16] overflow-hidden rounded-2xl bg-black">
              {loading ? (
                <div className="w-full h-full flex items-center justify-center text-white text-sm">
                  Loading stories…
                </div>
              ) : s.type === 'video' ? (
                <video
                  key={s.id}
                  src={s.src}
                  autoPlay
                  playsInline
                  controls
                  onEnded={next}
                  className="w-full h-full object-cover"
                />
              ) : (
                <img src={s.src} alt="" className="w-full h-full object-cover" />
              )}
              <div className="absolute top-2 left-2 right-2 flex gap-1">
                {activeStories.map((_, k) => (
                  <div key={k} className="flex-1 h-[3px] rounded bg-white/35 overflow-hidden">
                    {k < i && <div className="h-full w-full bg-white" />}
                    {k === i && (
                      <motion.div
                        key={`${i}-${s.id}`}
                        className="h-full bg-white"
                        initial={{ width: 0 }}
                        animate={{ width: '100%' }}
                        transition={{ duration: s.type === 'video' ? 0 : 4, ease: 'linear' }}
                      />
                    )}
                  </div>
                ))}
              </div>
              <div className="absolute top-5 left-3 right-3 flex items-center gap-2 text-white text-sm font-semibold">
                {avatar && <img src={avatar} alt="" className="w-7 h-7 rounded-full object-cover" />}
                <span>{username}</span>
                {timestamp && (
                  <span className="text-white/70 font-normal text-xs">
                    {new Date(timestamp).toLocaleDateString()}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Close"
                  onClick={close}
                  className="ml-auto border-0 bg-transparent text-white cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
              <button
                type="button"
                aria-label="Previous"
                onClick={() => setI(Math.max(0, i - 1))}
                className="absolute left-0 top-0 bottom-0 w-1/3 border-0 bg-transparent text-white/0 hover:text-white/80 cursor-pointer flex items-center pl-1"
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={next}
                className="absolute right-0 top-0 bottom-0 w-1/3 border-0 bg-transparent text-white/0 hover:text-white/80 cursor-pointer flex items-center justify-end pr-1"
              >
                <ChevronRight />
              </button>
            </div>
          </motion.div>,
          document.body,
        )}
    </>
  )
}
