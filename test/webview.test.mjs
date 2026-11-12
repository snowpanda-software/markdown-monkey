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
  // The editor picks up a click's selection asynchronously.
  await page.waitForFunction(() => window.__vsmarkdown.editor.state.selection.$from.parent.type.name === 'paragraph');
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

await test('the color palette colors the selection, saved as an inline span', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('hello world', { emitUpdate: false });
    editor.commands.setTextSelection({ from: 7, to: 12 });
  });
  assert.equal(await page.isVisible('.color-palette'), false);
  await page.click('button[title="Text color"]');
  assert.equal(await page.isVisible('.color-palette'), true);
  await page.click('.color-swatch[title="Red"]');
  assert.equal(await page.isVisible('.color-palette'), false);
  assert.equal((await md()).trim(), 'hello <span style="color: #e03131">world</span>');
  assert.equal(await page.getAttribute('#editor span', 'style'), 'color: rgb(224, 49, 49);');
  await page.click('button[title="Text color"]');
  assert.match(await page.getAttribute('.color-swatch[title="Red"]', 'class'), /is-active/);
  await page.click('.color-swatch[title="Blue"]');
  assert.equal((await md()).trim(), 'hello <span style="color: #1971c2">world</span>');
  await page.click('button[title="Text color"]');
  await page.click('button[title="Default color"]');
  assert.equal((await md()).trim(), 'hello world');
});

await test('the custom color picker applies any color', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('hello world', { emitUpdate: false });
    editor.commands.setTextSelection({ from: 1, to: 6 });
  });
  await page.click('button[title="Text color"]');
  await page.locator('.color-custom').evaluate((el) => {
    el.value = '#123abc';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal((await md()).trim(), '<span style="color: #123abc">hello</span> world');
});

await test('colored text round-trips, combined with other marks', async () => {
  const text = 'A <span style="color: #2f9e44">green **bold** bit</span> and <span style="color: #9c36b5"><u>purple</u></span>.';
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }), text);
  assert.equal(await page.textContent('#editor span >> nth=0'), 'green bold bit');
  assert.equal((await md()).trim(), text);
  // Other spellings of a color are saved as #rrggbb; other styles are dropped.
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }),
    '<span style="color: rgb(255, 0, 0); font-size: 30px">x</span> <span style="color:#0F0">y</span> <span style="font-family: serif">z</span>');
  assert.equal((await md()).trim(), '<span style="color: #ff0000">x</span> <span style="color: #00ff00">y</span> z');
  await page.waitForTimeout(400);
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
  // The section's content is revealed on the next tick.
  await page.waitForSelector('#editor >> text=Some notes', { state: 'visible', timeout: 2000 });
  await page.click('button[title="Collapsible section"]');
  assert.equal((await md()).trim(), 'Some notes');
  await page.waitForTimeout(400);
});

await test('GFM tables round-trip with alignment, inline marks and escaped pipes', async () => {
  const text = '| Item | Qty | Note |\n| :--- | ---: | :---: |\n| **Milk** | 2 | a \\| b |\n| `x\\|y` |  | line<br>two |';
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }), text);
  assert.equal(await page.locator('#editor table th').count(), 3);
  assert.equal(await page.textContent('#editor table td >> nth=2'), 'a | b');
  assert.equal(await page.getAttribute('#editor table td >> nth=1', 'style'), 'text-align: right;');
  assert.equal((await md()).trim(), text);
});

await test('a table with merged cells is kept as HTML', async () => {
  const text = '<table><tbody><tr><th colspan="2"><p>A</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>';
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }), text);
  assert.equal((await md()).trim(), text);
});

await test('the Table button inserts a 3x3 table with a header row', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('Before', { emitUpdate: false });
    editor.commands.setTextSelection(7);
  });
  assert.equal(await page.isVisible('.table-controls'), false);
  await page.click('button[title="Insert table"]');
  assert.equal(await page.isVisible('.table-controls'), true);
  await page.keyboard.type('Name');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Qty');
  assert.equal((await md()).trim(), 'Before\n\n| Name | Qty |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |');
});

await test('rows and columns can be added and removed from the toolbar', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('| A | B |\n| --- | --- |\n| 1 | 2 |', { emitUpdate: false });
  });
  await page.click('#editor td >> nth=0');
  await page.click('button[title="Add row below"]');
  await page.click('button[title="Add column right"]');
  assert.equal((await md()).trim(), '| A |  | B |\n| --- | --- | --- |\n| 1 |  | 2 |\n|  |  |  |');
  await page.click('button[title="Delete row"]');
  await page.click('button[title="Delete column"]');
  assert.equal((await md()).trim(), '|  | B |\n| --- | --- |\n|  |  |');
  await page.click('#editor td >> nth=0');
  await page.click('button[title="Add row above"]');
  await page.click('button[title="Add column left"]');
  assert.equal((await md()).trim(), '|  |  | B |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |');
  await page.click('button[title="Delete table"]');
  assert.equal(await page.locator('#editor table').count(), 0);
  assert.equal(await page.isVisible('.table-controls'), false);
  // Let the debounced edit go out, and keep the next click from counting as a double click.
  await page.waitForTimeout(600);
});

await test('Enter in a cell adds a line break, saved as <br>', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('| A |\n| --- |\n| one |', { emitUpdate: false });
  });
  await page.click('#editor td');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  assert.equal((await md()).trim(), '| A |\n| --- |\n| one<br>two |');
  await page.waitForTimeout(400);
});

await test('mermaid blocks round-trip and render as diagrams', async () => {
  const text = '# Flow\n\n```mermaid\nflowchart LR\n  A[One] --> B[Two]\n```\n\nAfter';
  await page.evaluate((t) => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent(t, { emitUpdate: false });
    editor.commands.setTextSelection(1);
  }, text);
  assert.equal((await md()).trim(), text);
  await page.waitForSelector('#editor .mermaid-diagram svg', { timeout: 15000 });
  assert.match(await page.textContent('#editor .mermaid-diagram'), /One/);
  // The source is hidden until the cursor is in it.
  assert.equal(await page.isVisible('#editor pre.mermaid-source'), false);
});

await test('clicking a diagram edits its source with a live preview', async () => {
  await page.click('#editor .mermaid-diagram');
  assert.equal(await page.isVisible('#editor pre.mermaid-source'), true);
  // No nesting a diagram inside a diagram's source.
  assert.equal(await page.isDisabled('button[title="Insert Mermaid diagram"]'), true);
  await page.keyboard.type('\n  B --> C[Three]');
  await page.waitForFunction(() => document.querySelector('#editor .mermaid-diagram svg')?.textContent.includes('Three'), null, { timeout: 15000 });
  assert.equal((await md()).trim(), '# Flow\n\n```mermaid\nflowchart LR\n  A[One] --> B[Two]\n  B --> C[Three]\n```\n\nAfter');
  // Mermaid labels are HTML paragraphs too, so pick the document's own.
  await page.click('#editor .ProseMirror > p');
  // The editor picks up a click's selection asynchronously.
  await page.waitForFunction(() => !document.querySelector('#editor pre.is-editing'));
  assert.equal(await page.isVisible('#editor pre.mermaid-source'), false);
  await page.waitForTimeout(400);
});

await test('invalid mermaid shows an error instead of a diagram', async () => {
  await page.evaluate(() => window.__vsmarkdown.editor.commands.setContent('```mermaid\nflowchart LR\n  A --> \n```', { emitUpdate: false }));
  await page.waitForSelector('#editor .mermaid-error', { timeout: 15000 });
  assert.match(await page.textContent('#editor .mermaid-error'), /Diagram error/);
});

await test('the toolbar inserts a sample diagram', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('Intro', { emitUpdate: false });
    editor.commands.setTextSelection(6);
  });
  await page.click('button[title="Insert Mermaid diagram"]');
  assert.match(await md(), /^Intro\n\n```mermaid\nflowchart TD\n/);
  await page.waitForSelector('#editor .mermaid-diagram svg', { timeout: 15000 });
  await page.screenshot({ path: join(outDir, 'mermaid.png') });
  await page.waitForTimeout(400);
});

const tocDoc = '# Guide\n\n<!-- toc -->\n- [stale](#stale)\n<!-- tocstop -->\n\n## Install\n\n### On Android\n\n## Use it: [x] *now*\n\n## Install';
const tocList = '<!-- toc -->\n- [Guide](#guide)\n  - [Install](#install)\n    - [On Android](#on-android)\n  - [Use it: \\[x\\] now](#use-it-x-now)\n  - [Install](#install-1)\n<!-- tocstop -->';

await test('a table of contents is read from its markers and regenerated', async () => {
  await page.evaluate((t) => window.__vsmarkdown.editor.commands.setContent(t, { emitUpdate: false }), tocDoc);
  assert.equal(await page.locator('#editor nav.toc').count(), 1);
  assert.equal(await page.locator('#editor nav.toc a').count(), 5);
  assert.equal((await md()).trim(),
    `# Guide\n\n${tocList}\n\n## Install\n\n### On Android\n\n## Use it: \\[x\\] *now*\n\n## Install`);
});

await test('the table of contents follows heading edits', async () => {
  await page.click('#editor h3');
  await page.keyboard.press('End');
  await page.keyboard.type(' phones');
  assert.equal(await page.textContent('#editor nav.toc li li li a'), 'On Android phones');
  assert.match(await md(), /    - \[On Android phones\]\(#on-android-phones\)/);
  await page.waitForTimeout(400);
});

await test('clicking a contents entry moves the cursor to that heading', async () => {
  await page.click('#editor nav.toc a >> text=Install >> nth=1');
  const parent = await page.evaluate(() => {
    const { $from } = window.__vsmarkdown.editor.state.selection;
    return [$from.parent.type.name, $from.parent.textContent];
  });
  assert.deepEqual(parent, ['heading', 'Install']);
  const index = await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    let n = 0; let at = -1;
    editor.state.doc.forEach((node, offset) => { if (offset <= editor.state.selection.from) at = n; n++; });
    return at;
  });
  assert.equal(index, 5);
});

await test('the toolbar inserts a table of contents once', async () => {
  await page.evaluate(() => {
    const { editor } = window.__vsmarkdown;
    editor.commands.setContent('# Title\n\nIntro\n\n## Part one\n\n## Part two', { emitUpdate: false });
    editor.commands.setTextSelection(14);
  });
  await page.click('button[title="Table of contents"]');
  assert.equal((await md()).trim(),
    '# Title\n\nIntro\n\n<!-- toc -->\n- [Title](#title)\n  - [Part one](#part-one)\n  - [Part two](#part-two)\n<!-- tocstop -->\n\n## Part one\n\n## Part two');
  await page.screenshot({ path: join(outDir, 'toc.png') });
  // A second click selects the existing one instead of adding another.
  await page.evaluate(() => window.__vsmarkdown.editor.commands.setTextSelection(3));
  await page.click('button[title="Table of contents"]');
  assert.equal(await page.locator('#editor nav.toc').count(), 1);
  assert.equal(await page.getAttribute('button[title="Table of contents"]', 'aria-pressed'), 'true');
  // A selected table of contents is deleted like any block.
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('#editor nav.toc').count(), 0);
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
