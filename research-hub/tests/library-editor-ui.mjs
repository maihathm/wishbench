// Each journey runs in its own browser context against the standard e2e workspace.
import assert from 'node:assert/strict';

async function openAdd(page, hub) {
  await page.goto(hub + '/#/library');
  await page.locator('#addBtn').click();
}

async function bibtex(page, source) {
  await page.locator('#addCitation').fill(source);
  await page.locator('#previewCitation').click();
}

export const libraryEditorChecks = {
  async 'Failed and superseded citation previews clear the selection'(page, hub) {
    await openAdd(page, hub);
    await bibtex(page, '@article{draft,title={Previous selection}}');
    const preview = page.locator('#citationPreview'), create = page.locator('#createCitations');
    await preview.getByText('Previous selection').waitFor();
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route('**/api/citations/preview', async route => {
      if (route.request().postDataJSON().source === '2501.01235') {
        await pending;
        await route.fulfill({ json: { items: [{ title: 'Late result' }] } });
      } else {
        await route.fulfill({ status: 404, json: { error: 'Không tìm thấy paper' } });
      }
    });
    const id = page.locator('#addUrl'), lookup = page.locator('#previewUrl');
    await id.fill('2501.01235');
    const started = page.waitForRequest('**/api/citations/preview');
    await lookup.click();
    await started;
    const lateResponse = page.waitForResponse(r => r.url().endsWith('/citations/preview') && r.status() === 200);
    try {
      await id.fill('2501.09999');
      await lookup.click();
      await page.locator('#addErr').getByText(/Paper not found|Không tìm thấy paper/).waitFor();
    } finally { release(); await (await lateResponse).finished(); }
    assert.equal(await preview.locator('[data-cite], .card').count(), 0, 'failed preview still has an importable paper');
    assert(await create.isDisabled());
  },

  async 'Library filter folds accents in titles, authors, tags and venues'(page, hub) {
    await page.route('**/api/papers', async route => {
      const papers = await (await route.fetch()).json();
      const fixture = { ...papers[0], title: 'Động lực học', authors: ['Nguyễn An'], tags: ['thí nghiệm'], venue: 'Hà Nội' };
      await route.fulfill({ json: [fixture] });
    });
    await page.goto(hub + '/#/library');
    const paper = page.locator('.prow', { hasText: 'Động lực học' });
    await paper.waitFor();
    for (const query of ['ĐỘNG lực', 'nguyen an', 'thi nghiem', 'ha noi', 'dong luc']) {
      await page.locator('#q').fill(query);
      assert(await paper.isVisible(), query);
    }
  },

  async 'Shift+Tab leaves the editor without changing the note'(page, hub) {
    await page.goto(hub + '/#/files/notes/y-tuong.md');
    const field = page.locator('#ftext');
    await field.waitFor();
    const original = await field.inputValue();
    await field.press('Shift+Tab');
    assert.equal(await field.inputValue(), original);
    assert(await page.locator('#eclose2').evaluate(el => el === document.activeElement));
    assert(await page.locator('#fsave').isDisabled());
    const help = await field.getAttribute('aria-describedby');
    assert(help && (await page.locator('#' + help).innerText()).includes('Shift+Tab'));
    await field.press('Tab');
    assert.equal((await field.inputValue()).length, original.length + 2);
    await field.press('Shift+Tab');
    assert(await page.locator('#eclose2').evaluate(el => el === document.activeElement));
  },

  async 'Duplicate-only BibTeX links to the existing paper and disables Create'(page, hub) {
    await openAdd(page, hub);
    const duplicate = '@article{existing,title={Attention Is All You Need}}';
    const preview = page.locator('#citationPreview'), create = page.locator('#createCitations');
    await bibtex(page, duplicate);
    await preview.getByRole('link', { name: 'Attention Is All You Need' }).waitFor();
    assert(await create.isDisabled(), 'a duplicate-only preview must disable Create');
    await bibtex(page, duplicate + '\n@article{fresh,title={Another study}}');
    const selected = preview.locator('[data-cite]');
    await selected.waitFor();
    assert(await create.isEnabled());
    await selected.uncheck();
    assert(await create.isDisabled(), 'deselecting the last new entry must disable Create');
    await selected.check();
    assert(await create.isEnabled());
    await bibtex(page, duplicate);
    await selected.waitFor({ state: 'detached' });
    const existing = preview.getByRole('link', { name: 'Attention Is All You Need' });
    assert.equal(await existing.getAttribute('href'), '#/p/2017-vaswani-attention');
    const vi = await page.locator('html').getAttribute('lang') === 'vi';
    assert((await preview.innerText()).includes(vi ? 'Đã có trong thư viện' : 'Already in your library'));
    assert(await create.isDisabled());
    assert.equal(await page.locator('#addErr').textContent(), '');
  },
};
