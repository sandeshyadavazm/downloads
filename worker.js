/**
 * Cloudflare Worker: verifies the Google sign-in (and optionally the YouTube
 * subscription), then serves private files through short-lived signed links.
 *
 * Variables: ALLOWED_ORIGIN, GOOGLE_CLIENT_ID, CHANNEL_ID, REQUIRE_SUBSCRIPTION
 * Secrets:   SIGNING_SECRET, ADMIN_KEY   (long random strings)
 * Binding:   FILES (KV namespace)
 */
const LINK_SECONDS = 300;
const MAX_BYTES = 25 * 1024 * 1024;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const enc = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      Vary: 'Origin'
    };
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const gated = env.REQUIRE_SUBSCRIPTION === 'true';

    try {
      if (!env.SIGNING_SECRET || !env.GOOGLE_CLIENT_ID || !env.FILES) {
        return json({ message: 'The server is not fully configured.' }, 500);
      }
      if (url.pathname === '/config' && request.method === 'GET') return json({ requireSubscription: gated });
      if (url.pathname === '/authorize' && request.method === 'POST') return await authorize(request, env, url, json, gated);
      if (url.pathname === '/download' && request.method === 'GET') return await download(env, url, json);
      if (url.pathname === '/admin/file') return await admin(request, env, url, json);
      return json({ message: 'Not found.' }, 404);
    } catch (err) {
      console.error(err && err.message);
      return json({ message: 'Server error. Please try again.' }, 500);
    }
  }
};

async function authorize(request, env, url, json, gated) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!token) return json({ message: 'Please sign in first.' }, 401);

  const body = await request.json().catch(() => null);
  const key = body && body.key;
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return json({ message: 'Invalid file.' }, 400);

  // The token must be valid AND issued to this website's client ID.
  const infoRes = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token));
  const info = infoRes.ok ? await infoRes.json() : null;
  if (!info || info.aud !== env.GOOGLE_CLIENT_ID || !(Number(info.expires_in) > 0)) {
    return json({ message: 'Your sign-in expired or is invalid. Please sign in again.' }, 401);
  }

  if (gated) {
    if (!String(info.scope).split(' ').includes('https://www.googleapis.com/auth/youtube.readonly')) {
      return json({ message: 'YouTube permission is missing. Retry and allow it.' }, 403);
    }
    // mine=true checks the signed-in user's own list, so a private list is still readable by them.
    const api = new URL('https://www.googleapis.com/youtube/v3/subscriptions');
    api.search = new URLSearchParams({ part: 'id', mine: 'true', forChannelId: env.CHANNEL_ID });
    const res = await fetch(api, { headers: { Authorization: 'Bearer ' + token } });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = result.error?.errors?.[0]?.reason;
      if (reason === 'quotaExceeded') return json({ message: 'The daily checking limit is used up. Please try again tomorrow.' }, 503);
      return json({ message: 'YouTube could not verify this account. It may have no YouTube channel, or be restricted by a school or work administrator. Try another account.' }, 403);
    }
    if (!result.items?.length) {
      return json({ message: 'No subscription found for this account. Check you chose the right Google or Brand account. If you just subscribed, wait a minute and retry.' }, 403);
    }
  }

  const exists = await env.FILES.get(key, { type: 'stream' });
  if (!exists) return json({ message: 'This file is not on the server yet.' }, 404);
  await exists.cancel();

  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const link = new URL('/download', url.origin);
  link.search = new URLSearchParams({ key, expires, sig: await sign(env.SIGNING_SECRET, key, expires) });
  return json({ downloadUrl: link.href });
}

async function download(env, url, json) {
  const key = url.searchParams.get('key') || '';
  const expires = Number(url.searchParams.get('expires'));
  const sig = url.searchParams.get('sig') || '';
  const valid = KEY_PATTERN.test(key) && expires > Date.now() / 1000 &&
    safeEqual(sig, await sign(env.SIGNING_SECRET, key, expires));
  if (!valid) return json({ message: 'This link is invalid or has expired. Go back and request a new one.' }, 403);

  const stream = await env.FILES.get(key, { type: 'stream' });
  if (!stream) return json({ message: 'File not found.' }, 404);
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${key}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

async function admin(request, env, url, json) {
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 24 || !safeEqual(given, env.ADMIN_KEY)) {
    return json({ message: 'Wrong admin key (the ADMIN_KEY secret needs 24+ characters).' }, 401);
  }
  const key = url.searchParams.get('key') || '';
  if (!KEY_PATTERN.test(key)) return json({ message: 'Use letters, numbers, dot, dash or underscore.' }, 400);

  if (request.method === 'PUT') {
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return json({ message: 'File must be 1 byte to 25 MB.' }, 413);
    await env.FILES.put(key, bytes);
    return json({ message: 'Uploaded ' + key });
  }
  if (request.method === 'DELETE') {
    await env.FILES.delete(key);
    return json({ message: 'Deleted ' + key });
  }
  return json({ message: 'Method not allowed.' }, 405);
}

async function sign(secret, key, expires) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, enc.encode(`${key}\n${expires}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
