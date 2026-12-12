import assert from 'node:assert/strict';

// A separate page keeps these offline service responses out of other journeys.
export async function productChecks(page, hub, check, capture = async () => {}) {
  if (check === 'chat') {
    const id = 'demo-chat';
    const warning = '`[features].multi_agent` is deprecated.';
    const events = [
      { t: 'user', text: 'Review my notes.', rehearse: true },
      { t: 'cli-notice', text: warning }, { t: 'cli-notice', text: warning },
      { t: 'state', state: 'running' }, { t: 'text', text: 'I reviewed the notes.' },
    ].map((e, n) => ({ ...e, n }));
    let running = true;
    await page.route('**/api/chats/' + id, r => r.fulfill({ json: { id, agent: 'codex', title: 'Review notes', running, events } }));
    await page.route('**/api/chats/' + id + '/stream?*', r => r.fulfill({ contentType: 'text/event-stream', body: ': ping\n\n' }));
    await page.goto(hub + '/#/chat/' + id);
    await page.locator('.msg.ai').waitFor();
    assert.match(await page.locator('#rehearse').getAttribute('title'), /chat/i);
    await page.locator('#rehearsalRun:visible').waitFor();
    const notices = page.locator('details.cli-notices');
    assert.equal(await notices.count(), 1);
    await notices.locator('summary').click();
    assert.equal(await notices.getByText(warning, { exact: true }).count(), 1);
    assert.equal(await page.locator('.msg.ai').innerText().then(s => s.includes(warning)), false);
    const queue = await page.locator('#send').boundingBox();
    assert(queue.x + queue.width <= page.viewportSize().width, 'Queue action extends past the viewport');
    await capture('chat');
    await page.goto(hub + '/#/chat');
    await page.locator('#rehearse').click();
    await page.locator('#rehearsalWarning:visible').waitFor();
    assert.match(await page.locator('#rehearsalWarning').innerText(), /chat/i);
    await capture('rehearse');
    running = false;
    events.push({ n: events.length, t: 'rehearsal', before: 'a', after: 'b', files: [{ path: 'notes/summary.md', status: 'M' }] });
    await page.goto(hub + '/#/chat/' + id);
    const review = page.locator('.chg.reh');
    await review.locator('[data-reh="apply"]').waitFor();
    assert(await review.locator('[data-reh="discard"]').isVisible());
    assert.match(await review.innerText(), /chat/i);
    await capture('review');
  }
  if (check === 'files') {
    await page.goto(hub + '/#/files/notes/missing');
    await page.locator('.empty').filter({ hasText: /not found|không/i }).first().waitFor();
    assert.equal(await page.locator('.crumbs a').count(), 3);
    await capture('files');
    await page.locator('.empty a').click();
    await page.locator('#win').waitFor();
    assert.equal(decodeURIComponent(new URL(page.url()).hash), '#/files/notes');
  }
  if (check === 'share') {
    let reachable = false;
    await page.route('**/api/shares', r => r.fulfill({ json: { reachable, artifacts: [{ path: 'notes.md', kind: 'md', size: 20 }], links: [] } }));
    await page.goto(hub + '/#/shares');
    await page.locator('#art option').first().waitFor({ state: 'attached' });
    assert(await page.locator('#mk').isDisabled());
    await page.locator('#shareOffline:visible').waitFor();
    await capture('share');
    reachable = true;
    await page.locator('#shareRetry').click();
    await page.locator('#shareOffline').waitFor({ state: 'hidden' });
    assert(await page.locator('#mk').isEnabled());
  }
  if (check === 'background') {
    await page.goto(hub);
    await page.locator('a[href="#/background"]').first().click();
    await page.locator('[data-activity="share"]').waitFor();
    assert(await page.locator('[data-activity="quota"] a').count());
    await capture('background');
  }
}
