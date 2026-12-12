import { fetchHighlightStories } from '../../api/_lib/instagram'

declare const process: { env: Record<string, string | undefined> }

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url)
  const id = url.searchParams.get('id') || ''
  if (!id) return json(400, { error: 'MISSING_ID', stories: [] })

  const sessionId = req.headers.get('x-ig-session-id')?.trim() || process.env.INSTAGRAM_SESSION_ID?.trim()

  try {
    const stories = await fetchHighlightStories(id, { sessionId })
    return json(200, { stories })
  } catch {
    return json(200, { stories: [] })
  }
}
