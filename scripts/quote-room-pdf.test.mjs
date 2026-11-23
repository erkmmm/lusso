import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {withRoomHeadings} from '../src/lib/quoteContent.js';
const source=readFileSync(new URL('../src/lib/quoteDocument.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/\bexport /g,'');
test('actual PDF renders each room heading once and retains both Living items and intervening text',async()=>{
 const load=new Function('withRoomHeadings','getLogoDataUrl','LOGO_ASPECT',source+'\nreturn buildQuotePdf;');
 const build=load(withRoomHeadings,async()=>null,1);
 const snap={quoteNumber:'TEST',title:'TEST quote',formatMoney:n=>`$${n}`,summaryRows:[],total:'$600',rooms:[{room:'LIVING',lines:[{id:'a',name:'Curtain A',taken:true,total:100},{id:'b',name:'Curtain B',taken:true,total:200}]},{room:'DINING',lines:[{id:'c',name:'Curtain C',taken:true,total:300}]}],contentRows:[{kind:'price',room:'LIVING',itemIds:['a']},{kind:'text',item:{body:'Fabric notes'}},{kind:'price',room:'LIVING',itemIds:['b']},{kind:'price',room:'DINING',itemIds:['c']}]};
 const doc=await build(snap);
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer'))}).promise;const strings=[];
 for(let p=1;p<=pdf.numPages;p++)strings.push(...(await(await pdf.getPage(p)).getTextContent()).items.map(i=>i.str));
 assert.equal(strings.filter(s=>s==='LIVING').length,1);assert.equal(strings.filter(s=>s==='DINING').length,1);
 for(const name of ['Curtain A','Curtain B','Curtain C','Fabric notes'])assert.ok(strings.includes(name),name);
 await pdf.destroy();
});
