import type { NextRequest } from 'next/server';
import { requestHeaders, responseHeaders, upstreamUrl } from '@/lib/forwarding';

// A streaming handler instead of a rewrite: API_URL is read on each request (not baked in at build
// time), and a 50 MB upload is never held in memory here.
export const dynamic = 'force-dynamic';

async function forward(request: NextRequest): Promise<Response> {
  const url = upstreamUrl(
    process.env.API_URL || 'http://localhost:4000',
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const init: RequestInit & { duplex: 'half' } = {
    method: request.method,
    headers: requestHeaders(request.headers),
    body: hasBody ? request.body : null,
    duplex: 'half',
    redirect: 'manual',
    signal: request.signal,
  };
  try {
    const upstream = await fetch(url, init);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders(upstream.headers),
    });
  } catch (error) {
    // Only the kind of failure: URLs and bodies can carry user content.
    console.error('api proxy failed:', error instanceof Error ? error.name : 'unknown');
    return Response.json(
      { error: { code: 'internal', message: 'The server is not reachable. Try again shortly.' } },
      { status: 502 },
    );
  }
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT };
