#!/usr/bin/env node
// Starts the built game (dist/ of the tree it is run in) once, in a new game at High quality, and lets it
// play a few seconds. Exit 1 on a failed boot or any console or page error. Build first: npm run build.
// Usage: node scripts/built-boot.mjs [--wait <ms>]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { glMode, holdRenderLock, launchChromium } from './lib/gl.js';
import { waitForBoot } from './lib/boot.js';

const argv = process.argv.slice(2);
const i = argv.indexOf('--wait');
const WAIT = Number(i >= 0 ? argv[i + 1] : 5000);
const root = process.cwd();
if (!existsSync(join(root, 'dist/index.html'))) {
  console.error('built-boot: no dist/index.html here; run npm run build first');
  process.exit(2);
}

const GL = glMode();
holdRenderLock(GL);
const server = await preview({ root, configFile: join(root, 'vite.config.js'), logLevel: 'error', preview: { port: 0, strictPort: false } });
const { browser } = await launchChromium(chromium, { mode: GL, label: 'built-boot' });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${server.resolvedUrls.local[0]}?seed=1&quality=high`, { waitUntil: 'load' });
  await waitForBoot(page);
  await page.waitForTimeout(WAIT);
} catch (e) {
  errors.push(e.message);
} finally {
  await browser.close();
  server.httpServer.close();
}
for (const e of errors) console.log(`FAIL ${e}`);
console.log(errors.length ? `built-boot: ${errors.length} error(s)` : 'built-boot: the built game started with no console errors');
process.exit(errors.length ? 1 : 0);
