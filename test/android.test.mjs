// Loads the Android app's editor page in headless Chromium with a fake
// VsMarkdownAndroid bridge, at phone size. Run `npm run build:android-web` first.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'android/app/build/generated/editorAssets/editor');
const outDir = join(root, 'test-results');
mkdirSync(outDir, { recursive: true });

// Served over http, like the app's WebViewAssetLoader, so the page's CSP applies.
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((req, res) => {
  const file = join(assets, new URL(req.url, 'http://x').pathname);
  if (!file.startsWith(assets) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

const sample = `# Shopping

Some **bold**, *italic*, <u>underlined</u> and ~~struck~~ text with \`code\`.

- [ ] milk
- [x] eggs

> A quote

[A link](https://example.com)
`;

const executablePath = ['/opt/pw-browsers/chromium-1243/chrome-linux/chrome', '/opt/pw-browsers/chromium']
  .find((p) => existsSync(p));
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => {
  window.calls = [];
  window.VsMarkdownAndroid = {
    onReady: () => window.calls.push(['ready']),
    onChange: (markdown, dirty) => window.calls.push(['change', markdown, dirty]),
    openLink: (href) => window.calls.push(['openLink', href]),
  };
});
await page.goto(url);

const lastChange = () => page.evaluate(() => window.calls.filter((c) => c[0] === 'change').at(-1));
const load = (text, keepDirty) => page.evaluate(([t, k]) => window.vsmarkdown.load(t, k), [text, keepDirty]);

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}\n${e.message}`);
  }
}

await test('calls onReady once the editor is up', async () => {
  assert.deepEqual(await page.evaluate(() => window.calls[0]), ['ready']);
});

await test('load renders the document and reports it as saved', async () => {
  await load(sample);
  assert.equal(await page.textContent('#editor h1'), 'Shopping');
  assert.deepEqual(await lastChange(), ['change', sample, false]);
});

await page.screenshot({ path: join(outDir, 'android-editor.png') });

await test('the toolbar stays one row on a phone', async () => {
  const height = await page.evaluate(() => document.getElementById('toolbar').getBoundingClientRect().height);
  assert.ok(height < 70, `toolbar is ${height}px tall`);
});

await test('typing reports the document as dirty', async () => {
  await page.click('#editor h1');
  await page.keyboard.press('End');
  await page.keyboard.type(' list');
  await page.waitForTimeout(400);
  const [, markdown, dirty] = await lastChange();
  assert.match(markdown, /^# Shopping list\n/);
  assert.equal(dirty, true);
});

await test('markSaved clears dirty', async () => {
  await page.evaluate(() => window.vsmarkdown.markSaved(window.vsmarkdown.getMarkdown()));
  assert.equal((await lastChange())[2], false);
});

await test('undo cannot step back into a previously loaded document', async () => {
  await load('# Second\n');
  await page.click('#editor h1');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#editor h1'), 'Second');
});

await test('a restored draft with keepDirty stays dirty', async () => {
  await load('draft\n', true);
  assert.deepEqual(await lastChange(), ['change', 'draft\n', true]);
});

await test('the link form can open the link through the app', async () => {
  await load('[docs](https://example.com/docs)\n');
  await page.click('#editor a');
  await page.click('button[title^="Link"]');
  await page.click('.link-form button[title="Open link"]');
  assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), ['openLink', 'https://example.com/docs']);
});

await test('tables can be inserted and edited on a phone', async () => {
  await load('Groceries\n');
  await page.tap('#editor p');
  await page.keyboard.press('End');
  await page.tap('button[title="Insert table"]');
  await page.keyboard.type('Item');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Qty');
  const controls = await page.locator('.table-controls').boundingBox();
  assert.ok(controls && controls.x > -1 && controls.x < 100, `table controls at x=${controls?.x}, width ${controls?.width}`);
  await page.tap('button[title="Delete column"]');
  await page.tap('#editor td >> nth=0');
  await page.tap('button[title="Delete row"]');
  await page.waitForTimeout(400);
  const [, markdown] = await lastChange();
  assert.equal(markdown, 'Groceries\n\n| Item |  |\n| --- | --- |\n|  |  |\n');
  await page.screenshot({ path: join(outDir, 'android-table.png') });
});

await test('text color can be picked by tapping on a phone', async () => {
  await load('Make this red\n');
  await page.evaluate(() => {
    // Select "red" the way a long-press would.
    const text = document.querySelector('#editor p').firstChild;
    const range = document.createRange();
    range.setStart(text, 10);
    range.setEnd(text, 13);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await page.waitForTimeout(100);
  await page.tap('button[title="Text color"]');
  const palette = await page.locator('.color-palette').boundingBox();
  // The toolbar is one scrolling row; the palette is scrolled to the start of the screen.
  assert.ok(palette && palette.x >= 0 && palette.x < 100, `palette at x=${palette?.x}, width ${palette?.width}`);
  const swatch = await page.locator('.color-swatch[title="Red"]').boundingBox();
  assert.ok(swatch.width >= 34 && swatch.height >= 34, `swatch is ${swatch.width}x${swatch.height}`);
  await page.screenshot({ path: join(outDir, 'android-color.png') });
  await page.tap('.color-swatch[title="Red"]');
  await page.waitForTimeout(400);
  const [, markdown, dirty] = await lastChange();
  assert.equal(markdown, 'Make this <span style="color: #e03131">red</span>\n');
  assert.equal(dirty, true);
});

await test('a wide table scrolls inside the page instead of widening it', async () => {
  const cells = Array.from({ length: 8 }, (_, i) => `Column ${i + 1}`);
  await load(`| ${cells.join(' | ')} |\n| ${cells.map(() => '---').join(' | ')} |\n| ${cells.map(() => 'x').join(' | ')} |\n`);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= 390, `page is ${width}px wide`);
});

await test('print layout (PDF export) hides the toolbar and expands sections', async () => {
  await load(sample + '\n<details>\n<summary>Details</summary>\n\nCollapsed text\n\n</details>\n');
  assert.equal(await page.isVisible('text=Collapsed text'), false);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.isVisible('#toolbar'), false);
  assert.equal(await page.isVisible('text=Collapsed text'), true);
  await page.pdf({ path: join(outDir, 'android-export.pdf') });
  await page.emulateMedia({ media: 'screen' });
});

await test('dark mode uses dark colors', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(bg, 'rgb(13, 17, 23)');
  await page.screenshot({ path: join(outDir, 'android-editor-dark.png') });
});

await test('mermaid diagrams render under the page\'s content security policy', async () => {
  await load('# Plan\n\n```mermaid\nsequenceDiagram\n  Me->>Phone: Tap\n  Phone-->>Me: Diagram\n```\n');
  await page.waitForSelector('#editor .mermaid-diagram svg', { timeout: 15000 });
  assert.match(await page.textContent('#editor .mermaid-diagram'), /Tap/);
  // Tapping the diagram opens its source for editing.
  await page.tap('#editor .mermaid-diagram');
  await page.waitForSelector('#editor pre.mermaid-source.is-editing');
  await page.screenshot({ path: join(outDir, 'android-mermaid.png') });
  assert.equal((await lastChange())[2], false);
});

await test('a table of contents can be added from the toolbar', async () => {
  await load('# Notes\n\n## Monday\n\n## Tuesday\n');
  await page.evaluate(() => window.vsmarkdown.editor.commands.setTextSelection(8));
  await page.locator('button[title="Table of contents"]').scrollIntoViewIfNeeded();
  await page.tap('button[title="Table of contents"]');
  await page.waitForTimeout(400);
  const [, markdown, dirty] = await lastChange();
  assert.equal(markdown, '# Notes\n\n<!-- toc -->\n- [Notes](#notes)\n  - [Monday](#monday)\n  - [Tuesday](#tuesday)\n<!-- tocstop -->\n\n## Monday\n\n## Tuesday\n');
  assert.equal(dirty, true);
  await page.screenshot({ path: join(outDir, 'android-toc.png') });
});

await test('no page errors', async () => {
  assert.deepEqual(errors.map(String), []);
});

await browser.close();
server.close();
if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nall tests passed');
