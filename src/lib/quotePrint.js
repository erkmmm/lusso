// Print the rendered customer document, never the surrounding staff app.
// Browser PDF output retains the page's fonts, cards, links and selected options.
export function buildQuotePrintDocument(element, title) {
  if (!element) throw new Error('The quote is not ready to export.');
  const clone=element.cloneNode(true);
  const originals=element.querySelectorAll('input,textarea,select');
  clone.querySelectorAll('input,textarea,select').forEach((node,index)=>{
    const original=originals[index];if(!original)return;
    if(node.tagName==='TEXTAREA')node.textContent=original.value;
    else if(node.tagName==='SELECT')Array.from(node.options).forEach(option=>{option.selected=option.value===original.value;if(option.selected)option.setAttribute('selected','');else option.removeAttribute('selected');});
    else {node.setAttribute('value',original.value);if(original.checked)node.setAttribute('checked','');else node.removeAttribute('checked');}
  });
  clone.querySelectorAll('[data-noprint="true"],.no-print,[data-app-update],script,[role="dialog"],[style*="position: fixed"]').forEach(node=>node.remove());
  clone.querySelectorAll('[style]').forEach(node=>{if(node.style.position==='sticky'){node.style.position='static';node.style.top='auto';node.style.bottom='auto';}});
  clone.querySelectorAll('[data-quote-room-heading]').forEach(node=>{node.style.opacity='1';});
  const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const styles=Array.from(document.querySelectorAll('style,link[rel="stylesheet"]')).map(node=>node.outerHTML).join('\n');
  // Freeze the displayed quote skin so staff theme and print overrides cannot
  // change the colours, hide the masthead or turn a white logo invisible.
  const computed=getComputedStyle(document.documentElement);
  const tokens=Array.from(computed).filter(key=>key.startsWith('--lusso-') || key.startsWith('--lq-')).map(key=>`${key}:${computed.getPropertyValue(key)} !important;`).join('');
  return `<!doctype html><html class="quote-skin quote-export"><head><meta charset="utf-8"><base href="${escape(document.baseURI)}"><title>${escape(title)}</title>${styles}<style>
html.quote-export {${tokens}}
@page {size:A4;margin:10mm;}
html.quote-export,html.quote-export body {margin:0!important;padding:0!important;background:var(--lq-under,#fff)!important;color:var(--lusso-graphite)!important;}
.quote-export [data-quote-document] {min-height:0!important;}
.quote-export [data-quote-document] header {display:block!important;}
.quote-export .quote-shell {display:block!important;max-width:none!important;}
.quote-export .quote-rail {display:block!important;position:static!important;padding:24px 22px!important;}
.quote-export .quote-rail-body {display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));}
.quote-export .quote-rail-toggle,.quote-export .plan-schedule-toggle,[data-noprint="true"],[data-app-update],.no-print {display:none!important;}
.quote-export .plan-schedule {display:block!important;}
.quote-export [data-quote-print-block] {break-inside:avoid;page-break-inside:avoid;}
.quote-export h2,.quote-export h3,.quote-export [data-quote-room-heading] {break-after:avoid;page-break-after:avoid;}
.quote-export * {animation:none!important;transition:none!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}
</style></head><body>${clone.outerHTML}</body></html>`;
}

export async function printQuoteDocument(element,title='Quotation') {
  const html=buildQuotePrintDocument(element,title);
  const frame=document.createElement('iframe');
  frame.title='Quote PDF export';frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;';
  const loaded=new Promise((resolve,reject)=>{frame.onload=resolve;frame.onerror=()=>reject(new Error('Could not prepare quote PDF.'));});
  frame.srcdoc=html;document.body.appendChild(frame);
  try {
    await loaded;
    const doc=frame.contentDocument;
    await doc.fonts?.ready;
    await Promise.all(Array.from(doc.images).map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    const cleanup=()=>frame.remove();
    frame.contentWindow.onafterprint=cleanup;
    frame.contentWindow.focus();frame.contentWindow.print();
    setTimeout(cleanup,300000);
  } catch(error) {frame.remove();throw error;}
}
