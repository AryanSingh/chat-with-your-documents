// Header and URL rules for the /api proxy. Pure, so they can be tested without a server.

const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function stripHopByHop(source: Headers): Headers {
  const headers = new Headers(source);
  const named = (source.get('connection') ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  for (const name of [...HOP_BY_HOP, ...named]) {
    if (/^[\w-]+$/.test(name)) headers.delete(name);
  }
  return headers;
}

export function requestHeaders(incoming: Headers): Headers {
  const headers = stripHopByHop(incoming);
  headers.delete('host');
  headers.delete('content-length');
  headers.delete('expect');
  // fetch would decompress the reply but keep the header; asking for plain bytes avoids the mismatch.
  headers.set('accept-encoding', 'identity');
  return headers;
}

export function responseHeaders(upstream: Headers): Headers {
  const headers = stripHopByHop(upstream);
  headers.delete('content-length');
  headers.delete('content-encoding');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return headers;
}

/** Sets only path and query, so a request like //other.host cannot change where we connect. */
export function upstreamUrl(base: string, pathname: string, search: string): URL {
  const url = new URL(base);
  url.pathname = pathname;
  url.search = search;
  return url;
}
