import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

export async function exportLargeLibrary(page, hub) {
  await page.route('**/api/papers', async route => {
    const [base] = await (await route.fetch()).json();
    const papers = Array.from({ length: 2000 }, (_, i) => ({
      ...base, slug: 'round-three-review-paper-' + i,
      title: (i ? 'Selected study ' : 'Excluded study ') + i, authors: ['Author ' + i],
    }));
    await route.fulfill({ json: papers });
  });
  await page.goto(hub + '/#/library');
  await page.locator('.prow').first().waitFor();
  await page.locator('#q').fill('Selected study');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.locator('#exportBib').click(),
  ]);
  const bib = await fs.readFile(await download.path(), 'utf8');
  assert.equal(download.suggestedFilename(), 'wishbench.bib');
  assert.equal((bib.match(/^@article\{/gm) || []).length, 1999);
  assert(!bib.includes('Excluded study'));
  assert(bib.includes('Selected study 1999'));
}

export async function leavePaper(page, hub) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(hub + '/#/library');
  const first = page.locator('.ptitle').first();
  await first.waitFor();
  let resume;
  const delay = new Promise(resolve => { resume = resolve; });
  await page.route('**/api/chats', async r => { await delay; await r.continue(); }, { times: 1 });
  const pending = page.waitForRequest('**/api/chats');
  await first.click();
  await pending;
  const done = page.waitForResponse('**/api/chats');
  try { await page.locator('#view a[href="#/library"]').click(); }
  finally { resume(); }
  await (await done).finished();
  await page.locator('.ptitle').first().waitFor();
  assert.deepEqual(errors, []);
}

export async function memberSharing(page, hub) {
  await page.goto(hub + '/#/shares');
  await page.locator('#art option').first().waitFor({ state: 'attached' });
  assert(await page.locator('#pv').isVisible());
  assert(await page.locator('#pw').isHidden(), 'member is prompted to configure a link they cannot create');
  await page.locator('#view').getByText(/only the Hub owner|chỉ chủ Hub/i).first().waitFor();
}
