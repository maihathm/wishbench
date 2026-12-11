// Isolated browser contexts keep injected failures out of other e2e journeys.
import assert from 'node:assert/strict';

export async function checkShell(browser, hub) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en', reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  try {
    let releasePlugins;
    const pendingPlugins = new Promise((resolve) => { releasePlugins = resolve; });
    await p.route('**/api/plugins', async (r) => { await pendingPlugins; if (!p.isClosed()) await r.continue().catch(() => {}); }, { times: 1 });
    await p.route('**/api/attention', (r) => r.fulfill({ status: 503, json: { error: 'offline' } }), { times: 1 });
    await p.goto(hub);
    try {
      await p.locator('[data-att-retry]').waitFor();
      assert.equal(await p.locator('#ovAttention').getByText('Nothing is waiting for you.', { exact: true }).count(), 0);
    } finally { releasePlugins(); }
    await p.locator('[data-att-retry]').click();
    await p.locator('#attn:not(.shell-loading)').waitFor();
    assert.deepEqual(await p.locator('#view > *').evaluateAll((els) => els.map((el) => el.id || el.className)), ['hero', 'ovAsk', 'ovAttention', 'ovMetrics']);
    assert.equal(await p.locator('#askModel').isVisible(), false);
    await p.locator('#askText').fill('g s ?');
    await p.keyboard.press('?');
    assert.equal(await p.locator('dialog[open]').count(), 0);
    await p.locator('#askOptions').click();
    assert.equal(await p.locator('#askModel').isVisible(), true);
    await p.clock.install();
    await p.reload();
    await p.locator('#askText').focus();
    await p.evaluate(() => { window.auditAsk = document.activeElement; });
    const polled = p.waitForResponse('**/api/overview');
    await p.clock.fastForward(30001);
    await polled;
    assert(await p.evaluate(() => window.auditAsk === document.activeElement));
    await p.locator('#palBtn').click();
    await p.locator('#palq').press('ArrowDown');
    assert.equal(await p.locator('#palq').getAttribute('aria-activedescendant'), await p.getByRole('option', { selected: true }).getAttribute('id'));
    await p.keyboard.press('Tab');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => document.activeElement.id === 'palBtn');
    await p.keyboard.press('?');
    await p.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
    await p.keyboard.press('Escape');
    await p.keyboard.press('g');
    await p.keyboard.press('l');
    await p.locator('.ptitle[href]').first().waitFor();
    assert(await p.locator('#sort').getAttribute('aria-label'));
    assert(await p.locator('.star').first().getAttribute('aria-pressed'));
    await p.locator('.ptitle').first().focus();
    await p.keyboard.press('Enter');
    await p.waitForURL('**/#/p/**');

    await p.route('**/api/overview', async (r) => {
      const response = await r.fetch();
      await r.fulfill({ json: { ...await response.json(), agents: [] } });
    });
    await p.goto(hub + '/#/');
    await p.locator('#ovAsk a[href="#/connections"]').click();
    await p.locator('#jumpProvider').click();
    assert(await p.locator('#pfKind').evaluate((el) => el === document.activeElement));
    await p.locator('#navToggle').click();
    await p.locator('[data-nav=settings]').click();
    await p.locator('#appear').waitFor();
    assert.equal(await p.locator('#navToggle').innerText(), 'Settings');
    assert.equal(await p.locator('#navToggle').getAttribute('aria-expanded'), 'false');
    const before = await p.locator('[data-theme-opt][aria-pressed=true]').getAttribute('data-theme-opt');
    await p.route('**/api/prefs', (r) => r.fulfill({ status: 503, json: { error: 'offline' } }), { times: 1 });
    await p.locator(`[data-theme-opt=${before === 'dark' ? 'light' : 'dark'}]`).click();
    await p.locator('#apState', { hasText: 'offline' }).waitFor();
    assert.equal(await p.locator('[data-theme-opt][aria-pressed=true]').getAttribute('data-theme-opt'), before);
    const chooser = p.waitForEvent('filechooser');
    await p.locator('#apUpload').focus();
    await p.keyboard.press('Enter');
    await chooser;
    let fail;
    const delayed = new Promise((resolve) => { fail = resolve; });
    await p.route('**/api/connections', async (r) => { await delayed; await r.fulfill({ status: 503, json: { error: 'old request' } }); }, { times: 1 });
    const req = p.waitForRequest('**/api/connections');
    await p.goto(hub + '/#/connections');
    await req;
    await p.goto(hub + '/#/settings');
    await p.locator('#appear').waitFor();
    const response = p.waitForResponse('**/api/connections');
    fail(); await (await response).finished();
    assert(await p.locator('#appear').isVisible());
  } finally { await ctx.close(); }
}
