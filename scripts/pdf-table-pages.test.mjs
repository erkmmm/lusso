import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildTable,rowsToItems,dataRows} from '../src/lib/pdfTable.js';

const run=(str,x,y,page=1,width=30)=>({str,x,y,page,width});
const header=page=>[run('Design Name',20,530,page,60),run('Wholesale Price',130,535,page,70),run('Width',280,535,page,25),run('Composition',380,530,page,60)];
const mapping=t=>Object.fromEntries(t.columns.filter(c=>c.field).map(c=>[c.index,c.field]));
test('centred widths drifting across pages stay with their own heading and do not drop whole pages',()=>{
 const runs=[...header(1),...header(2),run('Alpha',20,500,1),run('146.00',150,500,1),run('330',287,500,1,15),run('100% Linen',370,500,1,80),
  run('Beta',20,500,2),run('85.00',152,500,2),run('300',280,500,2,15),run('80% Linen',370,500,2,80)];
 const t=buildTable(runs),items=rowsToItems(t,mapping(t),{requireWidth:true});
 assert.deepEqual(items.map(i=>[i.sourcePage,i.itemName,i.costPrice,i.fabricWidthMm]),[[1,'Alpha',146,3300],[2,'Beta',85,3000]]);
 assert.deepEqual(t.pageStats.map(p=>p.pricedRows),[1,1]);
});
test('a later section with moved columns maps by its own headings',()=>{
 const runs=[...header(1),run('Alpha',20,500),run('146.00',150,500),run('330',287,500),
 run('Design Name',20,530,2,60),run('Wholesale Price',130,535,2,70),run('Width',380,535,2,25),run('Composition',240,530,2,60),
 run('Beta',20,500,2),run('198.00',150,500,2),run('68.6',385,500,2,20),run('Vinyl',250,500,2,30)];
 const t=buildTable(runs),items=rowsToItems(t,mapping(t),{requireWidth:true});
 assert.equal(items[1].fabricWidthMm,686);assert.equal(items[1].description,'Vinyl');
});
test('headerless left-aligned lists retain the fallback grid and price rows',()=>{
 const t=buildTable(Array.from({length:5},(_,i)=>[run(`Fabric ${i}`,20,500-i*20),run('20.00',200,500-i*20),run('300',350,500-i*20)]).flat());
 assert.equal(dataRows(t,{0:'itemName',1:'costPrice',2:'fabricWidthMm'}).length,5);
});

test('stacked monetary and width headers retain SKU, price and cm width without mixing care codes',()=>{
 const runs=[run('CODE',30,538,1,20),run('DESIGN',110,538,1,40),run('CLS',195,541,1,15),run('(AUD)',192,535,1,21),
  run('BRAND',240,538,1,30),run('COLLECTION',310,538,1,50),run('WIDTH',390,541,1,30),run('(CM)',395,535,1,20),
  run('COMPOSITION',490,538,1,70),run('CARE',610,541,1,20),run('CODE',610,533,1,20),
  run('*',17,500,1,4),run('D15391',30,500,1,35),run('CHATEAU',110,500,1,50),run('55',198,500,1,10),
  run('JAMES DUNLOP',230,500,1,70),run('140',397,500,1,16),run('100% POLYESTER',480,500,1,90),run('14',613,500,1,10)];
 const t=buildTable(runs),items=rowsToItems(t,mapping(t),{requireWidth:true});
 assert.equal(items.length,1);
 assert.deepEqual([items[0].itemCode,items[0].itemName,items[0].costPrice,items[0].fabricWidthMm],['D15391','CHATEAU',55,1400]);
 assert.equal(t.columns.filter(c=>c.field==='itemCode').length,1);
 assert.equal(t.columns.find(c=>c.field==='fabricWidthMm').label,'WIDTH (CM)');
});

test('complete Mokum PDF reads stacked headings on fabric, wallpaper and lining sections', {skip:!process.env.LUSSO_MOKUM_PDF}, async()=>{
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync(process.env.LUSSO_MOKUM_PDF))}).promise;
 const runs=[];
 for(let p=1;p<=pdf.numPages;p++)for(const it of (await(await pdf.getPage(p)).getTextContent()).items){
  if(!it.str?.trim())continue;const [,b,c]=it.transform,rotated=Math.abs(b)>.1||Math.abs(c)>.1;
  runs.push({str:it.str,x:rotated?it.transform[4]-Math.hypot(b,c):it.transform[4],y:it.transform[5],width:it.width,page:p,rotated});
 }
 const t=buildTable(runs),items=rowsToItems(t,mapping(t));
 assert.equal(items.length,459);assert.equal(new Set(items.map(i=>i.itemCode)).size,459);
 assert.equal(items.filter(i=>i.fabricWidthMm).length,457);
 assert.deepEqual(items.filter(i=>!i.fabricWidthMm).map(i=>i.itemCode),['D19300','D19299']); // blank in the printed sticker rows
 for(const [code,name,cost,width] of [
  ['D16056','ABSTRACTION',104,3000],['D15391','CHATEAU',55,1400],['D22410','COLOUR FIELD',132,2940],
  ['D15378','LONGITUDE FR',25,3000],['D19215','AMAZONIA WALLPAPER',109,530],
  ['D16122','BROADLINE FR',25,3000],['D16420','SUNTEEN 300',24,3000],
 ]){
  const item=items.find(i=>i.itemCode===code);assert.ok(item,code);
  assert.deepEqual([item.itemName,item.costPrice,item.fabricWidthMm],[name,cost,width]);
 }
 assert.deepEqual(t.pageStats.filter(p=>p.pricedRows).map(p=>[p.page,p.pricedRows]),[
  ...Array.from({length:19},(_,i)=>[i+9,18]),[28,11],...Array.from({length:4},(_,i)=>[i+29,18]),[33,9],[34,18],[35,7],
 ]);
 await pdf.destroy();
});

test('complete Textilia PDF retains every priced page and excludes prose from the table', {skip:!process.env.LUSSO_PRICE_PDF}, async()=>{
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const pdf=await getDocument({data:new Uint8Array(fs.readFileSync(process.env.LUSSO_PRICE_PDF))}).promise;
 const runs=[];
 for(let p=1;p<=pdf.numPages;p++)for(const it of (await(await pdf.getPage(p)).getTextContent()).items){
  if(!it.str?.trim())continue;const [,b,c]=it.transform,rotated=Math.abs(b)>.1||Math.abs(c)>.1;
  runs.push({str:it.str,x:rotated?it.transform[4]-Math.hypot(b,c):it.transform[4],y:it.transform[5],width:it.width,page:p,rotated});
 }
 const t=buildTable(runs),m=mapping(t),items=rowsToItems(t,m,{requireWidth:true});
 assert.deepEqual(t.pageStats.filter(p=>p.pricedRows).map(p=>[p.page,p.pricedRows]),[[18,30],[19,31],[20,31],[21,30],[22,30],[23,4]]);
 assert.equal(items.length,156);assert.equal(new Set(items.map(i=>i.itemName)).size,156);
 for(const [name,cost,width] of [['Aeris',146,3300],['Brezza',63,3180],['Rye',110,2950],['Basketweave',198,686]]){
  const item=items.find(i=>i.itemName===name);assert.ok(item,name);assert.equal(item.costPrice,cost);assert.equal(item.fabricWidthMm,width);
 }
 assert.equal(items.filter(i=>i.sourcePage===18).length,30);assert.equal(items.filter(i=>i.sourcePage===22).length,30);
 // Drapery is an explicit filter; applying it must keep the missing-page fabrics.
 const drapery=rowsToItems(t,m,{requireWidth:true,draperyOnly:true});
 assert.ok(drapery.some(i=>i.itemName==='Aeris'));assert.ok(drapery.some(i=>i.itemName==='Rye'));assert.ok(!drapery.some(i=>i.itemName==='Basketweave'));
 await pdf.destroy();
});
