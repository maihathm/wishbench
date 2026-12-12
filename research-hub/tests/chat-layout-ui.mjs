import assert from 'node:assert/strict';

export async function checkChatLayout(page, hub) {
  const chat = { agent: 'claude', events: [
    { t: 'user', n: 0, text: 'Compare these two papers.' },
    { t: 'text', n: 1, text: 'The papers use different datasets and report the following results. '.repeat(4) },
  ] };
  await page.route('**/api/chats/layout-fixture', route => route.fulfill({ json: chat }));
  await page.route('**/api/chats/layout-fixture/stream?*', route => route.fulfill({ status: 204 }));

  for (const running of [false, true]) {
    chat.running = running;
    if (running) await page.reload();
    else await page.goto(hub + '/#/chat/layout-fixture');
    await page.locator(running ? '#stop' : '#handoff').waitFor();
    for (const [width, height] of [[800, 600], [1024, 768], [940, 700], [390, 844]]) {
      await page.setViewportSize({ width, height });
      const problems = await page.locator('#chatBox').evaluate((box, running) => {
        const bounds = box.getBoundingClientRect();
        const selectors = ['#agentSel', '.mbody p', '#inp', '#send', '#fullConv',
          ...(running ? ['#stop'] : ['#handoff', '#sumChat'])];
        const problems = selectors.filter(selector => {
          const el = box.querySelector(selector), r = el.getBoundingClientRect();
          return !r.width || r.left < Math.max(bounds.left, 0) || r.right > Math.min(bounds.right, innerWidth) + 1
            || el.scrollWidth > el.clientWidth + 1;
        });
        const hint = box.querySelector('.crow .faint');
        if (innerWidth >= 800 && !hint.clientWidth) problems.push('desktop composer hint hidden');
        if (hint.clientHeight > 3 * parseFloat(getComputedStyle(hint).lineHeight)) problems.push('composer hint exceeds three lines');
        if (box.querySelector('#msgs').scrollWidth > box.querySelector('#msgs').clientWidth + 1) problems.push('message pane overflows');
        return problems;
      }, running);
      assert.deepEqual(problems, [], `${width}×${height}, ${running ? 'running' : 'idle'}: ${problems.join(', ')}`);
      if (!running) {
        await page.locator('#handoff').click();
        const menu = await page.locator('.chathead .hpop').boundingBox();
        assert(menu && menu.x >= 0 && menu.x + menu.width <= width + 1, `Hand over menu clipped at ${width}px`);
        await page.locator('#inp').click();
      }
    }
  }
}
