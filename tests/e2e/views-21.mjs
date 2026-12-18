// Offline gallery: ensure every paired camera, link and image works at both widths.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = 'docs/qa/taichung-21/';
const captures = path => JSON.parse(readFileSync(root + path + '/capture.json')).results;
const pairs = [];
for (const dir of ['', 'streets/']) {
  const old = captures(dir + 'before'), current = captures(dir + 'after');
  assert.equal(old.length, current.length);
  old.forEach((r,i) => {
    assert.equal(r.name, current[i].name);
    assert.equal(r.night, current[i].night);
    pairs.push([dir+'before/'+r.name, dir+'after/'+r.name, r.view, current[i].view]);
  });
}
const district = captures('streets/districts');
assert.equal(district.length,20);
for (let i=0;i<district.length;i+=2) {
  const a=district[i], b=district[i+1];
  assert(!a.night && b.night && b.name===a.name+'-night');
  pairs.push(['streets/districts/'+a.name, 'streets/districts/'+b.name, a.view, b.view]);
}
assert.equal(pairs.length,21);
for (const [,,left,right] of pairs) assert.deepEqual(left,right);
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.context().setOffline(true);
  for (const width of [390,1280]) {
    await page.setViewportSize({width,height:850});
    await page.goto(pathToFileURL(root+'views.html').href);
    for (const group of [0,1,2]) {
      await page.selectOption('#group',{index:group});
      const size=await page.locator('#site option').count();
      assert.equal(size,[6,5,10][group]);
      for(let i=0;i<size;i++){
        const result=await page.evaluate(async()=>{
          await Promise.all(Array.from(document.images,img=>img.decode()));
          return {urls:['a','b'].map(id=>document.getElementById(id).getAttribute('href')),
            ok:[...document.images].every(img=>img.naturalWidth===1280 && img.naturalHeight===720),
            width:document.documentElement.scrollWidth};
        });
        const pair=pairs[[5,0,11][group]+i];
        assert.deepEqual(result.urls,pair.slice(0,2).map(s=>s+'.jpg'));
        assert(result.ok && result.width<=width);
        await page.click('#next');
      }
    }
    await page.locator('#slider').press('End');
    assert.equal(await page.locator('#slider').inputValue(),'100');
    await page.click('#reset');
    assert.equal(await page.locator('#slider').inputValue(),'50');
    console.log(width, pairs.length, 'pairs');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
