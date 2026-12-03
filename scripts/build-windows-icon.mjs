// Regenerate the Windows icon from the renderer SVG with the project's existing Edge renderer.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const source = await readFile(new URL('../src/renderer/assets/amatta-mark.svg', import.meta.url), 'utf8');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent('<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>' + source);
  const directory = Buffer.alloc(6 + sizes.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  const frames = [];
  let offset = directory.length;
  for (const [i, size] of sizes.entries()) {
    await page.setViewportSize({ width: size, height: size });
    const png = await page.screenshot({ omitBackground: true });
    const entry = 6 + i * 16;
    directory[entry] = directory[entry + 1] = size % 256;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    frames.push(png);
    offset += png.length;
  }
  await writeFile(new URL('../src/main/amatta.ico', import.meta.url), Buffer.concat([directory, ...frames]));
} finally {
  await browser.close();
}
