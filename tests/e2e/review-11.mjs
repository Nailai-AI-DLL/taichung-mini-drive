// node tests/e2e/review-11.mjs
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve('docs/qa/taichung-11');
const [before, after] = ['before','after'].map(dir =>
  JSON.parse(readFileSync(resolve(root,dir,'capture.json'))).results.map(({name,view,night})=>({name,view,night})));
assert.deepEqual(before, after);
assert.equal(before.length, 6);
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:920}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(resolve(root,'compare.html')).href);
    for (const [i,{name}] of before.entries()) {
      await page.locator('button').nth(i).click();
      await page.waitForFunction(name => location.hash === '#' + name &&
        [...document.images].every(img => img.src.endsWith('/' + name + '.jpg')), name);
      await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())));
      assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
      const r = await page.locator('figure').boundingBox();
      await page.mouse.click(r.x + 0.3*r.width, r.y + 30);
      assert.equal(await page.locator('input').inputValue(), '30');
    }
    for (const [key,hash] of [['a','#zhongshan-night'],['d','#nantun']]) {
      await page.keyboard.press(key);
      await page.waitForFunction(hash => location.hash === hash &&
        document.images[0].src.endsWith('/' + hash.slice(1) + '.jpg'), hash);
    }
    for (let i = 0; i < 4; i++) {
      await page.locator('select').selectOption({index:i});
      assert.equal(await page.locator('.scale').count(),3);
      assert.equal(await page.locator('#chart').getByText(/NaN/).count(),0);
    }
    const cases = JSON.parse(readFileSync(resolve(root,'remaining-summary.json')));
    await page.goto(pathToFileURL(resolve(root,'remaining.html')).href);
    const items = page.locator('#list button');
    for (const [i, category] of cases.counts.entries()) {
      await page.locator('#tabs button').nth(i).click();
      assert.equal(await items.count(),category.n);
      assert(existsSync(fileURLToPath(await page.locator('#csv').evaluate(a=>a.href))));
      for (const [group,n] of Object.entries(category.groups)) {
        await page.locator('#filter').selectOption(group);
        assert.equal(await items.count(),n);
      }
      await items.first().click();
      assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    }
    await page.goto(pathToFileURL(resolve(root,'final/drive-view.html')).href);
    for(let i=0;i<3;i++) {
      await page.locator('nav button').nth(i).click();
      await page.locator('#next').click();
      assert.equal(await page.locator('#pos').inputValue(), '1');
      assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    }
    assert.deepEqual(errors, []);
    console.log(width, before.length, 'pairs passed');
    await page.close();
  }
} finally {
  await browser.close();
}
