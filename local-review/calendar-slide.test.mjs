import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const engines=process.env.CHROME_ONLY?['Chromium']:['Chromium','WebKit'];
const url='http://127.0.0.1:'+(process.env.CALENDAR_FIXTURE_PORT||5198)+'/calendar-review.html#/calendar';
for (const engine of engines) {
  const browser=engine==='Chromium'?await chromium.launch({channel:'chrome'}):await webkit.launch();
  try {
    const page=await browser.newPage({...devices['iPhone 13'],timezoneId:'Australia/Brisbane'});
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.goto(url);
    const grid=page.getByLabel('Daily schedule',{exact:true});
    const swipes=page.locator('.lusso-time-pane');
    const date=()=>page.locator('#lusso-phone-dates [aria-pressed=true]').getAttribute('aria-label');
    await grid.waitFor();
    const original=await date();
    await grid.evaluate(e=>{e.scrollTop=540;});
    const stroke=async (dx,dy=0)=>page.evaluate(({dx,dy})=>{
      const target=document.querySelector('.lusso-time-pane .lusso-time-slot');
      const point=extent=>({identifier:13,clientX:180+dx*extent,clientY:410+dy*extent});
      const touch=(type,extent,active)=>{const e=new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperties(e,{touches:{value:active?[point(extent)]:[]},changedTouches:{value:[point(extent)]}});
        target.dispatchEvent(e);
      };
      touch('touchstart',0,true);
      touch('touchmove',.75,true);
      const tracked=getComputedStyle(target.closest('.lusso-time-scroll')).transform;
      touch('touchend',1,false);
      return tracked;
    },{dx,dy});
    const snapshot=()=>swipes.evaluate(e=>{
      const live=e.querySelector('.lusso-time-scroll'),ghost=e.querySelector('.lusso-calendar-slide-ghost');
      const delta=grid=>grid?new DOMMatrix(getComputedStyle(grid).transform).m41:0;
      return {live:delta(live),ghost:delta(ghost),old:ghost?.scrollTop,top:live.scrollTop,inert:ghost?.inert,
        aria:ghost?.getAttribute('aria-hidden'),spill:document.querySelector('.app-main').scrollWidth-innerWidth};
    });
    assert.notEqual(await stroke(-126),'none');
    await page.waitForFunction(()=>document.querySelector('.lusso-calendar-slide-ghost')?.getAnimations().length===1);
    let during=await snapshot();
    assert.ok(during.live>0&&during.ghost<0,JSON.stringify(during));
    assert.equal(during.inert,true);
    assert.equal(during.aria,'true');
    assert.equal(during.old,540);
    assert.equal(during.top,540);
    assert.equal(during.spill,0);
    await page.locator('.lusso-calendar-slide-ghost').waitFor({state:'detached'});
    assert.notEqual(await date(),original);
    await stroke(126);
    await page.waitForFunction(()=>document.querySelector('.lusso-calendar-slide-ghost')?.getAnimations().length===1);
    during=await snapshot();
    assert.ok(during.live<0&&during.ghost>0,JSON.stringify(during));
    await page.locator('.lusso-calendar-slide-ghost').waitFor({state:'detached'});
    assert.equal(await date(),original);
    assert.equal(await stroke(25,1)==='none',false);
    await page.waitForTimeout(180);
    assert.equal(await date(),original);
    assert.equal(await grid.evaluate(e=>getComputedStyle(e).transform),'none');
    assert.equal(await stroke(4,120),'none');
    assert.equal(await date(),original);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await stroke(-126),'none');
    assert.notEqual(await date(),original);
    assert.equal(await page.locator('.lusso-calendar-slide-ghost').count(),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.getByRole('button',{name:/Calendar view/}).click();
    await page.getByRole('option',{name:'3-Day',exact:true}).click();
    const initial3=await date();
    await stroke(-126);
    await page.waitForFunction(()=>document.querySelector('.lusso-calendar-slide-ghost')?.getAnimations().length===1);
    await page.locator('.lusso-calendar-slide-ghost').waitFor({state:'detached'});
    assert.notEqual(await date(),initial3);
    console.log(engine+': Day and 3-Day follow the swipe, animate both directions without overflow, preserve vertical position and respect Reduce Motion.');
  }finally{await browser.close();}
}
