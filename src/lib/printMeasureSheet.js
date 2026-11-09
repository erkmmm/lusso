// Reuse the installer document in both the saved-sheet view and live editor.
export function printMeasureSheet(node) {
  if (!node) return;
  const prev = document.getElementById('__print_frame');
  if (prev) prev.remove();

  const iframe = document.createElement('iframe');
  iframe.id = '__print_frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);

  const cw = iframe.contentWindow;
  cw.document.open();
  cw.document.write(
    '<!doctype html><html><head><meta charset="utf-8"><title>Measure Sheet</title>' +
    '<style>@page{margin:10mm} html,body{margin:0;padding:0} .print-only{display:block!important}</style>' +
    '</head><body>' + node.outerHTML + '</body></html>'
  );
  cw.document.close();

  const cleanup = () => iframe.remove();
  const run = () => {
    try { cw.focus(); cw.onafterprint = cleanup; cw.print(); }
    catch { window.print(); cleanup(); }
    setTimeout(cleanup, 60000); // safety net if onafterprint never fires
  };
  // Give the iframe document a tick to lay out before printing.
  if (cw.document.readyState === 'complete') setTimeout(run, 50);
  else iframe.onload = () => setTimeout(run, 50);
}
