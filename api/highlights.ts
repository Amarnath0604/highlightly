import { ApiError, fetchInstagramHighlights } from './_lib/instagram'

declare const process: { env: Record<string, string | undefined> }

interface Req {
  query?: { username?: string }
  headers?: Record<string, string | string[] | undefined>
}

interface Res {
  status(code: number): { json(body: unknown): void }
}

export default async function handler(req: Req, res: Res) {
  const username = typeof req.query?.username === 'string' ? req.query.username : ''
  const headerSession = req.headers?.['x-ig-session-id']
  const sessionId =
    (typeof headerSession === 'string' ? headerSession.trim() : '') || process.env.INSTAGRAM_SESSION_ID?.trim()

  try {
    const data = await fetchInstagramHighlights(username, {
      providerKey: process.env.INSTAGRAM_PROVIDER_KEY?.trim(),
      providerUrl: process.env.INSTAGRAM_PROVIDER_URL?.trim(),
      sessionId,
    })
    return res.status(200).json(data)
  } catch (err) {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: err.code, message: err.message })
    }
    return res.status(502).json({
      error: 'FETCH_FAILED',
      message: err instanceof Error ? err.message : 'Unable to reach Instagram right now.',
    })
  }
}
