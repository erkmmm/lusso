/**
 * The customer's quote as a document they can keep.
 *
 * A quote on screen is a thing you make decisions in — options toggle, the
 * total moves, nothing is settled. A quote on paper is the opposite: it is the
 * decision, frozen. So this does not try to photograph the page. It rebuilds
 * the quote from the SAME selections the customer is looking at, which means
 * the PDF says what their screen said at the moment they asked for it, and a
 * customer who tries two combinations and saves both gets two honest documents
 * rather than two pictures of a webpage.
 *
 * Built off a plain snapshot for the same reason the purchase order is: the
 * document is reproducible from data alone, with no DOM and no styling in the
 * way.
 */

import { getLogoDataUrl, LOGO_ASPECT } from './brandLogo';

const M = 40;              // page margin, points
const INK = [26, 24, 22];
const MUTED = [120, 115, 110];
const RULE = [214, 208, 200];

/** Strip anything that would make a filename awkward on a phone or a Mac. */
export const quoteFileBase = (snap) =>
  `${snap.quoteNumber || 'Quotation'}${snap.customerName ? ` — ${snap.customerName}` : ''}`
    .replace(/[\\/:*?"<>|]+/g, '-').trim();

export async function buildQuotePdf(snap) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // ── Masthead ──────────────────────────────────────────────────────────────
  const logo = await getLogoDataUrl();
  if (logo) {
    // Alias + compression: without them jsPDF re-embeds the decoded bitmap, and
    // a 30KB logo turned a two-page quote into a 3MB file — which matters for a
    // document whose whole job is to be emailed on to a partner or a builder.
    doc.addImage(logo, 'PNG', M, M - 6, 26 * LOGO_ASPECT, 26, 'lussoLogo', 'FAST');
  } else {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...INK);
    doc.text('LUSSO', M, M + 14);
  }

  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
  doc.text(`QUOTATION ${snap.quoteNumber || ''}`.trim(), pageW - M, M + 2, { align: 'right' });
  if (snap.issued)  doc.text(`Issued ${snap.issued}`, pageW - M, M + 16, { align: 'right' });
  if (snap.expiry)  doc.text(`Pricing held until ${snap.expiry}`, pageW - M, M + 30, { align: 'right' });

  let y = M + 58;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(16); doc.setTextColor(...INK);
  doc.splitTextToSize(snap.title || 'Quotation', pageW - M * 2 - 150).forEach((line) => {
    doc.text(line, M, y); y += 20;
  });

  if (snap.siteAddress) {
    doc.setFontSize(10); doc.setTextColor(...MUTED);
    doc.text(snap.siteAddress, M, y); y += 16;
  }
  y += 8;

  // Everything below reserves the footer band, so no block can run into the
  // contact line and page number printed at the bottom of every page.
  const BOTTOM = pageH - 48;
  /** Start a new page unless `need` points still fit above the footer. */
  const ensure = (need) => { if (y + need > BOTTOM) { doc.addPage(); y = M; } };

  const renderTextItem = item => {
      if (!item.heading?.trim() && !item.body?.trim()) return;
      ensure(42);
      if (item.heading?.trim()) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK);
        for (const line of doc.splitTextToSize(item.heading.trim(), pageW - M * 2)) {
          ensure(15); doc.text(line, M, y); y += 15;
        }
      }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...MUTED);
      for (const line of doc.splitTextToSize(item.body || '', pageW - M * 2)) {
        ensure(14); doc.text(line, M, y); y += 14;
      }
      y += 16;
  };

  // ── A table per room, so the paper reads in the same order as the page ────
  const money = (n) => snap.formatMoney(n);
  const renderRoom = room => {
    // A room heading is worth nothing on its own. If the heading plus one line
    // won't fit, start the room on the next page rather than printing a title
    // at the foot of this one and the blinds overleaf.
    ensure(58);
    autoTable(doc, {
      head: [snap.priceDisplay === 'quote-total' ? [room.room] : snap.priceDisplay === 'item-totals' ? [room.room, 'Price'] : [room.room, 'Qty', 'Price']],
      // Second line carries where it goes and how it got here. A line the
      // customer chose between two alternatives, and one that was never in
      // question, were printing identically — so the document showed what was
      // being bought but not what had been decided.
      //
      // What they turned down is printed too, with what it would have cost,
      // because the question a quote gets asked a week later is "what was the
      // other one again?" — but its price goes in the NAME cell, never the
      // Price column. That column holds money being charged and nothing else,
      // so the figures still read down to the total.
      body: room.lines.map((l) => {
        const where = l.location && l.location !== room.room ? l.location : '';
        const sub = [where, l.taken ? l.note : snap.priceDisplay === 'quote-total' ? 'Not taken' : `Not taken — ${money(l.total)}`]
          .filter(Boolean).join('  ·  ');
        const name = sub ? `${l.name}\n${sub}` : l.name;
        if (snap.priceDisplay === 'quote-total') return [name];
        if (snap.priceDisplay === 'item-totals') return [name, l.taken ? money(l.total) : ''];
        return l.taken ? [name, String(l.quantity || 1), money(l.total)] : [name, '', ''];
      }),
      // A declined option must never be mistaken for a charge, so it is set
      // in the muted grey the sub-lines use rather than the ink the order is.
      didParseCell: (data) => {
        if (data.section === 'body' && room.lines[data.row.index]
            && !room.lines[data.row.index].taken) {
          data.cell.styles.textColor = MUTED;
        }
      },
      startY: y,
      theme: 'plain',
      styles: { fontSize: 10, cellPadding: { top: 6, bottom: 6, left: 0, right: 0 }, textColor: INK, overflow: 'linebreak' },
      headStyles: { fontStyle: 'bold', fontSize: 10, textColor: INK, lineWidth: { bottom: 0.7 }, lineColor: RULE },
      columnStyles: snap.priceDisplay === 'quote-total'
        ? { 0: { cellWidth: pageW - M * 2 } }
        : snap.priceDisplay === 'item-totals'
          ? { 0: { cellWidth: pageW - M * 2 - 90 }, 1: { cellWidth: 90, halign: 'right' } }
          : { 0: { cellWidth: pageW - M * 2 - 140 }, 1: { cellWidth: 50, halign: 'right', textColor: MUTED }, 2: { cellWidth: 90, halign: 'right' } },
      // Repeating the room name on a page break stops a continued room from
      // reading as an untitled list of charges.
      showHead: 'everyPage',
      // A long product name wraps to three lines; splitting those across a
      // page break puts half a blind on each.
      rowPageBreak: 'avoid',
      // autoTable owns the break while it is drawing, so it needs the same
      // footer band reserved that `ensure` respects.
      margin: { left: M, right: M, bottom: pageH - BOTTOM },
    });
    y = (doc.lastAutoTable?.finalY || y) + 18;
  };
  if (snap.contentRows) {
    const lines=(snap.rooms || []).flatMap(room=>room.lines);
    for(const row of snap.contentRows){
      if(row.kind==='price'){const selected=lines.filter(line=>row.itemIds.includes(line.id));if(selected.length)renderRoom({room:row.room,lines:selected});}
      else if(row.kind==='text')renderTextItem(row.item);
      else {
        ensure(42);doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(...MUTED);
        for(const line of doc.splitTextToSize(row.item.name || 'Attachment',pageW-M*2)){ensure(15);doc.textWithLink(line,M,y,{url:row.item.url});y+=15;}y+=14;
      }
    }
  } else { (snap.textItems || []).forEach(renderTextItem);(snap.rooms || []).forEach(renderRoom); }


  // ── Totals ────────────────────────────────────────────────────────────────
  // Measured rather than guessed: the old check reserved a fixed 170pt, which
  // was too much for a two-row summary and too little for a six-row one with a
  // deposit note, so the total could still be split off from the figures it
  // adds up.
  const depositLines = snap.depositNote
    ? doc.splitTextToSize(snap.depositNote, pageW - M * 2).length
    : 0;
  ensure(18 + snap.summaryRows.length * 16 + 4 + 22
    + (snap.selectionNote ? 15 : 0)
    + (depositLines ? depositLines * 13 + 6 : 0));

  doc.setDrawColor(...RULE); doc.setLineWidth(0.7);
  doc.line(M, y, pageW - M, y); y += 18;

  snap.summaryRows.forEach((row) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...MUTED);
    doc.text(row.label, M, y);
    doc.setTextColor(...INK);
    doc.text(row.value, pageW - M, y, { align: 'right' });
    y += 16;
  });

  y += 4;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...INK);
  doc.text(`Total${snap.gstSuffix || ''}`, M, y);
  doc.text(snap.total, pageW - M, y, { align: 'right' });
  y += 22;

  if (snap.selectionNote) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
    doc.text(snap.selectionNote, M, y); y += 15;
  }

  if (snap.depositNote) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
    doc.splitTextToSize(snap.depositNote, pageW - M * 2).forEach((line) => { doc.text(line, M, y); y += 13; });
    y += 6;
  }

  // ── Terms ─────────────────────────────────────────────────────────────────
  if ((snap.terms || '').trim()) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    const termLines = doc.splitTextToSize(snap.terms.trim(), pageW - M * 2);
    // The heading travels with the first two lines. "TERMS" alone at the foot
    // of a page, with the terms themselves overleaf, is the one break that
    // makes a quotation look like it was assembled carelessly.
    ensure(14 + Math.min(2, termLines.length) * 12);
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK);
    doc.text('TERMS', M, y); y += 14;
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...MUTED);
    termLines.forEach((line) => {
      ensure(12);
      doc.text(line, M, y); y += 12;
    });
  }

  // ── Footer on every page ──────────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    if (snap.footer) doc.text(snap.footer, M, pageH - 26);
    doc.text(`${p} of ${pages}`, pageW - M, pageH - 26, { align: 'right' });
  }

  return doc;
}

export async function downloadQuotePdf(snap) {
  (await buildQuotePdf(snap)).save(`${quoteFileBase(snap)}.pdf`);
}
