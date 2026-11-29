// Real Chromium renders of the game, 1280x720, one per staged scene.
// Usage: NODE_PATH=<npx node_modules> node shots.mjs [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = process.argv[2] ?? 'http://localhost:8099';
const shots = [
  { file: '1-cover.jpg', scene: 'tilt' },
  { file: '2-title.jpg', scene: 'start' },
  { file: '3-build.jpg', scene: 'build' },
  { file: '4-win.jpg', scene: 'win' },
];

mkdirSync('screenshots', { recursive: true });

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

for (const shot of shots) {
  await page.goto(`${base}/?shot=${shot.scene}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 20000 });
  // gameplay shots must not keep the title card: dismiss it, and make sure the win card stands alone
  if (shot.scene !== 'start') {
    await page.evaluate(() => {
      document.getElementById('title').classList.remove('on');
      document.getElementById('lose').classList.remove('on');
      if (location.search.includes('shot=win')) document.getElementById('win').classList.add('on');
    });
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: `screenshots/${shot.file}`, type: 'jpeg', quality: 86 });
  console.log('wrote', shot.file);
}
await browser.close();
if (errors.length) {
  console.log('CONSOLE ERRORS:', errors.slice(0, 10));
  process.exitCode = 1;
} else {
  console.log('no console errors');
}
