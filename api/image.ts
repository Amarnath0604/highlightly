import { isAllowedImageHost } from './_lib/instagram'

declare const Buffer: { from(ab: ArrayBuffer): unknown } | undefined

interface Req {
  query?: { url?: string }
}

interface Res {
  status(code: number): { json(body: unknown): void; send(body: unknown): void }
  setHeader(name: string, value: string): void
}

export default async function handler(req: Req, res: Res) {
  const rawUrl = typeof req.query?.url === 'string' ? req.query.url : ''
  if (!rawUrl || !isAllowedImageHost(rawUrl)) {
    return res.status(400).json({ error: 'INVALID_IMAGE_URL' })
  }

  try {
    const upstream = await fetch(rawUrl, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        referer: 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(15000),
    })

    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: 'UPSTREAM_ERROR' })
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg'
    const arrayBuffer = await upstream.arrayBuffer()
    res.setHeader('Content-Type', contentType)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.setHeader('Access-Control-Allow-Origin', '*')
    const body = typeof Buffer !== 'undefined' ? Buffer.from(arrayBuffer) : new Uint8Array(arrayBuffer)
    return res.status(200).send(body)
  } catch {
    return res.status(502).json({ error: 'IMAGE_PROXY_FAILED' })
  }
}
