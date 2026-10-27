// Loads the bundled webview in headless Chromium with a fake VS Code API and
// checks markdown round-tripping and the toolbar. Run `npm run build` first.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'test-results');
mkdirSync(outDir, { recursive: true });

const html = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="${pathToFileURL(join(root, 'dist/webview.css'))}">
<script>
  window.sent = [];
  window.acquireVsCodeApi = () => ({ postMessage: (m) => window.sent.push(m) });
</script></head><body>
<div id="toolbar"></div><div id="editor"></div>
<script src="${pathToFileURL(join(root, 'dist/webview.js'))}"></script>
</body></html>`;
const page_ = join(outDir, 'harness.html');
writeFileSync(page_, html);

const sample = `# VsMarkdown

Some **bold**, *italic*, <u>underlined</u> and ~~struck~~ text with \`code\`.

## Lists

- one
- two

1. first
2. second

- [ ] todo
- [x] done

> A quote

\`\`\`js
console.log('hi');
\`\`\`

---

[A link](https://example.com)
`;

const executablePath = ['/opt/pw-browsers/chromium-1243/chrome-linux/chrome', '/opt/pw-browsers/chromium']
  .find((p) => existsSync(p));
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e));
await page.goto(pathToFileURL(page_).href);

const md = () => page.evaluate(() => window.__vsmarkdown.getMarkdown());
const lastEdit = () => page.evaluate(() => window.sent.filter((m) => m.type === 'edit').at(-1)?.text);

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

await test('sends ready on load', async () => {
  assert.deepEqual(await page.evaluate(() => window.sent[0]), { type: 'ready' });
});

await page.evaluate((text) => window.postMessage({ type: 'update', text }, '*'), sample);
await page.waitForFunction(() => document.querySelector('#editor h1'));

await test('renders markdown as rich text', async () => {
  assert.equal(await page.textContent('#editor h1'), 'VsMarkdown');
  assert.equal(await page.textContent('#editor u'), 'underlined');
  assert.equal(await page.locator('#editor ul[data-type="taskList"] li').count(), 2);
});

await test('loading a document does not produce an edit', async () => {
  await page.waitForTimeout(400);
  assert.equal(await lastEdit(), undefined);
});

await test('round-trips the sample markdown unchanged', async () => {
  assert.equal((await md()).trim(), sample.trim());
});

await page.screenshot({ path: join(outDir, 'editor.png') });

await test('heading dropdown changes block level', async () => {
  await page.click('#editor p');
  await page.keyboard.press('Home');
  await page.selectOption('#toolbar select', '3');
  await page.waitForTimeout(300);
  assert.match(await lastEdit(), /^### Some \*\*bold\*\*/m);
  assert.equal(await page.inputValue('#toolbar select'), '3');
  await page.selectOption('#toolbar select', '0');
});

await test('bold / italic / underline buttons wrap the selection', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('hello world', { emitUpdate: false });
    editor.commands.setTextSelection({ from: 7, to: 12 });
  });
  await page.click('button[title^="Bold"]');
  assert.equal((await md()).trim(), 'hello **world**');
  assert.equal(await page.getAttribute('button[title^="Bold"]', 'aria-pressed'), 'true');
  await page.click('button[title^="Italic"]');
  await page.click('button[title^="Underline"]');
  assert.equal((await md()).trim(), 'hello ***<u>world</u>***');
});

await test('typing sends a debounced edit with a trailing newline', async () => {
  await page.evaluate(() => window.__vsmarkdown.editor.commands.setContent('', { emitUpdate: false }));
  await page.click('#editor .ProseMirror');
  await page.keyboard.type('# Title');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- item');
  await page.waitForTimeout(400);
  assert.equal(await lastEdit(), '# Title\n\n- item\n');
});

await test('links can be added from the toolbar', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('see docs', { emitUpdate: false });
    editor.commands.setTextSelection({ from: 5, to: 9 });
  });
  await page.click('button[title^="Link"]');
  await page.fill('.link-form input', 'https://example.com/docs');
  await page.press('.link-form input', 'Enter');
  assert.equal((await md()).trim(), 'see [docs](https://example.com/docs)');
  await page.waitForTimeout(400);
});

await test('collapsible sections round-trip as <details>', async () => {
  const text = '<details>\n<summary>More info</summary>\n\nHidden **text**\n\n- a\n- b\n\n</details>\n\n<details open>\n<summary>Open</summary>\n\nShown\n\n</details>';
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }), text);
  assert.equal((await md()).trim(), text);
  assert.equal(await page.textContent('#editor summary >> nth=0'), 'More info');
  assert.equal(await page.isVisible('#editor [data-type="detailsContent"] >> nth=0'), false);
  assert.equal(await page.isVisible('#editor [data-type="detailsContent"] >> nth=1'), true);
});

await test('the toggle button expands a section and saves it as open', async () => {
  await page.click('#editor .details > button >> nth=0');
  assert.equal(await page.isVisible('#editor [data-type="detailsContent"] >> nth=0'), true);
  assert.match(await md(), /^<details open>\n<summary>More info<\/summary>/);
});

await test('the Section button wraps the current block in a collapsible section', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('Some notes', { emitUpdate: false });
    editor.commands.setTextSelection(3);
  });
  await page.click('button[title="Collapsible section"]');
  assert.equal(await page.getAttribute('button[title="Collapsible section"]', 'aria-pressed'), 'true');
  assert.match(await md(), /^<details open>\n<summary><\/summary>\n\nSome notes\n\n<\/details>/);
  assert.equal(await page.isVisible('#editor >> text=Some notes'), true);
  await page.click('button[title="Collapsible section"]');
  assert.equal((await md()).trim(), 'Some notes');
  await page.waitForTimeout(400);
});

await test('external updates replace content without echoing an edit', async () => {
  const before = await page.evaluate(() => window.sent.length);
  await page.evaluate(() => window.postMessage({ type: 'update', text: '# Changed elsewhere\n' }, '*'));
  await page.waitForTimeout(400);
  assert.equal(await page.textContent('#editor h1'), 'Changed elsewhere');
  assert.equal(await page.evaluate(() => window.sent.length), before);
});

await test('no page errors', async () => {
  assert.deepEqual(errors.map(String), []);
});

await browser.close();
if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nall tests passed');
