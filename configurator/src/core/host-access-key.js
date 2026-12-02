// Config access key for protected AIOStreams hosts (v3.55).
//
// An operator can gate config writes (AIOSTREAMS_AUTH_REQUIRED / CONFIG_ACCESS_KEY,
// or the legacy ADDON_PASSWORD). AIOStreams then refuses every create and update
// whose config lacks the key: `assertConfigAccessKey` in packages/core/src/utils/auth.ts
// throws ADDON_PASSWORD_INVALID, "Invalid addon password" (401). The host says so up
// front: /api/v1/status reports `settings.protected` (= appConfig.api.authRequired).
//
// The key is the operator's, so it is sent only to the origin it was entered for (a new
// server URL clears it), only on config writes (POST/PUT /api/v1/user), and never stored
// in a template or share link. Like service keys, it reaches a custom server through the
// Core Builds relay, which forwards the request and logs no bodies.

const WRITE_PATH = '/api/v1/user';
const WRITE_METHODS = new Set(['POST', 'PUT']);

function originOf(url) {
  try { return new URL(String(url || '').trim()).origin; } catch { return ''; }
}

/** The origin (scheme, host and port) of a host URL, or '' when it is not one. */
export function hostOrigin(url) { return originOf(url); }

/** True when two host URLs are the same origin (scheme, host and port). */
export function sameHostOrigin(a, b) {
  const oa = originOf(a);
  return Boolean(oa) && oa === originOf(b);
}

/**
 * Returns fetch options with `config.accessKey` set when `key` was entered for this
 * host and the request is a config write; otherwise the options unchanged.
 */
export function withHostAccessKey(host, path, options, { key, keyHost } = {}) {
  const k = typeof key === 'string' ? key.trim() : '';
  if (!k || !keyHost || !sameHostOrigin(host, keyHost)) return options;
  if (path !== WRITE_PATH || !WRITE_METHODS.has(String(options?.method || 'GET').toUpperCase())) return options;
  let body;
  try { body = JSON.parse(options.body); } catch { return options; }
  if (!body || typeof body !== 'object' || !body.config || typeof body.config !== 'object') return options;
  // redirect:'error': a redirect must never carry the key to another origin (the relay
  // already refuses redirects; this covers the direct fallback too).
  return { ...options, redirect: 'error', body: JSON.stringify({ ...body, config: { ...body.config, accessKey: k } }) };
}

/** True when a /api/v1/status payload says config writes need the host's access key. */
export function hostRequiresAccessKey(statusPayload) {
  const data = statusPayload?.data || statusPayload;
  return data?.settings?.protected === true;
}
