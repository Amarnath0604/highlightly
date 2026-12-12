import { ApiError, fetchInstagramHighlights } from '../../api/_lib/instagram'

declare const process: { env: Record<string, string | undefined> }

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url)
  const username = url.searchParams.get('username') || ''
  const sessionId = req.headers.get('x-ig-session-id')?.trim() || process.env.INSTAGRAM_SESSION_ID?.trim()

  try {
    const data = await fetchInstagramHighlights(username, {
      providerKey: process.env.INSTAGRAM_PROVIDER_KEY?.trim(),
      providerUrl: process.env.INSTAGRAM_PROVIDER_URL?.trim(),
      sessionId,
    })
    return json(200, data)
  } catch (err) {
    if (err instanceof ApiError) {
      return json(err.status, { error: err.code, message: err.message })
    }
    return json(502, {
      error: 'FETCH_FAILED',
      message: err instanceof Error ? err.message : 'Unable to reach Instagram right now.',
    })
  }
}
