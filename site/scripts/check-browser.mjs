// Run with ego-browser nodejs < scripts/check-browser.mjs against the Pages preview.
const assert = (await import('node:assert/strict')).default;
const preview = 'http://127.0.0.1:4321/galileo-blog/';
const task = await createTaskSpace('Galileo browser regression');
const page = task.page('p1');

await page.cdp('Emulation.setDeviceMetricsOverride', {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
});
await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
await page.cdp('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
});

async function gesture(from, to) {
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let step = 1; step <= 8; step++) {
    await page.cdp('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 }],
    });
  }
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function waitForFrames() {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function checkGestures(mode) {
  await page.waitForFunction(() => document.querySelector('.field-viewport[tabindex="0"] canvas') !== null);
  const pause = mode === 'hero' ? 'css:.field-caption button' : 'role:button[name="Pause"]';
  await page.click(pause);
  await page.waitForFunction(() => document.querySelector('.field-status')?.textContent === 'Paused');

  await page.evaluate(() => {
    const rect = document.querySelector('.field-viewport').getBoundingClientRect();
    window.scrollBy(0, rect.top - 145);
  });
  await waitForFrames();
  const bounds = await page.evaluate(() => {
    const rect = document.querySelector('.field-viewport').getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scroll: scrollY };
  });
  const point = { x: bounds.x + bounds.width * 0.32, y: bounds.y + bounds.height * 0.66 };
  const capture = {
    format: 'png',
    clip: {
      x: bounds.x + 12, y: bounds.y + bounds.scroll + 12,
      width: bounds.width - 24, height: bounds.height - 24, scale: 1,
    },
  };
  const before = await page.cdp('Page.captureScreenshot', capture);
  await gesture(point, { x: point.x + 120, y: point.y });
  await waitForFrames();
  const after = await page.cdp('Page.captureScreenshot', capture);

  assert.notEqual(after.data, before.data, `${mode}: sideways swipe must orbit the paused field`);
  assert.equal(await page.evaluate(() => scrollY), bounds.scroll, `${mode}: sideways swipe must stay on the viewport`);
  await gesture(point, { x: point.x, y: point.y - 145 });
  await page.waitForFunction((initial) => scrollY > initial + 45, bounds.scroll);
  assert.equal(await page.evaluate(() => document.querySelector('.field-axis')), null);
  console.log(`${mode}: sideways orbit and vertical page scroll passed`);
}

await page.goto(preview);
await page.waitForFunction(() => !document.querySelector('astro-island').hasAttribute('ssr'));
await page.click('css:.field-caption button');
await checkGestures('hero');

const lab = new URL('lab/interference/', preview).href;
await page.goto(lab);
await checkGestures('lab');
await page.focus('role:slider[name="Amplitude"]');
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => document.querySelector('.field-setting output')?.textContent === '0.90');
await page.click('role:button[name="Reset"]');
await page.waitForFunction(() => document.querySelector('.field-setting output')?.textContent === '0.85');
assert.equal(await page.evaluate(() => document.querySelector('.field-status')?.textContent), 'Paused');
console.log('Lab reset: default amplitude restored and playback stayed paused');

await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: `{
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...arguments_) {
      return type === 'webgl2' ? null : original.call(this, type, ...arguments_);
    };
  }`,
});
await page.goto(lab);
await page.waitForFunction(() => document.querySelector('.field-status')?.textContent === 'Still view');
assert.equal(await page.evaluate(() => {
  const poster = document.querySelector('.field-poster');
  return poster.naturalWidth > 0 && !poster.classList.contains('is-covered') && !document.querySelector('canvas');
}), true);
console.log('WebGL unavailable: still poster is visible');
