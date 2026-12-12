import { isAllowedImageHost } from '../../api/_lib/instagram'

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url)
  const target = url.searchParams.get('url') || ''
  if (!target || !isAllowedImageHost(target)) {
    return new Response(JSON.stringify({ error: 'INVALID_IMAGE_URL' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const upstream = await fetch(target, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        referer: 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(15000),
    })

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: 'UPSTREAM_ERROR' }), {
        status: upstream.status,
        headers: { 'content-type': 'application/json' },
      })
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg'
    const buf = await upstream.arrayBuffer()
    return new Response(buf, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=86400',
        'access-control-allow-origin': '*',
      },
    })
  } catch {
    return new Response(JSON.stringify({ error: 'IMAGE_PROXY_FAILED' }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    })
  }
}
