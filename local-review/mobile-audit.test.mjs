import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const browser=process.env.CALENDAR_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
const root='http://127.0.0.1:'+(process.env.MOBILE_FIXTURE_PORT||5191);
const routes=[
  '/', '/dashboard','/today','/activity','/inbox','/jobs','/jobs/new',
  '/jobs/fixture-j0','/jobs/fixture-j0?section=quote','/jobs/fixture-j0?section=quote&mode=edit&quote=fixture-q',
  '/jobs/fixture-j0?section=measurements','/jobs/fixture-j0?section=measurements&sheet=fixture-s','/measure-sheets/fixture-s/openings',
  '/jobs/fixture-j0?panel=comms','/jobs/fixture-j0?panel=documents','/jobs/fixture-j0?section=delivery&delivery=install',
  '/jobs/fixture-j0?panel=notes','/jobs/fixture-j0?panel=customer','/jobs/fixture-j0?panel=details','/jobs/fixture-j0?panel=consults',
  '/jobs/fixture-j0?section=measurements&view=table','/jobs/fixture-j0?section=measurements&view=plan',
  '/customers','/customers/fixture-c','/customers/missing-details','/customers/duplicates','/measure-sheets','/measure-sheets/new',
  '/measure-sheets/import','/measure-sheets/recover','/measure-sheets/fixture-s/edit','/measure-sheets/fixture-s/purchase-order',
  '/purchase-orders','/purchase-orders/fixture-po','/installers','/installers/fixture-i','/calendar','/lusso-gpt',
  '/jobs/fixture-j0/takeoff','/jobs/fixture-j0/install','/jobs/fixture-j0/quote-assistant',
  '/settings','/priced-items','/priced-items/import-pdf','/product-docs','/import','/import-history','/imports','/curtain-rates/import',
  '/quotes/import','/quotes/fixture-q/edit','/quotes/new','/employees','/employees/fixture-staff','/reviews','/growth','/content','/content/queue','/campaigns',
];
try {
  const widths=process.env.CALENDAR_WEBKIT==='1'?[390]:[320,390,430];
  for(const width of widths) {
    const page=await browser.newPage({...devices['iPhone 13'],viewport:{width,height:width===320?660:844},timezoneId:'Australia/Brisbane'});
    page.setDefaultTimeout(8500);
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.goto(root+'/local-review/mobile-audit.html');
    await page.locator('.app-main .lusso-outlook-calendar').waitFor();
    const jobs=page.locator('.lusso-phone-scheduling summary');
    assert.match(await jobs.innerText(),/20 jobs/);
    const newEntry=page.locator('.lusso-phone-new-event');
    const filter=page.getByRole('button',{name:/^Filter\b/});
    const view=page.getByRole('button',{name:/Calendar view/});
    const filters=page.getByRole('group',{name:'Filter options'});
    const fit=async (locator,minWidth)=>{
      const bounds=await locator.boundingBox();
      assert.ok(bounds && bounds.width>=minWidth && bounds.x>=0 && bounds.x+bounds.width<=width+1,JSON.stringify(bounds));
    };
    await filter.click();
    await fit(filters,Math.min(width-30,290));
    await filters.getByLabel('Entries',{exact:true}).selectOption('events');
    await filters.getByRole('button',{name:'Done',exact:true}).click();
    await filter.click();
    await filters.getByRole('button',{name:'Reset filters',exact:true}).click();
    assert.equal(await filters.getByLabel('Entries',{exact:true}).inputValue(),'');
    await page.locator('.lusso-phone-month-heading').click();
    await filters.waitFor({state:'hidden'});
    await page.locator('.lusso-phone-month-heading').click();
    await jobs.click();
    await page.locator('.lusso-phone-scheduling-panel').waitFor();
    await jobs.click();
    for(const mode of ['Day','3-Day','Week','Work week','Month','Agenda','Schedule']){
      await view.click();
      await fit(page.getByRole('listbox',{name:'Calendar view'}),130);
      await page.getByRole('option',{name:mode,exact:true}).click();
      await newEntry.click({trial:true});
      const fab=await newEntry.boundingBox();
      const sidebar=await jobs.boundingBox();
      assert.ok(fab.y+fab.height+2<sidebar.y,mode+' New entry must be above jobs');
      assert.ok(await page.locator('.lusso-calendar-view-body, .lusso-time-scroll:visible').evaluateAll(els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)),mode);
      await newEntry.click();
      await page.getByRole('dialog',{name:'New Calendar Entry'}).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog',{name:'New Calendar Entry'}).waitFor({state:'hidden'});
    }
    if(process.env.MOBILE_AUDIT_SCREENSHOT&&width===390){
      await view.click();await page.getByRole('option',{name:'Day',exact:true}).click();
      await filter.click();await page.screenshot({path:process.env.MOBILE_AUDIT_SCREENSHOT});
      await filters.getByRole('button',{name:'Done',exact:true}).click();
    }
    const problems=[];
    for(const path of routes){
      await page.evaluate(p=>{history.pushState({},'',p);dispatchEvent(new PopStateEvent('popstate'));},path);
      // Wait for the actual route to render, not its loading screen.
      await page.waitForFunction(()=>{const main=document.querySelector('.app-main');return main?.innerText.trim()&&!main.querySelector('.lusso-loading-stage');},{},{timeout:5000}).catch(()=>{});
      await page.waitForTimeout(100);
      const metrics=await page.evaluate(()=>{
        const root=document.querySelector('#root'),main=document.querySelector('.app-main'),stage=main?.querySelector('.app-page-stage');
        if(!stage||!main.innerText.trim())return {error:'empty workspace'};
        const boxes=[document.documentElement,document.body,root,main];
        return {head:main.querySelector('h1')?.innerText||main.innerText.slice(0,48),failed:/something went wrong|application error/i.test(main.innerText),
          pageOverflow:Math.max(...boxes.map(e=>e.scrollWidth-e.clientWidth)),
          offenders:[...stage.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+4&&e.getBoundingClientRect().width&& !e.closest('[class*="overflow-x-auto"],[class*="overflow-auto"],[class*="overflow-hidden"],[hidden],svg, [class^="lusso-time"],.dash-sparkline')).slice(0,4).map(e=>[e.tagName,String(e.className).slice(0,130),Math.round(e.getBoundingClientRect().right)])};
      });
      if(metrics.error||metrics.failed||metrics.pageOverflow>2) problems.push([path,metrics]);
    }
    console.log(width+' '+(process.env.CALENDAR_WEBKIT==='1'?'WebKit':'Chromium')+': seven calendar views; '+routes.length+' workspace routes; '+JSON.stringify(problems));
    assert.deepEqual(problems,[]);
    await page.close();
  }
}finally{await browser.close();}
