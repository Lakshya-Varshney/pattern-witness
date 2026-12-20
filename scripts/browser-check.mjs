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
  const tab = name => page.locator(`#inspector-tab-${name}`).click();
  const selectRow = idx => page.locator(`#row-nav-list [data-action="select-row"][data-index="${idx}"]`).click();
  const demo = async id => {
    const tourBtn = page.locator('[data-action="toggle-tour"]');
    if (await tourBtn.getAttribute('aria-expanded') !== 'true') await tourBtn.click();
    await page.locator(`[data-action="jump-example"][data-example-id="${id}"]`).click();
  };
  const assertRevealedInStrip = async cell => {
    const revealed = await cell.evaluate(el => {
      const strip = el.closest('.diagram-scroll');
      const { left, right } = el.getBoundingClientRect();
      const stripLeft = strip.getBoundingClientRect().left + strip.clientLeft;
      return left >= stripLeft - 1 && right <= stripLeft + strip.clientWidth + 1;
    });
    assert.equal(revealed, true, 'Inspect should reveal the highlighted stitch without a horizontal swipe');
  };
  // Verify opt-in Judge tour starts collapsed and chart is visible immediately.
  assert.equal(await page.locator('[data-action="toggle-tour"]').getAttribute('aria-expanded'), 'false');
  await page.locator('#chart-slot .chart-stage [data-diagram-row="1"]').waitFor();
  const chartBox = await page.locator('#chart-slot .chart-stage').boundingBox();
  assert.ok(chartBox && chartBox.y < 320, `Chart stage should sit above the fold on 1440px (got y=${chartBox?.y})`);
  // Verify keyboard tab navigation on the inspector tablist.
  await page.locator('#inspector-tab-checks').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#inspector-tab-compare').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home');
  assert.equal(await page.locator('#inspector-tab-checks').getAttribute('aria-selected'), 'true');
  const initialText = await rowText.inputValue();
  await check(1, 'count', 'pass');
  await check(1, 'mirror', 'pass');
  assert.match(await page.locator('[data-verdict-row="1"]').innerText(), /10 output sts/);
  await page.locator('#verdicts-slot').getByRole('button', { name: 'Switch to exact-edge' }).click();
  await check(1, 'edge', 'fail');
  await check(1, 'count', 'pass');
  assert.equal(await rowText.inputValue(), initialText);
  await tab('repair');
  await page.locator('[data-repair-status="none"]').waitFor();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await tab('checks');
  await check(1, 'mirror', 'pass');
  console.log('PASS: chart-first layout, opt-in tour, keyboard tabs, rule switch, and undo');

  // Expected increase positions: judge fixture (2 & 7 -> 3 & 6), validation, missing vs unexpected highlights, R->L (2 & 6), and reconfirm.
  const expInput = page.locator('#expected-inc-input');
  await expInput.fill('2, 2');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  assert.match(await page.locator('#expected-inc-error').innerText(), /Duplicate position 2/);
  await expInput.fill('0');
  await expInput.press('Enter');
  assert.match(await page.locator('#expected-inc-error').innerText(), /Invalid position "0"/);
  await expInput.fill('2, 9');
  await expInput.press('Enter');
  assert.match(await page.locator('#expected-inc-error').innerText(), /out of range/i);
  await expInput.fill('2, 7');
  await expInput.press('Enter');
  await page.locator('[data-expected-inc-status="match"]').waitFor();
  await rowText.fill('2sc inc 2sc inc 2sc');
  await check(1, 'count', 'pass');
  await check(1, 'mirror', 'pass');
  await page.locator('[data-expected-inc-status="mismatch"]').waitFor();
  assert.match(await page.locator('[data-missing-list]').innerText(), /2[\s\S]*7/);
  assert.match(await page.locator('[data-unexpected-list]').innerText(), /3[\s\S]*6/);
  const unexpected = page.locator('[data-action="select-cell"][data-row="1"][data-positions="3"].expected-chip-unexpected');
  await unexpected.press('Enter');
  assert.equal(await unexpected.evaluate(el => el === document.activeElement), true);
  await page.locator('[data-diagram-row="1"] .fabric-cell.highlighted[data-positions="3"][data-instruction="3"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="1"] .token-chip.highlighted').innerText(), 'inc');
  const selectedIncrease = page.locator('#chart-slot .fabric-cell[data-positions="3"]');
  await selectedIncrease.press('Enter');
  assert.equal(await selectedIncrease.evaluate(el => el === document.activeElement), true);
  await page.locator('[data-action="select-missing-inc"][data-row="1"][data-position="2"]').click();
  await page.locator('[data-diagram-row="1"] .fabric-cell.missing-highlight[data-positions="2"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="1"] .token-chip.highlighted').count(), 0);
  await page.locator('#example-select').selectOption('eight-stitch-rtl');
  await page.locator('[data-expected-inc-status="reconfirm"]').waitFor();
  await rowText.fill('2sc inc 3sc inc sc');
  await expInput.fill('2, 6');
  await page.getByRole('button', { name: 'Reconfirm for Row 1', exact: true }).click();
  await page.locator('[data-expected-inc-status="match"]').waitFor();
  assert.equal(await page.locator('[data-observed-list]').innerText(), '2, 6');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  console.log('PASS: expected increase positions checks judge fixture, R->L (2 & 6), validation, missing/unexpected highlights, and reconfirm');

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
  await tab('repair');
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
  await tab('checks');
  await check(1, 'mirror', 'pass');
  console.log('PASS: safe repair prints the comparison and applies the verified row');

  await demo('downstream-marker-loss');
  await tab('repair');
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

  await demo('baseline-manual-edit');
  await tab('compare');
  const baseline = page.locator('#baseline-slot');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await rowText.fill('sc inc 5sc inc');
  assert.match(await baseline.innerText(), /All output counts match the baseline/);
  assert.match(await baseline.innerText(), /First new consequence in row 2/);
  assert.match(await baseline.locator('[data-baseline-row="1"]').innerText(), /Output gap 8 → 7/);
  assert.match(await baseline.locator('[data-baseline-row="3"]').innerText(), /mirror shaping pass → unavailable/);
  const alignedRuler = baseline.locator('[data-aligned-ruler]');
  await alignedRuler.waitFor();
  assert.match(await alignedRuler.locator('[data-aligned-row="1"]').innerText(), /gap 8 → gap 7/);
  assert.match(await alignedRuler.locator('[data-aligned-row="2"]').innerText(), /Marker consumed/i);
  const row2Ruler = alignedRuler.locator('[data-aligned-row="2"]');
  const row2LastDecrease = row2Ruler.locator('.ruler-cell').filter({ hasText: '#9–10' });
  const assertRulerAlignment = async () => {
    const offsets = await row2LastDecrease.evaluateAll(els => els.map(el => el.getBoundingClientRect().left));
    assert.equal(offsets.length, 2);
    // Native button and span bounds can round differently at a fractional origin.
    assert.ok(Math.abs(offsets[0] - offsets[1]) < 1, `Physical columns should align within 1 CSS px (x: ${offsets.join(', ')})`);
  };
  await assertRulerAlignment();
  assert.equal(await row2Ruler.locator('.ruler-scroll').count(), 1);
  await alignedRuler.locator('.ruler-cell.ruler-loss[data-row="2"][data-positions="7,8"]').click();
  await page.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="7,8"][data-instruction="2"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="2"] .token-chip.highlighted').innerText(), '2dec');
  await baseline.getByRole('button', { name: /consumes the marker/ }).click();
  await page.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="7,8"][data-instruction="2"]').waitFor();
  const linkedToken = page.locator('[data-diagram-row="2"] .token-chip.highlighted');
  assert.equal(await linkedToken.innerText(), '2dec');
  assert.equal(await baseline.locator('.finding-btn.selected:focus').count(), 1);
  const openWitness = baseline.getByRole('button', { name: 'Print witness' });
  await openWitness.focus();
  await page.keyboard.press('Enter');
  const witnessDialog = page.getByRole('dialog', { name: 'Printable comparison witness' });
  await witnessDialog.waitFor();
  assert.equal(await witnessDialog.getByRole('button', { name: 'Close' }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Tab');
  assert.equal(await witnessDialog.getByRole('button', { name: 'Print page' }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await witnessDialog.getByRole('button', { name: 'Close' }).evaluate(el => el === document.activeElement), true);
  const witnessText = await witnessDialog.innerText();
  assert.match(witnessText, /inc 3sc inc 3sc/);
  assert.match(witnessText, /sc inc 5sc inc/);
  assert.match(witnessText, /10, 8, 10/);
  assert.match(witnessText, /gap 8 → gap 7/);
  assert.match(witnessText, /2dec/);
  assert.match(witnessText, /Physical stitches 7–8/);
  assert.match(witnessText, /mirror shaping: pass → unavailable/);
  assert.match(witnessText, /does not certify the whole crochet pattern/);
  await page.emulateMedia({ media: 'print' });
  await page.locator('#print-area .witness-card').waitFor();
  await page.locator('.workspace-grid').waitFor({ state: 'hidden' });
  assert.match(await page.locator('#print-area').innerText(), /Physical stitches 7–8/);
  const printTable = page.locator('#print-area .witness-table-wrap');
  assert.equal(await printTable.evaluate(el => el.ownerDocument.defaultView.getComputedStyle(el).overflow), 'visible');
  for (const format of ['A4', 'Letter']) {
    const pdf = await page.pdf({ format });
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? [];
    assert.equal(pages.length, 1, `The three-row witness should fit on one ${format} page`);
  }
  await page.emulateMedia({ media: 'screen' });
  await page.keyboard.press('Escape');
  await witnessDialog.waitFor({ state: 'hidden' });
  assert.equal(await openWitness.evaluate(el => el === document.activeElement), true);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.match(await baseline.innerText(), /draft matches the pinned baseline/i);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.locator('[data-field="row-mirror"][data-index="1"]').uncheck();
  await baseline.locator('[data-baseline-status="paused"]').waitFor();
  assert.equal(await baseline.getByRole('button', { name: 'Print witness' }).count(), 0);
  await page.locator('[data-field="row-mirror"][data-index="1"]').check();
  await baseline.locator('[data-baseline-status="compared"]').waitFor();
  await selectRow(0);
  await rowText.fill('dc');
  assert.match(await baseline.innerText(), /Draft trace stopped at row 1/);
  assert.doesNotMatch(await baseline.innerText(), /No new failures/);
  assert.equal(await baseline.getByRole('button', { name: 'Print witness' }).count(), 0);
  await rowText.fill('sc inc 5sc inc');

  // Rule Lab: verify acceptance counts, direction invariance, mobile width, Predict, and draft/baseline preservation.
  const openLab = page.getByRole('button', { name: 'Rule Lab' });
  await openLab.focus();
  await page.keyboard.press('Enter');
  const labDialog = page.getByRole('dialog', { name: 'Rule Lab' });
  await labDialog.waitFor();
  assert.match(await labDialog.locator('[data-lab-totals]').innerText(), /28 pairs[\s\S]*Mirror shaping pass: 4[\s\S]*Exact-edge widening pass: 1[\s\S]*Both: 1/);
  await labDialog.locator('[data-action="lab-select-pair"][data-a="2"][data-b="7"]').click();
  assert.match(await labDialog.locator('[data-lab-detail]').innerText(), /MIR/);
  await labDialog.locator('[data-action="lab-select-pair"][data-a="1"][data-b="8"]').click();
  assert.match(await labDialog.locator('[data-lab-detail]').innerText(), /BOTH/);
  await labDialog.locator('[data-action="lab-select-pair"][data-a="2"][data-b="6"]').click();
  assert.equal(await labDialog.locator('[data-lab-row-text]').innerText(), 'sc inc 3sc inc 2sc');
  await labDialog.locator('#lab-dir-select').selectOption('rtl');
  assert.equal(await labDialog.locator('[data-lab-row-text]').innerText(), '2sc inc 3sc inc sc');
  assert.match(await labDialog.locator('[data-lab-detail]').innerText(), /Physical positions 2 and 6/);
  await labDialog.locator('#lab-width-select').selectOption('7');
  await labDialog.locator('#lab-gap-select').selectOption('3');
  assert.match(await labDialog.locator('[data-lab-totals]').innerText(), /21 pairs[\s\S]*Mirror shaping pass: 3[\s\S]*Exact-edge widening pass: 1[\s\S]*Both: 0/);
  assert.match(await labDialog.innerText(), /Conflict in this setup/);
  await labDialog.locator('[data-field="lab-prediction"][data-challenge-id="mirror-not-edge"][value="mirror-only"]').check();
  await labDialog.locator('[data-action="lab-reveal"][data-challenge-id="mirror-not-edge"]').click();
  assert.match(await labDialog.locator('[data-lab-challenge="mirror-not-edge"] .lab-reveal').innerText(), /Match\./);
  await labDialog.locator('[data-action="lab-reveal"][data-challenge-id="odd-conflict"]').click();
  assert.match(await labDialog.locator('[data-lab-challenge="odd-conflict"] .lab-reveal').innerText(), /0 pairs pass both/);
  await labDialog.locator('[data-action="lab-reset-all-challenges"]').click();
  assert.equal(await labDialog.locator('.lab-reveal').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.keyboard.press('Escape');
  await labDialog.waitFor({ state: 'hidden' });
  assert.equal(await openLab.evaluate(el => el === document.activeElement), true);
  assert.equal(await rowText.inputValue(), 'sc inc 5sc inc');
  assert.equal(await baseline.locator('[data-baseline-status="compared"]').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled(), false);
  console.log('PASS: Rule Lab classifies pairs, explains width-7 conflict, runs Predict, fits 390px, and preserves draft/baseline/undo');

  // Witness round-trip: export downloaded JSON, reopen in a fresh browser context, verify links + print + rejection safety.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    baseline.getByRole('button', { name: 'Download witness case' }).click(),
  ]);
  const witnessPath = await download.path();
  assert.ok(witnessPath, 'Expected downloaded witness file path');
  const { readFileSync } = await import('node:fs');
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const freshContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const freshPage = await freshContext.newPage();
  const freshErrors = [];
  freshPage.on('pageerror', error => freshErrors.push(error.message));
  freshPage.on('console', message => { if (message.type() === 'error') freshErrors.push(message.text()); });
  const appOrigin = new URL(url).origin;
  await freshPage.route('**/*', route => {
    const req = new URL(route.request().url());
    return ['http:', 'https:'].includes(req.protocol) && req.origin !== appOrigin ? route.abort() : route.continue();
  });
  await freshPage.goto(url);
  await freshPage.locator('#inspector-tab-compare').click();
  const freshBaseline = freshPage.locator('#baseline-slot');
  await freshBaseline.locator('input[data-field="witness-file"]').setInputFiles({
    name: 'witness-bom.json', mimeType: 'application/json',
    buffer: Buffer.concat([bom, readFileSync(witnessPath)]),
  });
  await freshBaseline.locator('[data-baseline-status="compared"]').waitFor();
  assert.match(await freshBaseline.innerText(), /All output counts match the baseline/);
  assert.match(await freshBaseline.innerText(), /First new consequence in row 2/);
  assert.match(await freshBaseline.locator('[data-baseline-row="1"]').innerText(), /Output gap 8 → 7/);
  await freshBaseline.getByRole('button', { name: /consumes the marker/ }).click();
  await freshPage.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="7,8"][data-instruction="2"]').waitFor();
  assert.equal(await freshPage.locator('[data-diagram-row="2"] .token-chip.highlighted').innerText(), '2dec');
  await freshPage.locator('#inspector-tab-marker').click();
  const freshJourney = freshPage.locator('[data-marker-journey]');
  assert.match(await freshJourney.innerText(), /in gap 6 → out gap 7[\s\S]*SURVIVED[\s\S]*in gap 7 → consumed[\s\S]*CONSUMED/);
  assert.match(await freshJourney.innerText(), /2dec[\s\S]*physical 7–8/);
  await freshPage.locator('#inspector-tab-compare').click();
  await freshBaseline.getByRole('button', { name: 'Print witness' }).click();
  await freshPage.getByRole('dialog', { name: 'Printable comparison witness' }).waitFor();
  await freshPage.keyboard.press('Escape');
  await freshBaseline.locator('input[data-field="witness-file"]').setInputFiles({
    name: 'bad-version.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'pattern-witness-case', version: 99, baseline: {}, draft: {} })),
  });
  assert.match(await freshBaseline.locator('.json-error').innerText(), /Unsupported witness version/);
  await freshPage.locator('#row-nav-list [data-action="select-row"][data-index="0"]').click();
  assert.equal(await freshPage.locator('[data-field="row-text"][data-index="0"]').inputValue(), 'sc inc 5sc inc');
  assert.equal(await freshBaseline.locator('[data-baseline-status="compared"]').count(), 1);
  assert.deepEqual(freshErrors, []);
  await freshContext.close();
  console.log('PASS: witness file reopens in a fresh browser context, links marker journey, prints, and rejects bad versions safely');

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await baseline.getByRole('button', { name: 'Clear baseline' }).click();
  await baseline.getByRole('button', { name: 'Pin baseline' }).waitFor();
  assert.equal(await rowText.inputValue(), 'sc inc 5sc inc');
  console.log('PASS: baseline links count-preserving marker loss, prints on one A4 or Letter page, and handles undo and invalid drafts');

  await page.locator('#example-select').selectOption('marker-loss-and-replace');
  await tab('marker');
  const journeySelect = page.locator('#marker-journey-select');
  assert.equal(await journeySelect.locator('option').count(), 2);
  await journeySelect.selectOption('r3:g4');
  assert.match(await page.locator('[data-journey-end]').innerText(), /No more traced rows follow this marker/);
  await page.locator('#example-select').selectOption('multi-marker-raglan');
  assert.equal(await journeySelect.locator('option').count(), 2);
  assert.match(await page.locator('[data-marker-journey]').innerText(), /in gap 2 → consumed/);
  await journeySelect.selectOption('r0:g6');
  assert.match(await page.locator('[data-marker-journey]').innerText(), /in gap 6 → out gap 5/);
  console.log('PASS: marker journey separates same-gap replacements and distinguishes multi-marker loss vs survival');

  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  const json = page.getByRole('textbox', { name: 'Pattern JSON' });
  const pattern = { width: '8', direction: 'ltr', confirmTurning: true, rows: [{ text: '8sc', exactEdge: true }] };
  await json.fill(JSON.stringify(pattern));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  assert.match(await page.locator('.json-error').innerText(), /Row 1 has unrecognized field "exactEdge"/);
  await page.keyboard.press('Escape');

  // Priority 1: shaping placement diff when count, declared verdict, and marker gap still agree.
  const silentMovePattern = {
    width: '8',
    marker: '4',
    direction: 'ltr',
    confirmTurning: true,
    rows: [{ text: 'sc inc 4sc inc sc', expected: '10', mirror: true, setup: 'uncounted' }],
  };
  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  await json.fill(JSON.stringify(silentMovePattern));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await rowText.fill('2sc inc 2sc inc 2sc');
  assert.match(await baseline.innerText(), /All output counts match the baseline/);
  assert.match(await baseline.innerText(), /No new failures, unavailable checks, or marker losses/);
  const placementDiff = baseline.locator('[data-placement-diff="1"]');
  assert.match(await placementDiff.innerText(), /inc @ 2[\s\S]*inc @ 7[\s\S]*inc @ 3[\s\S]*inc @ 6/);
  const draftChip = placementDiff.locator('[data-placement-side="draft"][data-positions="3"]');
  await draftChip.click();
  await page.locator('[data-diagram-row="1"] .fabric-cell.highlighted[data-positions="3"][data-instruction="3"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="1"] .token-chip.highlighted').innerText(), 'inc');
  assert.equal(await draftChip.evaluate(el => el === document.activeElement), true);
  assert.equal(await baseline.locator('[data-action="download-focused-witness"]').count(), 0);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await baseline.getByRole('button', { name: 'Copy errata summary' }).click();
  await baseline.getByRole('button', { name: 'Copied summary' }).waitFor();
  assert.match(await page.evaluate(() => globalThis.navigator.clipboard.readText()), /Shaping placement review:.*inc@2.*inc@3/);
  await baseline.getByRole('button', { name: 'Copy Markdown errata' }).click();
  await baseline.getByRole('button', { name: 'Copied Markdown' }).waitFor();
  assert.match(await page.evaluate(() => globalThis.navigator.clipboard.readText()), /placement review: \[inc@2, inc@7\] → \[inc@3, inc@6\]/);
  await baseline.getByRole('button', { name: 'Print witness' }).click();
  const silentPrintDialog = page.getByRole('dialog', { name: 'Printable comparison witness' });
  await silentPrintDialog.waitFor();
  assert.match(await silentPrintDialog.innerText(), /Placement review:[\s\S]*inc@2, inc@7[\s\S]*inc@3, inc@6/);
  await page.keyboard.press('Escape');
  // Verify detailed operation trace and repeat normalizer (undoable, zero physical change).
  await rowText.fill('sc inc sc sc sc sc inc sc');
  await tab('audit');
  const opAudit = page.locator('[data-op-audit]');
  await opAudit.locator('summary').click();
  assert.match(await opAudit.innerText(), /7 \(match\)/);
  await opAudit.getByRole('button', { name: 'Normalize repeats' }).click();
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await rowText.inputValue(), 'sc inc sc sc sc sc inc sc');
  await rowText.fill('2sc inc 2sc inc 2sc');
  const auditedIncrease = opAudit.getByRole('button', { name: '#3 inc', exact: true });
  await auditedIncrease.press('Enter');
  assert.equal(await auditedIncrease.evaluate(el => el === document.activeElement), true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log('PASS: baseline flags silent shaping move (2,7 -> 3,6), matches Print witness, normalizes repeats, and skips focused export when no regression');

  // Priority 2: read-only marker replacement preview on row 3 (gap 6 fail, gap 7 pass, cancel, apply, undo).
  await demo('baseline-manual-edit');
  await rowText.fill('sc inc 5sc inc');
  await tab('audit');
  const balanceAudit = page.locator('[data-balance-audit]');
  await balanceAudit.locator('summary').click();
  assert.match(await balanceAudit.innerText(), /Shaping & count audit \(3 rows · net \+2 sts\)/);
  assert.match(await balanceAudit.innerText(), /in 6 \| 2 → out 7 \| 3 \(diff 4\)/);
  assert.match(await balanceAudit.innerText(), /in 7 \| 3 → marker lost/);
  assert.match(await balanceAudit.locator('[data-cadence-summary]').innerText(), /8 → 10 → 8 → 10/);
  await tab('marker');
  assert.equal(await page.locator('#replacement-row-select').inputValue(), '3');
  const gapInput = page.locator('#replacement-gap-input');
  await gapInput.fill('0');
  await gapInput.press('Enter');
  assert.equal(await gapInput.getAttribute('aria-invalid'), 'true');
  assert.match(await page.locator('#replacement-notice').innerText(), /1 to 7/);
  await gapInput.fill('6');
  await gapInput.press('Enter');
  const repResult = page.locator('[data-replacement-preview="3:6"]');
  await repResult.waitFor();
  assert.match(await repResult.innerText(), /Row 2:[\s\S]*Row 3 mirror shaping: unavailable → fail/);
  await tab('checks');
  await check(3, 'mirror', 'unavailable');
  await tab('marker');
  await gapInput.fill('7');
  await gapInput.press('Enter');
  const repPass = page.locator('[data-replacement-preview="3:7"]');
  await repPass.waitFor();
  assert.match(await repPass.innerText(), /Row 2:[\s\S]*Row 3 mirror shaping: unavailable → pass/);
  await gapInput.fill('6');
  assert.equal(await page.getByRole('button', { name: 'Apply replacement' }).count(), 0);
  assert.equal(await gapInput.inputValue(), '6');
  await gapInput.fill('7');
  await gapInput.press('Enter');
  await page.locator('#replacement-row-select').selectOption('2');
  assert.equal(await page.getByRole('button', { name: 'Apply replacement' }).count(), 0);
  assert.equal(await page.locator('#replacement-row-select').inputValue(), '2');
  await page.locator('#replacement-row-select').selectOption('3');
  await gapInput.press('Enter');
  await page.getByRole('button', { name: 'Cancel preview' }).click();
  assert.equal(await repPass.count(), 0);
  assert.equal(await gapInput.evaluate(el => el === document.activeElement), true);
  await tab('checks');
  await check(3, 'mirror', 'unavailable');
  await tab('marker');
  await gapInput.fill('7');
  await page.getByRole('button', { name: 'Preview replacement' }).click();
  await page.getByRole('button', { name: 'Apply replacement' }).click();
  await tab('checks');
  await check(3, 'mirror', 'pass');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await check(3, 'mirror', 'unavailable');
  console.log('PASS: marker replacement preview checks invalid/fail/pass gaps read-only, keeps row 2 loss visible, and supports cancel/apply/undo');

  // Priority 3: focused witness export (4-row variant -> rows 1-2, 2 omitted) reopened in a fresh browser context.
  const fourRowPattern = {
    width: '8',
    marker: '6',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'inc 3sc inc 3sc', expected: '10', setup: 'uncounted' },
      { text: '2dec 6sc', expected: '8', mirror: true, setup: 'uncounted' },
      { text: '6sc 2inc', expected: '10', mirror: true, setup: 'uncounted' },
      { text: '10sc', expected: '10', setup: 'uncounted' },
    ],
  };
  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  await json.fill(JSON.stringify(fourRowPattern));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await rowText.fill('sc inc 5sc inc');
  assert.match(await baseline.locator('[data-focused-witness-note]').innerText(), /rows 1–2 \(2 later rows omitted\)/);
  const [focusedDownload] = await Promise.all([
    page.waitForEvent('download'),
    baseline.getByRole('button', { name: 'Download focused witness (rows 1–2)' }).click(),
  ]);
  const focusedPath = await focusedDownload.path();
  assert.ok(focusedPath, 'Expected focused witness download path');
  const focusedCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const focusedPage = await focusedCtx.newPage();
  const focusedErrors = [];
  focusedPage.on('pageerror', error => focusedErrors.push(error.message));
  focusedPage.on('console', message => { if (message.type() === 'error') focusedErrors.push(message.text()); });
  const fOrigin = new URL(url).origin;
  await focusedPage.route('**/*', route => {
    const req = new URL(route.request().url());
    return ['http:', 'https:'].includes(req.protocol) && req.origin !== fOrigin ? route.abort() : route.continue();
  });
  await focusedPage.goto(url);
  await focusedPage.locator('#inspector-tab-compare').click();
  await focusedPage.locator('#baseline-slot input[data-field="witness-file"]').setInputFiles(focusedPath);
  await focusedPage.locator('#baseline-slot [data-baseline-status="compared"]').waitFor();
  await focusedPage.locator('#inspector-tab-checks').click();
  assert.equal(await focusedPage.locator('[data-verdict-row="2"]').count(), 1);
  assert.equal(await focusedPage.locator('[data-verdict-row="3"]').count(), 0);
  await focusedPage.locator('#inspector-tab-compare').click();
  await focusedPage.locator('#baseline-slot').getByRole('button', { name: /consumes the marker/ }).click();
  await focusedPage.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="7,8"][data-instruction="2"]').waitFor();
  assert.equal(await focusedPage.locator('[data-diagram-row="2"] .token-chip.highlighted').innerText(), '2dec');
  assert.deepEqual(focusedErrors, []);
  await focusedCtx.close();
  // Original comparison remains intact with all 4 rows.
  await tab('checks');
  assert.equal(await page.locator('[data-verdict-row="4"]').count(), 1);
  await tab('compare');
  assert.equal(await baseline.locator('[data-baseline-status="compared"]').count(), 1);
  console.log('PASS: focused witness exports rows 1-2 (2 omitted), replays row 2 dec 7-8 fresh, and keeps original 4-row comparison intact');

  const lineagePattern = {
    width: '4',
    marker: '',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'inc 3sc', setup: 'uncounted' },
      { text: '3sc dec', setup: 'uncounted' },
      { text: '4sc', setup: 'uncounted' },
    ],
  };
  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  await json.fill(JSON.stringify(lineagePattern));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  await tab('audit');
  await page.locator('#lineage-row-select').selectOption('1');
  const lineageOutput = page.locator('#lineage-output-input');
  await lineageOutput.fill('6');
  await lineageOutput.press('Enter');
  assert.match(await page.locator('.lineage-notice').innerText(), /1 to 5/);
  assert.equal(await page.locator('#lineage-row-select').inputValue(), '1');
  assert.equal(await lineageOutput.getAttribute('max'), '5');
  assert.equal(await lineageOutput.inputValue(), '6');

  await page.locator('#lineage-row-select').selectOption('3');
  await lineageOutput.fill('1');
  await lineageOutput.press('Enter');
  const lineageResult = page.locator('[data-lineage-result]');
  await lineageResult.waitFor();
  assert.match(await lineageResult.innerText(), /traces back to foundation stitch 1/i);
  assert.match(await lineageResult.innerText(), /2 sources/);
  assert.match(await lineageResult.innerText(), /shared source \(2 paths\)/);
  assert.match(await lineageResult.innerText(), /Path to row 2 input #1 \(dec #4\)/);
  assert.match(await lineageResult.innerText(), /Path to row 2 input #2 \(dec #4\)/);
  assert.equal(await lineageResult.locator('[data-lineage-row="1"] .lineage-step-btn').count(), 1);
  // Single-row chart stage currently shows row 1 after load; verify row 1 shared inc has lineage-hit, then click row 2 step to inspect row 2.
  assert.equal(await page.locator('[data-diagram-row="1"] .fabric-cell.lineage-hit').count(), 1);
  const lineageStep = lineageResult.locator('[data-lineage-row="2"] .lineage-step-btn');
  await lineageStep.press('Enter');
  await page.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="1,2"]').waitFor();
  assert.equal(await lineageStep.evaluate(el => el === document.activeElement), true);
  await page.locator('[data-field="row-text"][data-index="1"]').fill('2sc');
  assert.equal(await page.locator('[data-lineage-result]').count(), 0);
  console.log('PASS: stitch lineage traces a decrease and shared increase to foundation stitch 1, and clears when invalidated');

  const maxPattern = {
    width: '200',
    marker: '',
    direction: 'ltr',
    confirmTurning: true,
    rows: Array.from({ length: 100 }, (_, i) => (
      i === 1
        ? { text: 'dec 197sc inc', edge: true, setup: 'uncounted' }
        : { text: '200sc', setup: 'uncounted' }
    )),
  };
  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  await json.fill(JSON.stringify(maxPattern));
  const loadStart = Date.now();
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  await tab('checks');
  await page.locator('[data-verdict-row="100"]').waitFor();
  const maxFinding = page.locator('.finding-btn[data-row="2"][data-positions="199,200"]');
  await maxFinding.waitFor();
  const loadMs = Date.now() - loadStart;
  assert.match(await page.locator('[data-verdict-row="2"]').innerText(), /200 output sts/);
  const editStart = Date.now();
  await rowText.fill('199sc');
  await page.locator('#verdicts-slot .stopped-banner').waitFor();
  assert.equal(await maxFinding.count(), 0);
  const editMs = Date.now() - editStart;
  const undoStart = Date.now();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await maxFinding.waitFor();
  const undoMs = Date.now() - undoStart;
  await maxFinding.click();
  await page.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="199,200"][data-instruction="1"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="2"] .token-chip.highlighted').innerText(), 'dec');
  console.log(`PASS: 100x200 max excerpt links row 2 dec at 199-200, stops on edit, and restores on undo (local load ${loadMs} ms, edit ${editMs} ms, undo ${undoMs} ms)`);

  await demo('judge-switch-2-7');
  const paddedExcerpt = {
    ...maxPattern,
    width: '8',
    rows: Array.from({ length: 34 }, () => ({ text: '8sc'.padEnd(4_000, ' '), setup: 'uncounted' })),
  };
  await page.getByRole('button', { name: 'Import / export JSON' }).click();
  await json.fill(JSON.stringify(paddedExcerpt));
  await page.getByRole('button', { name: 'Load JSON', exact: true }).click();
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  const oversizedWitnessDownload = baseline.getByRole('button', { name: 'Download witness case' });
  const oversizedDownloads = [];
  const recordDownload = download => oversizedDownloads.push(download.suggestedFilename());
  page.on('download', recordDownload);
  await oversizedWitnessDownload.click();
  assert.match(await baseline.innerText(), /Witness case exceeds the 256 KiB limit/);
  assert.equal(await oversizedWitnessDownload.evaluate(el => el === document.activeElement), true);
  assert.equal(await baseline.locator('[data-baseline-status="compared"]').count(), 1);
  assert.equal(oversizedDownloads.length, 0);
  page.off('download', recordDownload);
  console.log('PASS: oversized witness export leaves the draft and comparison available');

  await demo('judge-switch-2-7');
  await tab('checks');
  for (const [text, message] of [['', /at least one stitch operation/], ['dc', /unsupported/], ['201sc', /Repeat counts/], ['2 sc', /unsupported/]]) {
    await rowText.fill(text);
    assert.match(await page.locator('#verdicts-slot .stopped-banner').innerText(), message);
    assert.equal(await page.locator('[data-verdict-row="1"]').count(), 0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await demo('baseline-manual-edit');
  assert.equal(await page.locator('.workspace-grid').getAttribute('data-mobile-view'), 'inspect');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('[data-action="mobile-view"][data-view="edit"]').click();
  assert.equal(await page.locator('[data-field="row-text"][data-index="0"]').inputValue(), 'inc 3sc inc 3sc');
  await page.locator('[data-action="mobile-view"][data-view="compare"]').click();
  await page.locator('#baseline-slot').waitFor({ state: 'visible' });
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await page.locator('[data-action="mobile-view"][data-view="edit"]').click();
  await rowText.fill('sc inc 5sc inc');
  await page.locator('[data-action="mobile-view"][data-view="compare"]').click();
  const rulerScroll = baseline.locator('[data-ruler-scroll="2"]');
  const scrolled = await rulerScroll.evaluate(el => {
    el.scrollLeft = 60;
    return el.scrollLeft;
  });
  assert.ok(scrolled > 0);
  await assertRulerAlignment();
  await baseline.locator('.ruler-cell.ruler-loss[data-row="2"]').click();
  await page.locator('#chart-slot .chart-stage').waitFor({ state: 'visible' });
  const chartLoss = page.locator('#chart-slot .fabric-cell.highlighted[data-positions="7,8"]');
  assert.equal(await chartLoss.evaluate(el => el === document.activeElement), true);
  await page.locator('[data-action="mobile-view"][data-view="edit"]').click();
  await page.locator('[data-field="row-mirror"][data-index="1"]').uncheck();
  assert.match(await page.locator('#row-nav-list [data-index="1"]').innerText(), /LOSS/);
  await page.locator('[data-action="mobile-view"][data-view="inspect"]').click();
  await page.setViewportSize({ width: 320, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('[data-action="mobile-view"][data-view="edit"]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  // Phase C: Intent Test save/open, preview-before-load, explicit load, undo/redo, guided mismatch, invalid/unavailable preservation, async race, RTL, and 1440/390/320 layouts.
  await page.setViewportSize({ width: 1440, height: 900 });
  await demo('judge-switch-2-7');
  await tab('checks');
  const saveIntentBtn = page.locator('[data-action="save-intent-test"]');
  assert.equal(await saveIntentBtn.isDisabled(), true);
  await expInput.fill('2, 7');
  await expInput.press('Enter');
  await page.locator('[data-expected-inc-status="match"]').waitFor();
  assert.equal(await saveIntentBtn.isDisabled(), false);

  // Editing the draft input without re-submitting must disable saving a stale target.
  await expInput.fill('2, 6');
  assert.equal(await saveIntentBtn.isDisabled(), true);
  await expInput.fill('2, 7');
  assert.equal(await saveIntentBtn.isDisabled(), false);

  const [intentDownload] = await Promise.all([
    page.waitForEvent('download'),
    saveIntentBtn.click(),
  ]);
  const intentPath = await intentDownload.path();
  assert.ok(intentPath, 'Expected downloaded intent test file path');

  // Reopen in a fresh context with a zero-third-party-request guard, preview before load, explicit load, and single-step Undo/Redo.
  const intentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const intentPage = await intentCtx.newPage();
  const intentErrors = [];
  const intentExpectedOrigin = new URL(url).origin;
  const intentExternalOrigin = address => {
    const request = new URL(address);
    return ['http:', 'https:'].includes(request.protocol) && request.origin !== intentExpectedOrigin ? request.origin : null;
  };
  await intentCtx.route('**/*', route => intentExternalOrigin(route.request().url()) ? route.abort() : route.continue());
  intentCtx.on('request', request => {
    const origin = intentExternalOrigin(request.url());
    if (origin) intentErrors.push(`Unexpected browser request to ${origin}`);
  });
  intentCtx.on('requestfailed', request => intentErrors.push(`Failed browser request for ${new URL(request.url()).pathname}`));
  intentPage.on('pageerror', error => intentErrors.push(error.message));
  intentPage.on('console', message => {
    if (message.type() === 'error') intentErrors.push(message.text());
  });
  await intentPage.goto(url);
  await intentPage.locator('#example-select').selectOption('eight-stitch-rtl');
  const priorRowText = await intentPage.locator('[data-field="row-text"][data-index="0"]').inputValue();
  await intentPage.locator('#inspector-tab-compare').click();
  await intentPage.locator('#baseline-slot').getByRole('button', { name: 'Pin baseline' }).click();
  await intentPage.locator('#inspector-tab-checks').click();
  const priorTarget = intentPage.locator('#expected-inc-input');
  await priorTarget.fill('1, 8');
  await priorTarget.press('Enter');
  await intentPage.locator('[data-expected-inc-status="mismatch"]').waitFor();
  await intentPage.locator('input[data-field="intent-file"]').setInputFiles(intentPath);
  const matchPreview = intentPage.locator('[data-intent-preview="match"]');
  await matchPreview.waitFor();
  assert.match(await matchPreview.innerText(), /MATCH[\s\S]*Row 1[\s\S]*8 sts[\s\S]*2, 7/i);
  assert.equal(await matchPreview.locator('[data-action="confirm-load-intent"]').count(), 1);
  // Draft remains untouched until explicit Load.
  assert.equal(await intentPage.locator('[data-field="row-text"][data-index="0"]').inputValue(), priorRowText);
  await matchPreview.locator('[data-action="confirm-load-intent"]').click();
  await intentPage.locator('[data-expected-inc-status="match"]').waitFor();
  assert.equal(await intentPage.locator('[data-field="row-text"][data-index="0"]').inputValue(), 'sc inc 4sc inc sc');
  assert.equal(await intentPage.locator('[data-intent-preview]').count(), 0);
  // Pinned baseline was cleared on explicit load.
  await intentPage.locator('#inspector-tab-compare').click();
  await intentPage.locator('#baseline-slot').getByRole('button', { name: 'Pin baseline' }).waitFor();
  await intentPage.locator('#inspector-tab-checks').click();
  // Undo and Redo restore the pattern and its confirmed target together.
  await intentPage.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await intentPage.locator('[data-field="row-text"][data-index="0"]').inputValue(), priorRowText);
  await intentPage.locator('[data-expected-inc-status="mismatch"]').waitFor({ timeout: 3000 });
  assert.equal(await priorTarget.inputValue(), '1, 8');
  await intentPage.getByRole('button', { name: 'Redo', exact: true }).click();
  assert.equal(await intentPage.locator('[data-field="row-text"][data-index="0"]').inputValue(), 'sc inc 4sc inc sc');
  await intentPage.locator('[data-expected-inc-status="match"]').waitFor({ timeout: 3000 });
  assert.equal(await priorTarget.inputValue(), '2, 7');
  assert.deepEqual(intentErrors, []);
  await intentCtx.close();
  console.log('PASS: Intent Test download reopens in fresh context with preview-before-load, explicit load, baseline clear, and undo/redo');

  // Guided same-count mismatch action (Try 2, 7 -> 3, 6 mismatch).
  await page.locator('[data-action="load-mismatch-demo"]').click();
  assert.equal(await rowText.inputValue(), '2sc inc 2sc inc 2sc');
  await check(1, 'count', 'pass');
  await check(1, 'mirror', 'pass');
  await page.locator('[data-expected-inc-status="mismatch"]').waitFor();
  await page.locator('[data-action="select-cell"][data-row="1"][data-positions="3"].expected-chip-unexpected').click();
  await page.locator('[data-diagram-row="1"] .fabric-cell.highlighted[data-positions="3"][data-instruction="3"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="1"] .token-chip.highlighted').innerText(), 'inc');
  await page.locator('[data-action="select-missing-inc"][data-row="1"][data-position="2"]').click();
  await page.locator('[data-diagram-row="1"] .fabric-cell.missing-highlight[data-positions="2"]').waitFor();
  assert.equal(await page.locator('[data-diagram-row="1"] .token-chip.highlighted').count(), 0);
  console.log('PASS: guided same-count mismatch demo links ! #3 (inc) to written inc and ? #2 to physical stitch only');

  // Open invalid intent JSON, invalid UTF-8 bytes, and unavailable fixture while preserving edited draft + pinned baseline.
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await rowText.fill('sc inc 4sc inc sc');
  await tab('checks');
  const intentInput = page.locator('input[data-field="intent-file"]');

  await intentInput.setInputFiles({ name: 'bad-intent.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  const badPreview = page.locator('[data-intent-preview="error"]');
  await badPreview.waitFor();
  assert.equal(await badPreview.locator('[data-action="confirm-load-intent"]').count(), 0);
  await badPreview.locator('[data-action="cancel-load-intent"]').click();
  assert.equal(await page.locator('[data-intent-preview]').count(), 0);
  assert.equal(await intentInput.evaluate(el => el === document.activeElement), true);
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  assert.equal(await baseline.locator('[data-baseline-status="compared"]').count(), 1);

  await intentInput.setInputFiles({ name: 'bad-utf8.json', mimeType: 'application/json', buffer: Buffer.from([0xff, 0xfe]) });
  const utf8Preview = page.locator('[data-intent-preview="error"]');
  await utf8Preview.waitFor();
  assert.match(await utf8Preview.innerText(), /not valid UTF-8/i);
  assert.equal(await utf8Preview.locator('[data-action="confirm-load-intent"]').count(), 0);
  await utf8Preview.locator('[data-action="cancel-load-intent"]').click();
  assert.equal(await intentInput.evaluate(el => el === document.activeElement), true);

  const unavailableBytes = readFileSync(new URL('../examples/intent-test-unavailable-inc3.json', import.meta.url));
  await intentInput.setInputFiles({ name: 'intent-test-unavailable-inc3.json', mimeType: 'application/json', buffer: unavailableBytes });
  const unavailPreview = page.locator('[data-intent-preview="unavailable"]');
  await unavailPreview.waitFor();
  assert.match(await unavailPreview.innerText(), /inc3/i);
  assert.equal(await unavailPreview.locator('[data-action="confirm-load-intent"]').count(), 0);
  await unavailPreview.locator('[data-action="cancel-load-intent"]').click();
  assert.equal(await intentInput.evaluate(el => el === document.activeElement), true);
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  assert.equal(await baseline.locator('[data-baseline-status="compared"]').count(), 1);
  console.log('PASS: invalid JSON, invalid UTF-8 bytes, and unavailable intent test refuse Load and preserve draft/baseline + focus');

  // Deterministic delayed async race: File A delayed -> File B supersedes, then File A delayed -> draft edit supersedes.
  const validMatchRaw = readFileSync(new URL('../examples/intent-test-2-and-7.json', import.meta.url), 'utf8');
  await page.evaluate(() => {
    const orig = globalThis.File.prototype.arrayBuffer;
    globalThis.__origArrayBuffer = orig;
    globalThis.__delayedResolvers = [];
    globalThis.File.prototype.arrayBuffer = function patchedArrayBuffer() {
      if (this.name === 'delayed-a.json') {
        const self = this;
        return new globalThis.Promise(resolve => {
          globalThis.__delayedResolvers.push(() => orig.call(self).then(resolve));
        });
      }
      return orig.call(this);
    };
  });
  try {
    await intentInput.setInputFiles({ name: 'delayed-a.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
    await intentInput.setInputFiles({ name: 'fast-b.json', mimeType: 'application/json', buffer: Buffer.from(validMatchRaw) });
    await page.locator('[data-intent-preview="match"]').waitFor();
    assert.match(await page.locator('[data-intent-preview="match"]').innerText(), /fast-b\.json/);
    await page.evaluate(async () => {
      const fn = globalThis.__delayedResolvers.shift();
      if (fn) await fn();
    });
    assert.equal(await page.locator('[data-intent-preview="match"]').count(), 1);
    assert.match(await page.locator('[data-intent-preview="match"]').innerText(), /fast-b\.json/);
    await page.locator('[data-action="cancel-load-intent"]').click();

    await intentInput.setInputFiles({ name: 'delayed-a.json', mimeType: 'application/json', buffer: Buffer.from(validMatchRaw) });
    await rowText.fill('2sc inc 2sc inc 2sc');
    await page.evaluate(async () => {
      const fn = globalThis.__delayedResolvers.shift();
      if (fn) await fn();
    });
    assert.equal(await page.locator('[data-intent-preview]').count(), 0);
    assert.equal(await rowText.inputValue(), '2sc inc 2sc inc 2sc');

    const witnessPattern = JSON.parse(validMatchRaw).pattern;
    await tab('compare');
    await page.locator('input[data-field="witness-file"]').setInputFiles({
      name: 'delayed-a.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'pattern-witness-case', version: 1, baseline: witnessPattern, draft: witnessPattern })),
    });
    await tab('checks');
    await intentInput.setInputFiles({ name: 'newer-intent.json', mimeType: 'application/json', buffer: Buffer.from(validMatchRaw) });
    await page.locator('[data-intent-preview="match"]').waitFor();
    await page.evaluate(async () => {
      const finishWitnessRead = globalThis.__delayedResolvers.shift();
      if (!finishWitnessRead) throw new Error('Expected a delayed witness read');
      await finishWitnessRead();
    });
    assert.equal(await rowText.inputValue(), '2sc inc 2sc inc 2sc');
    assert.match(await page.locator('[data-intent-preview="match"]').innerText(), /newer-intent\.json/);
    await page.locator('[data-action="cancel-load-intent"]').click();
  } finally {
    await page.evaluate(() => {
      if (globalThis.__origArrayBuffer) {
        globalThis.File.prototype.arrayBuffer = globalThis.__origArrayBuffer;
        delete globalThis.__origArrayBuffer;
        delete globalThis.__delayedResolvers;
      }
    });
  }
  const legacyPattern = JSON.parse(validMatchRaw).pattern;
  await page.locator('[data-action="open-json"]').click();
  await page.locator('[data-field="json-file"]').setInputFiles({
    name: 'legacy-bom.json', mimeType: 'application/json',
    buffer: Buffer.concat([bom, Buffer.from(JSON.stringify(legacyPattern))]),
  });
  await page.locator('[data-action="close-json"]').waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  await intentInput.setInputFiles({
    name: 'intent-bom.json', mimeType: 'application/json',
    buffer: Buffer.concat([bom, Buffer.from(validMatchRaw)]),
  });
  await badPreview.waitFor();
  assert.match(await badPreview.innerText(), /UTF-8 BOM/);
  await badPreview.locator('[data-action="cancel-load-intent"]').click();
  console.log('PASS: stale imports are ignored across controls; legacy JSON loads with a BOM and Intent Test rejects it');

  // RTL [2, 6] intent test reopen -> matches physical [2, 6].
  const rtlIntent = {
    format: 'pattern-witness-intent-test',
    version: 1,
    pattern: {
      width: '8',
      marker: '4',
      direction: 'rtl',
      confirmTurning: true,
      rows: [{ text: '2sc inc 3sc inc sc', expected: '10', replacement: '', mirror: false, edge: false, edgeDec: false, singleEdge: 'none', setup: 'uncounted' }],
    },
    target: { row: 1, inputWidth: 8, increases: [2, 6] },
  };
  await intentInput.setInputFiles({ name: 'rtl-2-6.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rtlIntent)) });
  await page.locator('[data-intent-preview="match"] [data-action="confirm-load-intent"]').click();
  await page.locator('[data-expected-inc-status="match"]').waitFor();
  assert.equal(await page.locator('[data-observed-list]').innerText(), '2, 6');

  // Check 1440x900, 390x844, and 320x844 zero horizontal overflow while intent UI + preview is visible.
  await intentInput.setInputFiles({ name: 'rtl-2-6.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rtlIntent)) });
  await page.locator('[data-intent-preview="match"]').waitFor();
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
    await page.setViewportSize(vp);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      `Expected no horizontal overflow at ${vp.width}x${vp.height} with intent UI/preview visible`,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Phase D: Bounded alternative search, read-only preview, draft/baseline/undo invariance, mobile overflow, and 0-alternatives case.
  await demo('judge-switch-2-7');
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await tab('checks');
  const undoBtn = page.getByRole('button', { name: 'Undo', exact: true });
  const redoBtn = page.getByRole('button', { name: 'Redo', exact: true });
  const undoBefore = await undoBtn.isDisabled();
  const redoBefore = await redoBtn.isDisabled();

  const altSlot = page.locator('#alternatives-slot');
  await altSlot.locator('[data-action="find-alternatives"]').click();
  await altSlot.locator('[data-alternatives-status="ready"]').waitFor();
  assert.equal(await altSlot.locator('[data-action="select-alternative"]').count(), 3);
  for (const pos of ['1,8', '3,6', '4,5']) {
    assert.equal(await altSlot.locator(`[data-action="select-alternative"][data-positions="${pos}"]`).count(), 1);
  }
  await altSlot.locator('[data-action="select-alternative"][data-positions="3,6"]').click();
  await altSlot.locator('[data-alt-detail="3,6"]').waitFor();
  assert.match(await altSlot.locator('[data-alt-detail="3,6"]').innerText(), /Count: pass[\s\S]*Mirror: pass[\s\S]*2sc inc 2sc inc 2sc[\s\S]*#2, #7 → #3, #6/i);
  await page.locator('#chart-slot [data-alt-chart-preview="3,6"]').waitFor();
  assert.match(await page.locator('#chart-slot [data-alt-chart-preview="3,6"]').innerText(), /Read-only preview/);
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  assert.equal(await undoBtn.isDisabled(), undoBefore);
  assert.equal(await redoBtn.isDisabled(), redoBefore);
  await tab('compare');
  assert.match(await baseline.innerText(), /draft matches the pinned baseline/i);
  await tab('checks');

  for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 844 }]) {
    await page.setViewportSize(vp);
    const inspectBtn = page.locator('[data-action="mobile-view"][data-view="inspect"]');
    if (await inspectBtn.getAttribute('aria-pressed') !== 'true') await inspectBtn.click();
    await page.locator('#chart-slot [data-alt-chart-preview="3,6"]').waitFor({ state: 'visible' });
    await altSlot.locator('[data-alt-detail="3,6"]').waitFor({ state: 'visible' });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      `Expected no horizontal overflow at ${vp.width}x${vp.height} with alternatives preview open`,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await altSlot.locator('[data-action="close-alternatives"]').click();
  assert.equal(await altSlot.locator('[data-alt-detail]').count(), 0);
  assert.equal(await page.locator('#chart-slot [data-alt-chart-preview]').count(), 0);

  await rowText.fill('inc 6sc inc');
  await page.locator('[data-field="row-edge"][data-index="0"]').check();
  await check(1, 'mirror', 'pass');
  await check(1, 'edge', 'pass');
  await altSlot.locator('[data-action="find-alternatives"]').click();
  await altSlot.locator('[data-alternatives-status="empty"]').waitFor();
  assert.match(await altSlot.locator('[data-alternatives-status="empty"]').innerText(), /0 alternatives/i);

  // Next Release Phase B: Replay passing alternatives on reviewed two-row fixture, inspect candidate Row 2 dec 8-9, export v1 witness, verify fresh browser + CLI exit 1.
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  await page.locator('#example-select').selectOption('two-row-alt-marker-loss');
  await tab('compare');
  await baseline.getByRole('button', { name: 'Pin baseline' }).click();
  await tab('checks');
  const twoRowUndoBefore = await undoBtn.isDisabled();
  const twoRowRedoBefore = await redoBtn.isDisabled();
  await altSlot.locator('[data-action="find-alternatives"]').click();
  await altSlot.locator('[data-action="replay-alternatives"]').click();
  assert.match(await altSlot.locator('[data-action="select-alternative"][data-positions="1,8"]').innerText(), /No new regression/i);
  assert.match(await altSlot.locator('[data-action="select-alternative"][data-positions="3,6"]').innerText(), /Marker consumed/i);
  assert.match(await altSlot.locator('[data-action="select-alternative"][data-positions="4,5"]').innerText(), /Marker consumed/i);
  await altSlot.locator('[data-action="select-alternative"][data-positions="3,6"]').click();
  assert.match(await altSlot.locator('[data-alt-replay-status="regression"]').innerText(), /Row counts:\s*10, 9[\s\S]*origin:\s*foundation gap 6[\s\S]*Gap 7 → 8/i);
  await page.setViewportSize({ width: 320, height: 844 });
  const inspectAlt = altSlot.locator('[data-action="inspect-alt-consequence"]');
  await inspectAlt.press('Enter');
  const candDownstream = page.locator('#chart-slot [data-alt-downstream-row="2"]');
  await assertRevealedInStrip(candDownstream.locator('.fabric-cell.highlighted[data-positions="8,9"]'));
  assert.equal(await inspectAlt.evaluate(el => el === document.activeElement), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.match(await candDownstream.innerText(), /token dec \(instr #2\), physical 8–9/i);
  // Clicking inside the read-only candidate downstream chart must not mutate the editor or active row.
  await candDownstream.locator('.fabric-cell[data-positions="8,9"]').click();
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  assert.equal(await undoBtn.isDisabled(), twoRowUndoBefore);
  assert.equal(await redoBtn.isDisabled(), twoRowRedoBefore);
  const [altWitnessDownload] = await Promise.all([
    page.waitForEvent('download'),
    altSlot.locator('[data-action="download-alt-witness"]').click(),
  ]);
  const altWitnessPath = await altWitnessDownload.path();
  assert.ok(altWitnessPath, 'Expected downloaded alternative replay witness path');
  const altCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const altPage = await altCtx.newPage();
  const altErrors = [];
  const altOrigin = new URL(url).origin;
  const altExternal = address => {
    const req = new URL(address);
    return ['http:', 'https:'].includes(req.protocol) && req.origin !== altOrigin ? req.origin : null;
  };
  await altCtx.route('**/*', route => altExternal(route.request().url()) ? route.abort() : route.continue());
  altPage.on('pageerror', e => altErrors.push(e.message));
  altPage.on('console', m => { if (m.type() === 'error') altErrors.push(m.text()); });
  await altPage.goto(url);
  await altPage.locator('#inspector-tab-compare').click();
  await altPage.locator('#baseline-slot input[data-field="witness-file"]').setInputFiles(altWitnessPath);
  await altPage.locator('#baseline-slot [data-baseline-status="compared"]').waitFor();
  assert.match(await altPage.locator('#baseline-slot').innerText(), /All output counts match the baseline[\s\S]*First new consequence in row 2/i);
  await altPage.locator('#baseline-slot').getByRole('button', { name: /consumes the marker/ }).click();
  await altPage.locator('[data-diagram-row="2"] .fabric-cell.highlighted[data-positions="8,9"][data-instruction="2"]').waitFor();
  assert.deepEqual(altErrors, []);
  await altCtx.close();
  const cliScript = fileURLToPath(new URL('./check.mjs', import.meta.url));
  const cliAltRes = spawnSync(process.execPath, [cliScript, altWitnessPath, '--witness'], { encoding: 'utf8' });
  assert.equal(cliAltRes.status, 1, `Expected witness CLI exit 1, got ${cliAltRes.status}: ${cliAltRes.stderr}`);
  assert.match(cliAltRes.stdout, /physical 8-9/i);
  await tab('compare');
  assert.match(await baseline.innerText(), /draft matches the pinned baseline/i);
  await tab('checks');
  await altSlot.locator('[data-action="close-alternatives"]').click();
  console.log('PASS: alternative replay verifies 2-row fixture ([1,8] clean; [3,6] & [4,5] lose gap 6 at Row 2 dec 8-9), witness reopens fresh & CLI exits 1');

  // Next Release Phase C: Opt-in 30-second judge challenge (keyboard flow, dynamic outcomes, 320px overflow, timed automated run).
  await demo('judge-switch-2-7');
  const chStart = Date.now();
  await page.locator('[data-action="open-challenge"]').press('Enter');
  const chPanel = page.locator('#marker-challenge-panel');
  await chPanel.waitFor();
  await chPanel.locator('input[data-field="challenge-pred"][data-pair="3,6"]').check();
  await chPanel.locator('input[data-field="challenge-pred"][data-pair="4,5"]').check();
  await chPanel.locator('[data-action="challenge-reveal"]').press('Enter');
  assert.match(await chPanel.locator('[data-challenge-outcome="1,8"]').innerText(), /No new regression/i);
  assert.match(await chPanel.locator('[data-challenge-outcome="3,6"]').innerText(), /Marker consumed[\s\S]*gap 7 → 8/i);
  assert.match(await chPanel.locator('[data-challenge-outcome="4,5"]').innerText(), /Marker consumed[\s\S]*gap 7 → 8/i);
  await chPanel.locator('[data-challenge-outcome="3,6"] [data-action="challenge-inspect-pair"]').press('Enter');
  await page.locator('#chart-slot [data-alt-downstream-row="2"]').waitFor();
  // Unrelated draft was NOT replaced by opening or revealing the challenge.
  assert.equal(await rowText.inputValue(), 'sc inc 4sc inc sc');
  const chMs = Date.now() - chStart;
  await page.setViewportSize({ width: 320, height: 844 });
  const inspectChallenge = chPanel.locator('[data-challenge-outcome="3,6"] [data-action="challenge-inspect-pair"]');
  await inspectChallenge.press('Enter');
  await assertRevealedInStrip(page.locator('#chart-slot [data-alt-downstream-row="2"] .fabric-cell.highlighted[data-positions="8,9"]'));
  assert.equal(await inspectChallenge.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Challenge panel should fit 320px');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await rowText.fill('dc');
  await chPanel.locator('[data-challenge-outcome="3,6"] [data-action="challenge-inspect-pair"]').click();
  const challengeEvidence = page.locator('#chart-slot [data-alt-downstream-row="2"]');
  assert.match(await challengeEvidence.innerText({ timeout: 3000 }), /token dec \(instr #2\), physical 8–9/i);
  assert.equal(await rowText.inputValue(), 'dc');
  await rowText.fill('sc inc 4sc inc sc');
  await chPanel.locator('[data-action="close-challenge"]').click();
  console.log(`PASS: opt-in 30s judge challenge computes live outcomes, preserves draft, fits 320px (automated run ${chMs} ms)`);

  // Next Release Phase D: Portable multi-row Intent Test v2 open/load/row nav/Undo/Redo/Save all targets/reconfirm.
  const v2Path = fileURLToPath(new URL('../examples/intent-test-v2-multi-row.json', import.meta.url));
  const partiallyUnavailableV2 = JSON.parse(readFileSync(v2Path, 'utf8'));
  partiallyUnavailableV2.targets[1].inputWidth = 11;
  await tab('checks');
  await intentInput.setInputFiles({
    name: 'wrong-width-v2.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(partiallyUnavailableV2)),
  });
  const mixedPreview = page.locator('[data-intent-preview="unavailable"][data-intent-version="2"]');
  await mixedPreview.waitFor();
  assert.equal(await mixedPreview.locator('[data-preview-target-row="1"][data-preview-target-status="match"]').count(), 1);
  assert.equal(await mixedPreview.locator('[data-preview-target-row="2"][data-preview-target-status="unavailable"]').count(), 1);
  assert.equal(await mixedPreview.locator('[data-action="confirm-load-intent"]').count(), 0);
  await mixedPreview.locator('[data-action="cancel-load-intent"]').click();
  await intentInput.setInputFiles(v2Path);
  const v2Preview = page.locator('[data-intent-preview="match"][data-intent-version="2"]');
  await v2Preview.waitFor();
  assert.match(await v2Preview.innerText(), /Row 1[\s\S]*Match[\s\S]*Row 2[\s\S]*Match/i);
  await v2Preview.locator('[data-action="confirm-load-intent"]').click();
  await page.locator('[data-expected-inc-status="match"]').waitFor();
  const saveAllBtn = page.locator('[data-action="save-all-intent-tests"]');
  assert.equal(await saveAllBtn.isDisabled(), false);
  assert.match(await saveAllBtn.innerText(), /R1, R2/);
  await selectRow(1);
  assert.equal(await page.locator('[data-observed-list]').innerText(), '3, 8');
  await undoBtn.click();
  assert.equal(await page.locator('#row-nav-list [data-action="select-row"]').count(), 1);
  await redoBtn.click();
  assert.equal(await page.locator('#row-nav-list [data-action="select-row"]').count(), 2);
  await page.locator('[data-field="width"]').fill('9');
  await page.locator('[data-multi-save-warning]').waitFor();
  assert.equal(await saveAllBtn.isDisabled(), true);
  const v2WithExtraRow = JSON.parse(readFileSync(v2Path, 'utf8'));
  v2WithExtraRow.pattern.rows.push({ text: '12sc', expected: '12', replacement: '', mirror: false, edge: false, setup: 'uncounted' });
  await intentInput.setInputFiles({
    name: 'third-row.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v2WithExtraRow)),
  });
  await v2Preview.locator('[data-action="confirm-load-intent"]').click();
  await selectRow(2);
  assert.equal(await saveAllBtn.isDisabled(), false);
  await expInput.fill('99');
  assert.equal(await saveAllBtn.isDisabled(), true);
  await expInput.press('Enter');
  assert.match(await page.locator('[data-multi-save-warning]').innerText(), /Row 3/);
  assert.equal(await saveAllBtn.isDisabled(), true);
  await expInput.fill('1');
  assert.equal(await saveAllBtn.isDisabled(), true);
  await expInput.press('Enter');
  assert.equal(await saveAllBtn.isDisabled(), false);
  assert.match(await saveAllBtn.innerText(), /R1, R2, R3/);
  console.log('PASS: v2 preview refuses unavailable targets, Undo/Redo restores intent, and Save all requires every entered target to be confirmed');

  assert.deepEqual(errors, []);
  console.log(`PASS: invalid inputs, mobile Inspect/Edit/Compare (390px & 320px), Phase C intent flows, Phase D alternatives, replay, challenge, v2 intent, and subpath hosting in Chromium ${browser.version()}`);
} finally {
  await browser?.close();
  server.httpServer.close();
  await once(server.httpServer, 'close');
}
