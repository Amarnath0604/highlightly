import { fetchHighlightStories } from './_lib/instagram'

declare const process: { env: Record<string, string | undefined> }

interface Req {
  query?: { id?: string }
  headers?: Record<string, string | string[] | undefined>
}

interface Res {
  status(code: number): { json(body: unknown): void }
}

export default async function handler(req: Req, res: Res) {
  const id = typeof req.query?.id === 'string' ? req.query.id : ''
  if (!id) return res.status(400).json({ error: 'MISSING_ID', stories: [] })
  const headerSession = req.headers?.['x-ig-session-id']
  const sessionId =
    (typeof headerSession === 'string' ? headerSession.trim() : '') || process.env.INSTAGRAM_SESSION_ID?.trim()

  try {
    const stories = await fetchHighlightStories(id, { sessionId })
    return res.status(200).json({ stories })
  } catch {
    return res.status(200).json({ stories: [] })
  }
}
