import { test, expect } from '@playwright/test';
import { mockSplashRequests } from './lib/mock-splash-requests.mjs';

// Protected AIOStreams hosts (v3.55). With config protection on (CONFIG_ACCESS_KEY),
// AIOStreams 2.38.1 refuses every save whose config lacks the key with
// ADDON_PASSWORD_INVALID "Invalid addon password" (checked against the real image),
// and /api/v1/status reports settings.protected. The mock below behaves the same way.
test.describe.configure({ retries: 2 });

const UUID = '11111111-2222-4333-8444-555555555555';
const OWN = 'https://aio.example.test';
const KEY = 'operator-key';

async function mockHosts(page, posted) {
  await page.route('**/*', async route => {
    const request = route.request();
    const url = decodeURIComponent(request.url());
    const own = url.includes('aio.example.test');
    if (url.includes('/api/v1/status')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { version: '2.38.1', settings: { protected: own } } }) });
    }
    if (url.includes('/api/v1/user') && request.method() === 'POST') {
      const body = JSON.parse(request.postData() || '{}');
      posted.push({ own, body });
      if (own && body.config?.accessKey !== KEY) {
        return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, error: { code: 'ADDON_PASSWORD_INVALID', message: 'Invalid addon password' } }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { uuid: UUID, encryptedPassword: 'encrypted-password' } }) });
    }
    if (url.includes('core-builds-cors-proxy') && /\/api\/(visit|generate|stats)/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const host = new URL(request.url()).hostname;
    return ['127.0.0.1', 'localhost'].includes(host) ? route.continue() : route.fulfill({ status: 503, body: '' });
  });
}

async function openLane(page, state) {
  await mockSplashRequests(page);
  await page.goto('/?cb-e2e=1');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('cb_tut_seen', '1'); });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__coreBuilds));
  await page.evaluate(s => window.__coreBuilds.setState(s), state);
  page.on('dialog', d => d.accept());
  await page.locator('[data-action="open-express-lane"]').click();
  await page.locator('[data-express-cred="torbox"]').fill('test-torbox-key');
  await page.locator('[data-express-target="wuplay"]').click();
}

test('a protected self-hosted server without its key: warned before Deploy, explained after the refusal', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await openLane(page, { instanceHost: 'custom', instanceUrl: OWN, instanceAccessKey: '' });
  await expect(page.locator('#expressHost')).toHaveValue('custom');
  await expect(page.locator('#expressHostChip')).toContainText('needs its access key');
  await page.locator('#expressGo').click();
  await page.locator('#pwdPrompt .pwd-go').click();
  await expect(page.getByText('This host only accepts setups with its access key')).toBeVisible({ timeout: 45000 });
  await expect(page.getByText('Invalid addon password').first()).toBeVisible();
  expect(posted.filter(p => p.own)).toHaveLength(1);
  expect(posted[0].body.config.accessKey).toBeUndefined();
});

test('with the key entered, the save to that server carries it and succeeds', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await openLane(page, { instanceHost: 'custom', instanceUrl: OWN, instanceAccessKey: KEY, instanceAccessKeyOrigin: OWN });
  await expect(page.locator('#expressHostChip')).not.toContainText('access key');
  await page.locator('#expressGo').click();
  await page.locator('#pwdPrompt .pwd-go').click();
  await expect(page.locator('#manifestModal')).toBeVisible({ timeout: 45000 });
  expect(posted).toHaveLength(1);
  expect(posted[0].own).toBe(true);
  expect(posted[0].body.config.accessKey).toBe(KEY);
});

test('the key never goes to a different host', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await openLane(page, { instanceHost: 'midnight', instanceUrl: OWN, instanceAccessKey: KEY, instanceAccessKeyOrigin: OWN });
  await page.locator('#expressHost').selectOption('midnight');
  await page.locator('#expressGo').click();
  await page.locator('#pwdPrompt .pwd-go').click();
  await expect(page.locator('#manifestModal')).toBeVisible({ timeout: 45000 });
  expect(posted).toHaveLength(1);
  expect(posted[0].own).toBe(false);
  expect(posted[0].body.config.accessKey).toBeUndefined();
  expect(JSON.stringify(posted[0].body)).not.toContain(KEY);
});

test('the access key survives a reload', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await mockSplashRequests(page);
  await page.goto('/?cb-e2e=1');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('cb_tut_seen', '1'); });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__coreBuilds));
  // What the field's input handler stores, as the app saves it.
  await page.evaluate(([own, key]) => {
    localStorage.setItem('coreBuild', JSON.stringify({ _schema: 7, instanceHost: 'custom', instanceUrl: own, instanceAccessKey: key, instanceAccessKeyOrigin: own }));
  }, [OWN, KEY]);
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__coreBuilds));
  page.on('dialog', d => d.accept());
  await page.locator('[data-action="open-express-lane"]').click();
  await page.locator('[data-express-cred="torbox"]').fill('test-torbox-key');
  await page.locator('[data-express-target="wuplay"]').click();
  await expect(page.locator('#expressHost')).toHaveValue('custom');
  await page.locator('#expressGo').click();
  await page.locator('#pwdPrompt .pwd-go').click();
  await expect(page.locator('#manifestModal')).toBeVisible({ timeout: 45000 });
  expect(posted.at(-1).body.config.accessKey).toBe(KEY);
});

// The deploy button under Host and config (explicit host + password), not Quick install.
async function openDirect(page, state) {
  await mockSplashRequests(page);
  await page.goto('/?cb-e2e=1');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('cb_tut_seen', '1'); });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__coreBuilds));
  await page.evaluate(s => {
    window.__coreBuilds.setState({ service: 'torbox-pro', multiServices: ['torbox-pro'], device: 'generic', resolution: '1080p', content: 'all', creds: { torbox: 'test-torbox-key' }, instanceUuid: '', instancePassword: 'password123', ...s });
    const out = document.createElement('div'); out.id = 'manualAioResult'; document.body.appendChild(out);
    const btn = document.createElement('button'); btn.id = 'btnAio'; btn.dataset.action = 'install-stremio'; btn.textContent = 'Deploy';
    document.body.appendChild(btn);
  }, state);
}

test('the custom-host deploy shows the server\'s refusal and what it means, not a connection error', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await openDirect(page, { instanceHost: 'custom', instanceUrl: OWN, instanceAccessKey: '', instanceAccessKeyOrigin: '' });
  await page.locator('#btnAio').click();
  const out = page.locator('#manualAioResult [data-host-refusal]');
  await expect(out).toBeVisible({ timeout: 45000 });
  await expect(out).toContainText('This host only accepts setups with its access key');
  await expect(out).toContainText('Invalid addon password');
  await expect(page.locator('#manualAioResult')).not.toContainText('Connection Failed');
});

test('a key entered for another server is not sent, and changing the server address clears it', async ({ page }) => {
  const posted = [];
  await mockHosts(page, posted);
  await openDirect(page, { instanceHost: 'custom', instanceUrl: OWN, instanceAccessKey: KEY, instanceAccessKeyOrigin: 'https://old.example.test' });
  await page.locator('#btnAio').click();
  await expect(page.locator('#manualAioResult [data-host-refusal]')).toBeVisible({ timeout: 45000 });
  expect(posted).toHaveLength(1);
  expect(JSON.stringify(posted[0].body)).not.toContain(KEY);

  // Entering a key binds it to the current server; a new address clears it.
  await page.evaluate(() => {
    const mk = (id, action) => { const i = document.createElement('input'); i.id = id; i.dataset.action = action; document.body.appendChild(i); return i; };
    const key = mk('aioAccessKey', 'update-access-key'); key.value = 'operator-key'; key.dispatchEvent(new Event('input', { bubbles: true }));
  });
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('coreBuild')));
  expect(saved.instanceAccessKey).toBe(KEY);
  expect(saved.instanceAccessKeyOrigin).toBe(OWN);
  await page.evaluate(() => {
    const url = document.createElement('input'); url.dataset.action = 'update-url'; document.body.appendChild(url);
    url.value = 'https://other.example.test'; url.dispatchEvent(new Event('input', { bubbles: true }));
  });
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('coreBuild')));
  expect(saved.instanceAccessKey).toBe('');
  expect(saved.instanceAccessKeyOrigin).toBe('');
  await expect(page.locator('#aioAccessKey')).toHaveValue('');
});
