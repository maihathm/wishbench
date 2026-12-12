import assert from 'node:assert/strict';

export async function checkAccessibility(browser, hub) {
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, locale: 'en', reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const focus = selector => page.waitForFunction(selector => document.activeElement === document.querySelector(selector), selector);
  try {
    await page.goto(hub + '/#/library');
    await page.locator('.prow').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.getByRole('heading', { level: 1, name: 'Library' }).waitFor({ state: 'attached' });
    await page.locator('#addBtn').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Add paper' });
    await dialog.waitFor();
    assert.equal(await page.locator('#addUrl').getAttribute('aria-label'), 'arXiv ID, DOI or URL');
    assert.equal(await page.locator('#addCitation').getAttribute('aria-label'), 'Or paste BibTeX (one or more entries)');
    await focus('#addUrl');
    await page.locator('#addManual').press('Enter');
    await dialog.getByRole('alert').getByText(/title/i).waitFor();
    const titleWidth = await page.locator('#addTitle').evaluate(el => el.clientWidth);
    assert(titleWidth > 180, 'manual title should have room to type at 320px');
    await page.keyboard.press('Escape');
    await focus('#addBtn');
    await page.locator('#q').fill('absent-query-x');
    await page.locator('#libResults[role=status]', { hasText: 'Results: 0' }).waitFor({ state: 'attached' });
    await page.locator('#q').fill('');
    await page.locator('[data-f=all]').press('Enter');
    await focus('[data-f=all]');
    await page.locator('#palBtn').press('Enter');
    await page.route('**/api/search?*', r => r.fulfill({ json: { hits: [] } }));
    await page.locator('#palq').fill('absent-query-x');
    await page.locator('#palResults[role=status]', { hasText: 'Results: 0' }).waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    await focus('#palBtn');
    await page.keyboard.press('?');
    const toggle = page.getByRole('checkbox', { name: 'Single-character shortcuts' });
    await toggle.uncheck();
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.keyboard.press('Control+k');
    await page.locator('#palq').waitFor();
    await page.keyboard.press('Escape');

    await page.locator('.ptitle').first().press('Enter');
    await page.getByRole('combobox', { name: 'Status', exact: true }).waitFor();
    await page.getByRole('textbox', { name: 'Total pages', exact: true }).waitFor();
    await page.getByRole('textbox', { name: 'Tags, comma-separated', exact: true }).waitFor();
    await page.route('**/api/papers/*', r => r.request().method() === 'PATCH' ? r.fulfill({ json: r.request().postDataJSON() }) : r.continue());
    await page.locator('#star').press('Enter');
    await page.locator('#toast[role=status].show').waitFor();
    await focus('#star');
    await page.locator('#inp').press('Tab');
    await focus('#imgIn');
    for (const selector of ['#imgIn', '#fileIn']) {
      const chooser = page.waitForEvent('filechooser');
      await page.locator(selector).press('Enter');
      await chooser;
      await page.keyboard.press('Tab');
    }
    assert.equal(await page.locator('#state').getAttribute('role'), 'status');
    const note = page.locator('#saveNote');
    await note.press('Enter');
    await page.locator('#noteErr[role=alert]').waitFor({ state: 'attached' });

    // Install the fake clock before the route schedules its polling interval.
    // Installing it after the interval exists leaves that timer on wall time.
    await page.clock.install();
    await page.reload();
    await page.goto(hub + '/#/tasks');
    await page.locator('#tColAll').focus();
    const board = page.waitForResponse('**/api/board');
    await page.clock.fastForward(8100);
    await board;
    await focus('#tColAll');
    await page.route('**/api/status', async route => {
      const original = await route.fetch();
      const status = await original.json();
      await route.fulfill({ json: { ...status, notices: [...status.notices || [], { id: 'keyboard-test', chat: 'sample', title: 'Example run', outcome: 'success' }] } });
    });
    const status = page.waitForResponse('**/api/status');
    await page.clock.fastForward(30000);
    await status;
    await page.locator('#runStatus[role=status]', { hasText: 'Example run' }).waitFor({ state: 'attached' });

    await page.goto(hub + '/#/research');
    const tab = page.getByRole('tab', { selected: true });
    await tab.press('ArrowRight');
    await focus('[role=tab][aria-selected=true]');
    assert.equal(await tab.getAttribute('data-tab'), 'timeline');
    const graph = page.locator('[data-tab=graph]');
    await graph.click();
    await page.locator('#graphNode').selectOption({ index: 1 });
    assert(await page.locator('#ginfo .glist a').count() > 0);

    await page.goto(hub + '/#/files/papers/2017-vaswani-attention/notes.md');
    await page.getByRole('dialog').getByRole('textbox', { name: 'Content' }).waitFor();
    await page.keyboard.press('Escape');
    await focus('.fitem.sel');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem').first().waitFor();
    await page.keyboard.press('Escape');
    await focus('.fitem.sel');
    await page.goto(hub + '/#/shares');
    await page.getByRole('combobox', { name: 'Link expiration' }).waitFor();
    await page.locator('#locBtn').press('Enter');
    await page.locator('#locClose').press('Enter');
    await focus('#locBtn');
    await page.goto(hub + '/#/memory');
    await page.locator('#mnew').press('Enter');
    await page.getByRole('combobox', { name: 'Type' }).waitFor();
    await page.locator('[data-cancel]').press('Enter');
    await focus('#mnew');
    await page.goto(hub + '/#/plugins');
    const review = page.locator('[data-code]').first();
    await review.press('Enter');
    await page.locator('.codev').first().waitFor();
    assert.equal(await review.getAttribute('aria-expanded'), 'true');
    await page.locator('#pluginSearch').fill('absent-query-x');
    await page.locator('#pluginResults[role=status]', { hasText: 'Results: 0' }).waitFor({ state: 'attached' });
  } finally {
    await page.close();
  }
}
