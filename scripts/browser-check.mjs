import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const host = '127.0.0.1';
const base = '/pattern-witness/';
const server = await preview({ base, preview: { host, port: 0 } });
const { port } = server.httpServer.address();
const url = `http://${host}:${port}${base}`;
let browser;

try {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(url);

  const rowText = page.locator('[data-field="row-text"][data-index="0"]');
  const check = (row, rule, verdict) => page.locator(`[data-check="${rule}"][data-row="${row}"] .badge-${verdict}`).waitFor();
  const demo = id => page.locator(`[data-action="jump-example"][data-example-id="${id}"]`).click();
  const initialText = await rowText.inputValue();
  await check(1, 'count', 'pass');
  await check(1, 'mirror', 'pass');
  assert.match(await page.locator('[data-verdict-row="1"]').innerText(), /10 output sts/);
  await page.getByRole('button', { name: 'Switch to exact-edge' }).click();
  await check(1, 'edge', 'fail');
  await check(1, 'count', 'pass');
  assert.equal(await rowText.inputValue(), initialText);
  await page.locator('[data-repair-status="none"]').waitFor();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await check(1, 'mirror', 'pass');
  console.log('PASS: rule switch preserves row and count, and undoes in one step');

  await page.locator('#example-select').selectOption('eight-stitch-rtl');
  await rowText.fill('sc inc 3sc inc 2sc');
  await page.locator('.finding-btn[data-row="1"][data-positions="7"]').click();
  const cell = page.locator('.fabric-cell.highlighted[data-positions="7"][data-instruction="2"]');
  const token = page.locator('.token-chip.highlighted[data-positions="7"][data-instruction="2"]');
  await cell.waitFor();
  await token.waitFor();
  assert.equal(await token.innerText(), 'inc');
  assert.equal(await page.locator('.finding-btn.selected:focus').count(), 1);
  console.log('PASS: right-to-left finding highlights physical stitch 7 and written instruction 2');

  await demo('eight-stitch-safe-repair');
  await page.locator('[data-repair-status="safe"]').waitFor();
  await page.getByRole('button', { name: 'Print sampler card' }).click();
  const dialog = page.getByRole('dialog', { name: 'Printable sampler card' });
  assert.match(await dialog.innerText(), /Original sampler[\s\S]*Corrected sampler/);
  await page.emulateMedia({ media: 'print' });
  await page.locator('#print-area').waitFor();
  await page.locator('.workspace-grid').waitFor({ state: 'hidden' });
  await page.emulateMedia({ media: 'screen' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Apply verified repair' }).click();
  assert.equal(await rowText.inputValue(), '2sc inc 2sc inc 2sc');
  await check(1, 'mirror', 'pass');
  console.log('PASS: safe repair prints the comparison and applies the verified row');

  await demo('downstream-marker-loss');
  const blocked = page.locator('[data-repair-status="blocked"]');
  assert.match(await blocked.innerText(), /row 2 to lose the marker/);
  assert.match(await blocked.innerText(), /physical stitches 7 and 8/);
  assert.match(await blocked.innerText(), /Row 3 mirror shaping: pass → unavailable/);
  assert.equal(await page.getByRole('button', { name: 'Apply blocked' }).isDisabled(), true);
  assert.equal(await blocked.locator('.replay-diff-row').count(), 3);
  await demo('conflicting-local-rules');
  await page.locator('[data-repair-status="none"]').waitFor();
  assert.equal(await page.locator('[data-action="apply-repair"]').count(), 0);
  console.log('PASS: replay shows the row 2 loss and row 3 regression, and conflicts offer no candidate');

  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  const json = page.getByRole('textbox', { name: 'Pattern JSON' });
  const pattern = { width: '8', direction: 'ltr', confirmTurning: true, rows: [{ text: '8sc', exactEdge: true }] };
  await json.fill(JSON.stringify(pattern));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  assert.match(await page.locator('.json-error').innerText(), /Row 1 has unrecognized field "exactEdge"/);
  await page.keyboard.press('Escape');
  for (const [text, message] of [['', /at least one stitch operation/], ['dc', /unsupported/], ['201sc', /Repeat counts/], ['2 sc', /unsupported/]]) {
    await rowText.fill(text);
    assert.match(await page.locator('.stopped-banner').innerText(), message);
    assert.equal(await page.locator('[data-verdict-row="1"]').count(), 0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await demo('downstream-marker-loss');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(`PASS: invalid inputs, mobile width, and subpath hosting in Chromium ${browser.version()}`);
} finally {
  await browser?.close();
  server.httpServer.close();
  await once(server.httpServer, 'close');
}
