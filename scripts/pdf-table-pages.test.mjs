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
