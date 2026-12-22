import { describe, expect, it } from 'vitest';
import { requestHeaders, responseHeaders, upstreamUrl } from '@/lib/forwarding';

describe('proxy forwarding', () => {
  it('forwards session, origin and client address, and drops hop-by-hop headers', () => {
    const out = requestHeaders(
      new Headers({
        cookie: 'sid=1',
        origin: 'http://app.test',
        'x-forwarded-for': '203.0.113.9',
        'content-type': 'multipart/form-data; boundary=x',
        host: 'app.test',
        connection: 'keep-alive, x-secret-hop',
        'x-secret-hop': '1',
        'keep-alive': 'timeout=5',
        'transfer-encoding': 'chunked',
        upgrade: 'h2c',
      }),
    );
    expect(Object.fromEntries(out)).toEqual({
      cookie: 'sid=1',
      origin: 'http://app.test',
      'x-forwarded-for': '203.0.113.9',
      'content-type': 'multipart/form-data; boundary=x',
      'accept-encoding': 'identity',
    });
  });

  it('keeps every Set-Cookie separate and removes framing headers', () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      'content-length': '10',
      'content-encoding': 'gzip',
      connection: 'close',
    });
    upstream.append('set-cookie', 'a=1; Path=/; HttpOnly');
    upstream.append('set-cookie', 'b=2; Expires=Wed, 21 Oct 2026 07:28:00 GMT');
    const out = responseHeaders(upstream);
    expect(out.getSetCookie()).toHaveLength(2);
    expect(out.get('content-type')).toBe('application/json');
    expect(out.has('content-length')).toBe(false);
    expect(out.has('content-encoding')).toBe(false);
    expect(out.has('connection')).toBe(false);
    expect(out.get('cache-control')).toBe('no-store');
  });

  it('keeps path and query on the configured API, whatever the path says', () => {
    expect(upstreamUrl('http://api:4000', '/api/documents', '?a=1').href).toBe(
      'http://api:4000/api/documents?a=1',
    );
    expect(upstreamUrl('http://api:4000/', '//evil.example/x', '').host).toBe('api:4000');
  });
});
