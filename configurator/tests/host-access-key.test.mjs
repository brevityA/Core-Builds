// Config access key for protected AIOStreams hosts (v3.55): src/core/host-access-key.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withHostAccessKey, hostRequiresAccessKey, sameHostOrigin, hostOrigin } from '../src/core/host-access-key.js';

const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const own = { key: 'operator-key', keyHost: 'https://aio.example.org' };
const bodyOf = o => JSON.parse(o.body);

test('the key rides on config writes to the host it was entered for', () => {
  const out = withHostAccessKey('https://aio.example.org', '/api/v1/user', post({ config: { services: [] }, password: 'pw' }), own);
  assert.deepEqual(bodyOf(out), { config: { services: [], accessKey: 'operator-key' }, password: 'pw' });
  const put = withHostAccessKey('https://aio.example.org/', '/api/v1/user', { ...post({ config: {} }), method: 'PUT' }, own);
  assert.equal(bodyOf(put).config.accessKey, 'operator-key');
});

test('the key never goes to another host, another path or a read', () => {
  const opts = post({ config: {}, password: 'pw' });
  for (const host of ['https://aiostreams.elfhosted.com', 'http://aio.example.org', 'https://aio.example.org:8443', 'https://evil.example.org']) {
    assert.equal(withHostAccessKey(host, '/api/v1/user', opts, own), opts, host);
  }
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/status', opts, own), opts);
  const get = { method: 'GET' };
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', get, own), get);
});

test('no key, no host or a body without a config leaves the request alone', () => {
  const opts = post({ config: {} });
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', opts, { key: '', keyHost: own.keyHost }), opts);
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', opts, { key: '  ', keyHost: own.keyHost }), opts);
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', opts, { key: 'k', keyHost: '' }), opts);
  const noConfig = post({ password: 'pw' });
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', noConfig, own), noConfig);
  const notJson = { method: 'POST', body: 'x' };
  assert.equal(withHostAccessKey('https://aio.example.org', '/api/v1/user', notJson, own), notJson);
});

test('the protected flag is read where AIOStreams /api/v1/status puts it', () => {
  assert.equal(hostRequiresAccessKey({ success: true, data: { version: '2.38.1', settings: { protected: true } } }), true);
  assert.equal(hostRequiresAccessKey({ data: { settings: { protected: false } } }), false);
  assert.equal(hostRequiresAccessKey({ data: { settings: {} } }), false);
  assert.equal(hostRequiresAccessKey(null), false);
});

test('origins compare scheme, host and port', () => {
  assert.equal(sameHostOrigin('https://a.example/x', 'https://a.example/'), true);
  assert.equal(sameHostOrigin('https://a.example', 'http://a.example'), false);
  assert.equal(sameHostOrigin('', ''), false);
  assert.equal(sameHostOrigin('not a url', 'not a url'), false);
});

test('the key is a credential: kept out of share links and backups', () => {
  const app = readFileSync(new URL('../src/js/app.js', import.meta.url), 'utf8');
  const share = app.match(/const SHARE_KEYS = \[([^\]]*)\]/)[1];
  assert.doesNotMatch(share, /instanceAccessKey/);
  assert.match(app, /SENSITIVE_TOP_LEVEL_KEYS = new Set\(\[[^\]]*'instanceAccessKey'/);
  assert.match(app, /withHostAccessKey\(host, path, options/);
});

test('hostOrigin keeps scheme, host and port and rejects non-URLs', () => {
  assert.equal(hostOrigin('https://aio.example.org/stremio/x/manifest.json'), 'https://aio.example.org');
  assert.equal(hostOrigin('https://aio.example.org:8443/'), 'https://aio.example.org:8443');
  assert.equal(hostOrigin(''), '');
  assert.equal(hostOrigin('not a url'), '');
});

test('a write carrying the key refuses redirects; one without it is untouched', () => {
  const out = withHostAccessKey('https://aio.example.org', '/api/v1/user', post({ config: {} }), own);
  assert.equal(out.redirect, 'error');
  const other = post({ config: {} });
  assert.equal(withHostAccessKey('https://elsewhere.example.org', '/api/v1/user', other, own).redirect, undefined);
});
