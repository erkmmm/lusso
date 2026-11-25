import {v4 as uuidv4} from 'uuid';
import {quoteReference,quoteVersion} from '../lib/quoteVersions';
import { customerEmailAddresses } from '../lib/customerEmails';
import {quoteContentRows} from '../lib/quoteContent';
import StickyQuoteRoomHeading from '../components/StickyQuoteRoomHeading';
import QuotePlanViewer from '../components/QuotePlanViewer';
import { ClientPins } from '../components/takeoff/ClientView';
import { quoteChoiceDraftKey, readQuoteChoiceDraft, saveQuoteChoiceDraft } from '../lib/quoteChoiceDraft';
import { planEntryKey, planPageLabel, planPreviewCrop } from '../lib/planViewer';
import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { format, parseISO, isPast, differenceInCalendarDays } from 'date-fns';
import {
  getQuote, getCustomer, getQuoteSettings, fetchPublicQuoteSettings, googleReviewsLink,
  computeQuoteTotals, linePricing, acceptQuote, declineQuote,
} from '../store/data';
import { optionDiff, benefitFor, descriptionTail } from '../lib/optionCompare';
import { downloadQuotePdf } from '../lib/quoteDocument';
import { supabase } from '../lib/supabase';
import { quoteSections, unansweredChoices, roomDecisionStatus, quoteSelectionProgress } from '../lib/quoteSections';
import { withMotorisationAccessories } from '../lib/motorisationAccessories';
import { quoteDocUrl, docKind, formatBytes } from '../lib/quoteDocs';
import { useQuoteTracking } from '../hooks/useQuoteTracking';
import usePublicPage from '../lib/usePublicPage';
import {createQuoteDiagnostics, loadPublicQuote} from '../lib/publicQuoteLoad';

/* ───────────────────────────────────────────────────────────────────────────
   Lusso customer quote page — implements the "Lusso Quote Page" design
   (claude.ai/design project 570d78a2). Cool near-monochrome palette, Manrope,
   bronze used only as a hairline/eyebrow accent. Wired to the real quote data,
   pricing (computeQuoteTotals / linePricing) and acceptance/tracking flow.
   ─────────────────────────────────────────────────────────────────────────── */

// Lusso design tokens — the canonical brand palette lives as fixed :root CSS
// vars in index.css (--lusso-*), shared with the app's Lusso theme so the two
// can't drift apart. These vars are never overridden by a theme/.dark class, so
// the page renders identically on every route and mode.
const T = {
  paper: 'var(--lusso-paper)', paperPure: 'var(--lusso-paper-pure)', mist: 'var(--lusso-mist)', stone: 'var(--lusso-stone)',
  graphite: 'var(--lusso-graphite)', ink: 'var(--lusso-ink)', bronze: 'var(--lusso-bronze)',
  onInverseMuted: 'var(--lusso-on-inverse-muted)', borderInverse: 'var(--lusso-border-inverse)',
  ease: 'cubic-bezier(0.22,0.61,0.36,1)',
  font: "'Manrope', system-ui, -apple-system, sans-serif",

  // ── Roles, not colours ───────────────────────────────────────────────────
  // `ink` and `paper` were each doing two jobs: ink was the heading colour AND
  // the dark-panel fill, paper was the page AND the text on those panels. That
  // is fine while the page is paper-coloured, but it means a theme cannot be
  // swapped by redefining the palette — invert ink and the headings go light
  // while the header goes white. These name the jobs separately so one class
  // on the root can repaint the whole page. Defaults in index.css reproduce
  // the brand kit exactly; `.quote-glass` overrides them.
  page:     'var(--lq-page)',       // behind everything
  surface:  'var(--lq-surface)',    // a card
  raised:   'var(--lq-raised)',     // header, accepted panel, staff bar
  onRaised: 'var(--lq-on-raised)',
  accent:   'var(--lq-accent)',     // primary button, ticked control, done step
  onAccent: 'var(--lq-on-accent)',
  well:     'var(--lq-well)',       // a sunken group: choices, textarea, notice
  bar:      'var(--lq-bar)',        // the sticky total bar
  ok:       'var(--lq-ok)',         // "measured on site"
  frost:    'var(--lq-frost)',      // backdrop-filter, `none` off glass
  bronzeRaised: 'var(--lq-bronze-raised)', // accent ON the dark header band
  deep:     'var(--lq-deep)',       // floating: sheets, the plan's hover card
  deepFrost:'var(--lq-deep-frost)',
  radius:   'var(--lq-radius)',     // glass is a much softer shape than paper
  shadowCard: 'var(--lq-shadow)',
  // Carries the inset rim light in glass. That rim is most of why the material
  // reads as a pane of something rather than a dark rectangle.
  cardShadow: 'var(--lq-card-shadow)',
};

// Height of the staff-preview strip. Fixed rather than intrinsic because the
// sticky room headings offset themselves by it, and a strip that grows with its
// contents silently puts those headings behind it.
const STAFF_STRIP_H = 44;

/**
 * Money, as a customer reads it.
 *
 * A figure that lands on a whole dollar shows no cents: "$12,480" is a price,
 * "$12,480.00" is an invoice line, and this page is asking someone to make a
 * decision rather than reconcile an account. Anything genuinely carrying cents
 * keeps both digits, because rounding someone's total in the display is how you
 * get asked why the invoice disagrees with the quote.
 */
const money = (n) => {
  const v = Number(n || 0);
  // Guard the float before deciding: a computed total legitimately lands on
  // 12479.999999999998, which is a whole dollar to everyone but toLocaleString.
  const digits = Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2;
  return '$' + v.toLocaleString('en-AU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const fmtDate = (d) => { try { return format(d instanceof Date ? d : parseISO(d), 'd MMMM yyyy'); } catch { return ''; } };
// The signature bronze dash + uppercase eyebrow.
function Eyebrow({ children, color = T.stone, dash = T.bronze }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ width: 18, height: 2, background: dash, display: 'block', flex: '0 0 auto' }} />
      <span style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase', color }}>{children}</span>
    </div>
  );
}

// The window reference inside a room — A, B, C. Only rendered where the room
// holds more than one window, which is exactly when the customer (and the
// installer reading the same letter off the purchase order) needs it.
function RefBadge({ children }) {
  if (!children) return null;
  return (
    <span style={{
      flex: '0 0 auto', width: 26, height: 26, marginTop: 2, borderRadius: 999,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      border: `0.5px solid ${T.mist}`, background: T.paperPure,
      fontSize: 12, fontWeight: 500, letterSpacing: '0.04em', color: T.graphite,
    }}>{children}</span>
  );
}

// Design-system Button (primary ink / secondary hairline outline; md / lg).
//
// Renders an <a> when given an href, so an action that genuinely navigates —
// sms:, tel:, mailto: — is a link and behaves like one: long-press to copy,
// open in a new tab, and read out as a link rather than as a button that does
// something unannounced. Styling and states are shared either way.
function Button({ children, variant = 'primary', size = 'md', disabled = false, onClick, href = null }) {
  const [hover, setHover] = useState(false);
  const [active, setActive] = useState(false);
  const sizes = { md: { padding: '12px 26px', font: 15, gap: 9 }, lg: { padding: '16px 34px', font: 16, gap: 10 } };
  const s = sizes[size] || sizes.md;
  const variants = {
    primary: { background: hover && !disabled ? T.graphite : T.accent, color: T.onAccent, borderColor: 'transparent' },
    secondary: { background: 'transparent', color: hover && !disabled ? T.bronze : T.ink, borderColor: hover && !disabled ? T.bronze : T.stone },
  };
  const style = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: s.gap,
    padding: s.padding, fontFamily: T.font, fontSize: s.font, fontWeight: 500, letterSpacing: '0.01em',
    lineHeight: 1, borderRadius: 999, border: '0.5px solid transparent', whiteSpace: 'nowrap',
    cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.4 : 1,
    transform: active && !disabled ? 'scale(0.98)' : 'scale(1)',
    transition: `background 200ms ${T.ease}, color 200ms ${T.ease}, border-color 200ms ${T.ease}, transform 120ms ${T.ease}`,
    WebkitFontSmoothing: 'antialiased', textDecoration: 'none', ...variants[variant],
  };
  const handlers = {
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => { setHover(false); setActive(false); },
    onMouseDown: () => setActive(true),
    onMouseUp: () => setActive(false),
  };
  if (href) {
    return <a href={href} onClick={onClick} {...handlers} style={style}>{children}</a>;
  }
  return (
    <button type="button" disabled={disabled} onClick={onClick} {...handlers} style={style}>
      {children}
    </button>
  );
}

const card = {
  background: T.surface, border: `0.5px solid ${T.mist}`, borderRadius: T.radius, padding: 20,
  // All three resolve to the brand kit's flat values off glass, so the paper
  // version is byte-for-byte what it was.
  boxShadow: T.cardShadow,
  backdropFilter: T.frost, WebkitBackdropFilter: T.frost,
};
const fieldLabel = { fontSize: 9.5, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase', color: T.stone };

const hairline = { height: '0.5px', background: T.mist, margin: '16px 0', border: 0 };

/**
 * A location string, reduced to what two of them have to share to be the same
 * window.
 *
 * This is the join between the plan and the quote. A takeoff row's label is
 * copied onto the measure-sheet line as its `location`, and from there onto the
 * quote line, so the two sides already agree — they just disagree about
 * whitespace, case, and the "— 1 of 3" suffix a bay carries on the sheet and
 * never shows a customer.
 */
const normLoc = (s) => String(s || '')
  .replace(/\s+—\s+\d+\s+of\s+\d+$/, '')
  .trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The interactive layer over one rendered plan page.
 *
 * The runs are already painted into the image by captureQuotePlan; this draws
 * the same geometry again as real elements on top of it. Hit-testing the raster
 * would have been more work and given none of what this gives for free: focus,
 * keyboard, and a screen-reader label per covering.
 *
 * Every stroke uses non-scaling-stroke. The page image is ~2000px wide and gets
 * displayed at 375, so a hit area measured in page units would be four pixels
 * across on the device this is mostly read on.
 */
function PlanOverlay({ page, entries, resolve, activeKey, onActivate, onActivateEnd, onSelect }) {
  const W = page.width || 1000;
  const H = page.height || 700;
  const xy = (p) => `${p.u * W},${p.v * H}`;
  const lastPointer = useRef('mouse');

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      role="group"
      aria-label={`Coverings marked on ${planPageLabel(page)} plan`}
    >
      {entries.map(e => {
        const g = e.geometry;
        const info = resolve(e);
        const on = activeKey === planEntryKey(e);
        const d = g.points ? `M ${g.points.map(xy).join(' L ')}` : null;
        const ax = g.anchor ? g.anchor.u * W : null;
        const ay = g.anchor ? g.anchor.v * H : null;
        const label = [
          e.label,
          info.title,
          info.priceText,
          info.targetKey ? 'Go to this item on the quote' : null,
        ].filter(Boolean).join('. ');

        return (
          <g
            key={e.number}
            role={info.targetKey ? 'button' : 'img'}
            tabIndex={0}
            aria-label={label}
            onFocus={() => onActivate(planEntryKey(e))}
            onBlur={onActivateEnd}
            onMouseEnter={() => onActivate(planEntryKey(e))}
            onMouseLeave={onActivateEnd}
            onPointerDown={(ev) => { lastPointer.current = ev.pointerType || 'mouse'; }}
            onKeyDown={(ev) => {
              if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
              ev.preventDefault();
              onSelect(planEntryKey(e), info, 'keyboard');
            }}
            onClick={() => onSelect(planEntryKey(e), info, lastPointer.current)}
            style={{ cursor: info.targetKey ? 'pointer' : 'default' }}
          >
            {/* Emphasis. Lifting the run off the drawing with a white halo is
                what makes it readable over a busy architectural plan — a colour
                change alone disappears into the linework. */}
            {d && (
              <>
                <path d={d} fill="none" stroke="#fff" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke" opacity={on ? 0.95 : 0} style={{ transition: `opacity 160ms ${T.ease}` }} />
                <path d={d} fill="none" stroke={T.ink} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke" opacity={on ? 1 : 0} style={{ transition: `opacity 160ms ${T.ease}` }} />
              </>
            )}
            {/* r=1 plus a fat non-scaling stroke gives a halo sized in screen
                pixels, so it stays visible whatever the image is scaled to. */}
            {ax !== null && (
              <circle cx={ax} cy={ay} r={1} fill="none" stroke={T.ink} strokeWidth={30}
                vectorEffect="non-scaling-stroke" opacity={on ? 0.18 : 0} style={{ transition: `opacity 160ms ${T.ease}` }} />
            )}

            {/* Hit areas, sized for a thumb rather than for the artwork. */}
            {d && (
              <path d={d} fill="none" stroke="transparent" strokeWidth={30} strokeLinecap="round"
                vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
            )}
            {ax !== null && (
              <circle cx={ax} cy={ay} r={1} fill="none" stroke="transparent" strokeWidth={34}
                vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
            )}
          </g>
        );
      })}
    </svg>
  );
}

// Clean thumbnails must draw only the filtered quote schedule; otherwise an
// excluded window would remain painted into an old annotated JPEG.
function QuoteThumbnailPins({ page, entries }) {
  const host = useRef(null);
  const [width, setWidth] = useState(1);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const scale = width / (page.width || 1000);
  const points = entries.map(e => ({ ...e, key: planEntryKey(e), kind: e.geometry.kind,
    points: e.geometry.points?.map(p => ({ x: p.u * page.width, y: p.v * page.height })),
    anchor: e.geometry.anchor ? { x: e.geometry.anchor.u * page.width, y: e.geometry.anchor.v * page.height } : null }));
  return <div ref={host} inert aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
    <ClientPins entries={points} palette={new Map(entries.map(e => [e.product, e.colour]))}
      baseToScreen={p => ({ x: p.x * scale, y: p.y * scale })} viewScale={scale} />
  </div>;
}

/** The hover/tap card for one covering, anchored to its run on the plan. */
function PlanCard({ entry, info, interactive, onJump, crop }) {
  const anchor = entry.geometry?.anchor || entry.geometry?.points?.[0];
  if (!anchor) return null;
  const a = crop
    ? { u: (anchor.u - crop.u) / crop.width, v: (anchor.v - crop.v) / crop.height }
    : anchor;
  // Flip below the anchor near the top edge, and keep the card off the left and
  // right edges of a phone screen.
  const below = a.v < 0.26;
  const left = Math.min(0.88, Math.max(0.12, a.u));
  return (
    <div
      style={{
        position: 'absolute',
        left: `${left * 100}%`,
        top: `${a.v * 100}%`,
        transform: `translate(-50%, ${below ? 'calc(0% + 18px)' : 'calc(-100% - 18px)'})`,
        zIndex: 3,
        pointerEvents: interactive ? 'auto' : 'none',
        width: 'max-content',
        maxWidth: 'min(240px, 72vw)',
        background: T.deep,
        border: `0.5px solid ${T.mist}`,
        borderRadius: 14,
        boxShadow: T.shadowCard,
        backdropFilter: T.deepFrost, WebkitBackdropFilter: T.deepFrost,
        padding: '12px 14px',
      }}
    >
      <div style={{ ...fieldLabel, color: T.stone }}>{entry.label}</div>
      <p style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.4, fontWeight: 500, color: T.ink, textWrap: 'pretty' }}>
        {info.title}
      </p>
      {info.priceText && (
        <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 500, color: T.ink }}>{info.priceText}</p>
      )}
      {interactive && info.targetKey && (
        <button
          type="button"
          onClick={(ev) => { ev.stopPropagation(); onJump(info.targetKey); }}
          style={{
            marginTop: 10, padding: '7px 12px', borderRadius: 999, cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 12.5, lineHeight: 1,
            background: T.accent, color: T.onAccent, border: 'none',
          }}
        >
          Go to this item
        </button>
      )}
    </div>
  );
}

/**
 * The marked-up plan, as attached to this quote.
 *
 * Answers the question a price list can't: WHERE does each of these go. Every
 * covering is drawn on the plan where it runs, and every one of them is now
 * live: touch it and it tells you what it is and what it costs, tap it and it
 * takes you to that line on the quote.
 *
 * The images are a snapshot taken when the plan was attached — what the quote
 * was priced against — so nothing here moves under the customer's feet.
 *
 * Snapshots captured before schemaVersion 2 carry no run geometry. Those fall
 * back to exactly what this section used to be: the images, and the list under
 * them, permanently open.
 */
export function PlanSection({ snapshot, resolve, onJump, highlightLoc, quoteTotal }) {
  const h3 = { margin: 0, fontWeight: 300, fontSize: 20, letterSpacing: '-0.3px', color: T.ink };
  const [zoomed, setZoomed] = useState(null);
  const [hovered, setHovered] = useState(null);   // mouse / keyboard focus
  const [pinned, setPinned] = useState(null);     // left open by a tap
  const schedule = (snapshot.schedule || []).filter(e => resolve(e).matched?.length > 0);
  const interactive = schedule.some(e => e.geometry);
  const [listOpen, setListOpen] = useState(!interactive);

  const measured = schedule.filter(e => e.measured).length;
  const byPage = new Map();
  for (const e of schedule) {
    if (!byPage.has(e.pageNumber)) byPage.set(e.pageNumber, []);
    byPage.get(e.pageNumber).push(e);
  }
  const legend = snapshot.legend || [];

  // A covering lit up from the other direction, by touching its line on the
  // quote rather than its run on the plan.
  const highlightedEntry = highlightLoc ? schedule.find(e => (normLoc(e.quoteLocation || e.label) === highlightLoc)) : null;
  const highlighted = highlightedEntry ? planEntryKey(highlightedEntry) : null;
  const activeKey = hovered ?? pinned ?? highlighted;
  const activeEntry = schedule.find(e => planEntryKey(e) === activeKey) || null;

  const select = (entryKey, info, pointerType) => {
    // A mouse or a keyboard has already told us what it means. A finger hasn't:
    // the first tap is "what is this", and only the second is "take me there",
    // because a tap that scrolls the page out from under you is the thing you
    // cannot undo.
    if (pointerType === 'mouse' || pointerType === 'keyboard') {
      if (info.targetKey) onJump(info.targetKey);
      return;
    }
    if (pinned === entryKey) {
      if (info.targetKey) onJump(info.targetKey);
      setPinned(null);
    } else {
      setPinned(entryKey);
    }
  };

  return (
    <section data-quote-print-block style={{ ...card, padding: 22 }}>
      <Eyebrow>Your plan</Eyebrow>
      <h3 style={{ ...h3, marginTop: 14 }}>Where everything goes</h3>
      <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.7, color: T.graphite, maxWidth: '60ch' }}>
        {interactive
          ? 'Each covering is marked on the plan where it runs. Touch one to see what it is, or tap it to jump to that item on your quote. Please check every room you expect is here before accepting.'
          : 'Each covering is marked on the plan where it runs, and numbered to match the list below. Please check every room you expect is here before accepting.'}
      </p>

      {legend.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginTop: 16 }}>
          {legend.map(l => (
            <span key={l.product} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, color: T.graphite }}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 999, background: l.colour, display: 'block', flex: '0 0 auto' }} />
              {l.product}
            </span>
          ))}
        </div>
      )}

      {snapshot.pages.filter(pg => schedule.some(e => e.pageNumber === pg.pageNumber)).map(pg => {
        const pageEntries = (byPage.get(pg.pageNumber) || []).filter(e => e.geometry);
        const crop = pg.cleanUrl && pg.width > 0 && pg.height > 0 ? planPreviewCrop(pageEntries) : null;
        return (
          <figure key={pg.path} style={{ margin: '20px 0 0' }}>
            <div
              style={{ position: 'relative', border: `0.5px solid ${T.mist}`, borderRadius: 12, background: T.paperPure }}
              onPointerDown={(ev) => { if (ev.target === ev.currentTarget) setPinned(null); }}
            >
              <div style={{
                position: 'relative', overflow: 'clip', borderRadius: 12,
                aspectRatio: crop ? (pg.width * crop.width) / (pg.height * crop.height) : undefined,
              }}>
                <div style={crop ? {
                  position: 'absolute',
                  width: `${100 / crop.width}%`,
                  left: `${-100 * crop.u / crop.width}%`,
                  top: `${-100 * crop.v / crop.height}%`,
                } : { position: 'relative' }}>
                  <img src={pg.cleanUrl || pg.url} loading="lazy" decoding="async" width={pg.width} height={pg.height} alt={`${planPageLabel(pg)} plan`}
                       style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 12 }} />
                  {pg.cleanUrl && <QuoteThumbnailPins page={pg} entries={pageEntries} />}
                  {interactive && pageEntries.length > 0 && (
                    <PlanOverlay
                      page={pg}
                      entries={pageEntries}
                      resolve={resolve}
                      activeKey={activeKey}
                      onActivate={setHovered}
                      onActivateEnd={() => setHovered(null)}
                      onSelect={select}
                    />
                  )}
                </div>
              </div>
              {activeEntry && activeEntry.pageNumber === pg.pageNumber && (
                <PlanCard
                  entry={activeEntry}
                  crop={crop}
                  info={resolve(activeEntry)}
                  interactive={pinned === planEntryKey(activeEntry)}
                  onJump={(k) => { setPinned(null); onJump(k); }}
                />
              )}
            </div>
            <figcaption style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 }}>
              <span style={fieldLabel}>{snapshot.pages.length > 1 ? planPageLabel(pg) : ''}</span>
              <button
                type="button"
                onClick={() => setZoomed(pg)}
                aria-label={`Enlarge ${planPageLabel(pg)} plan`}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                  padding: '8px 13px', borderRadius: 999, cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 12, lineHeight: 1,
                  background: T.surface, color: T.ink,
                  border: `0.5px solid ${T.mist}`, boxShadow: T.shadowCard,
                }}
              >
                <span aria-hidden="true">⤢</span> Enlarge
              </button>
            </figcaption>
          </figure>
        );
      })}

      {/* The plan itself is the index now, so the list is folded away. It stays
          in the DOM rather than being unmounted: it is the fallback for a
          screen reader, and print forces it back open (see index.css). */}
      {interactive && (
        <button
          type="button"
          className="plan-schedule-toggle"
          onClick={() => setListOpen(o => !o)}
          aria-expanded={listOpen}
          style={{
            marginTop: 20, background: 'none', border: 'none', padding: '6px 0',
            fontFamily: 'inherit', fontSize: 13, color: T.ink, cursor: 'pointer',
            textDecoration: 'underline', textDecorationColor: T.mist, textUnderlineOffset: 4,
          }}
        >
          {listOpen ? 'Hide the full list' : `See all ${schedule.length} openings as a list`}
        </button>
      )}

      <div className="plan-schedule" style={{ display: listOpen ? 'block' : 'none' }}>
        {[...byPage.entries()].map(([pageNumber, entries]) => (
          <div key={pageNumber} style={{ marginTop: 24 }}>
            {byPage.size > 1 && <div style={{ ...fieldLabel, marginBottom: 10 }}>{planPageLabel(snapshot.pages.find(p => p.pageNumber === pageNumber) || { pageNumber })}</div>}
            <div style={{ display: 'grid', gap: 10 }}>
              {entries.map(e => {
                const info = resolve(e);
                const row = (
                  <>
                    <span style={{
                      flex: '0 0 auto', width: 24, height: 24, borderRadius: '50%', background: e.colour || T.stone,
                      color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}>{e.number}</span>
                    <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                      <div style={{ fontSize: 14.5, color: T.ink }}>{e.label}</div>
                      <div style={{ fontSize: 12.5, color: T.stone, marginTop: 2 }}>
                        {e.product || 'Product to be confirmed'}
                        {e.quantity > 1 ? ` · ${e.quantity} of them` : ''}
                        {e.shape ? ` · ${e.shape}` : ''}
                      </div>
                    </div>
                    <span style={{ flex: '0 0 auto', fontSize: 11, color: e.measured ? T.ok : T.stone }}>
                      {e.measured ? 'Measured on site' : 'From plan'}
                    </span>
                  </>
                );
                const common = {
                  display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%',
                  paddingBottom: 10, borderBottom: `0.5px solid ${T.mist}`,
                };
                return info.targetKey ? (
                  <button
                    key={`${e.pageNumber}-${e.number}`} type="button"
                    onClick={() => onJump(info.targetKey)}
                    style={{ ...common, background: 'none', border: 0, borderBottom: `0.5px solid ${T.mist}`, padding: '0 0 10px', fontFamily: 'inherit', cursor: 'pointer' }}
                  >
                    {row}
                  </button>
                ) : (
                  <div key={`${e.pageNumber}-${e.number}`} style={common}>{row}</div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Being straight about which sizes are provisional is what keeps this
          useful rather than a thing to argue about later. */}
      <p style={{ margin: '16px 0 0', fontSize: 12.5, lineHeight: 1.7, color: T.stone }}>
        {measured === schedule.length
          ? 'All sizes shown have been confirmed on site.'
          : `${measured} of ${schedule.length} sizes have been confirmed on site. The rest are taken from the plan and will be checked before anything is ordered.`}
      </p>

      {zoomed && <QuotePlanViewer
        key={zoomed.path} page={zoomed} pages={snapshot.pages.filter(pg => schedule.some(e => e.pageNumber === pg.pageNumber))} entries={schedule}
        resolve={resolve} onClose={() => setZoomed(null)} onJump={onJump} quoteTotal={quoteTotal}
      />}
    </section>
  );
}

// The reasons a quote actually gets declined, as the five things worth telling
// the difference between afterwards. "Other" is there so the list doesn't force
// someone into a box that isn't theirs.
const DECLINE_CHIPS = ['Price', 'Timing', 'Fabric or style', 'Going elsewhere', 'Other'];
/** Which chip, if any, a reason string currently leads with. */
const leadingChip = (text) => DECLINE_CHIPS.find(c => text === c || text.startsWith(`${c}: `)) || null;

/**
 * Paper or glass.
 *
 * Small, in the corner, and not a thing the quote asks anyone to think about.
 * It is a real toggle button rather than a pair of options: there are two
 * states, the control says which one it will move you to, and aria-pressed
 * carries the current one for anyone not looking at it.
 */
function SkinToggle({ dark, onToggle }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={dark}
      aria-label={dark ? 'Switch to the light version' : 'Switch to the dark version'}
      title={dark ? 'Light version' : 'Dark version'}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        flex: '0 0 auto', width: 34, height: 34, borderRadius: 999, cursor: 'pointer',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        background: hover ? 'rgba(255,255,255,0.10)' : 'transparent',
        border: `0.5px solid ${hover ? T.bronzeRaised : T.borderInverse}`,
        color: hover ? T.bronzeRaised : T.onInverseMuted,
        transition: `background 200ms ${T.ease}, border-color 200ms ${T.ease}, color 200ms ${T.ease}`,
      }}
    >
      {dark ? (
        // Sun: you are in the dark one, this takes you back to paper.
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.4v2.2M12 19.4v2.2M4.2 12H2M22 12h-2.2M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.5 14.3A8.6 8.6 0 1 1 9.7 3.5a6.9 6.9 0 0 0 10.8 10.8Z" />
        </svg>
      )}
    </button>
  );
}

// Visually hidden, still read aloud. Used where a tick is the only thing
// distinguishing a finished step from a pending one.
const srOnly = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
  overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

/**
 * What happens between accepting and the blinds being up.
 *
 * The gap between "I'd like to go ahead" and "someone is in my house" is where
 * a quote goes quiet. A customer who can't picture the next five weeks has a
 * reason to put the decision down and ask somebody about it, and that reason
 * costs nothing to remove — this is the answer the salesperson gives on the
 * phone anyway, written down once.
 *
 * Steps with no honest number don't get one: an unset lead time still renders
 * the manufacture step, just without a duration, because a made-up "4-6 weeks"
 * on a customer's quote becomes a promise somebody then has to keep.
 *
 * @param {Array}  props.steps      [{ title, body }]
 * @param {number} props.doneCount  leading steps already behind them
 */
function NextSteps({ steps, doneCount = 0 }) {
  return (
    <ol style={{ listStyle: 'none', margin: '18px 0 0', padding: 0 }}>
      {steps.map((s, i) => {
        const done = i < doneCount;
        const last = i === steps.length - 1;
        return (
          <li key={s.title} style={{ display: 'flex', gap: 14, alignItems: 'stretch' }}>
            {/* Number rail: the marker, and the hairline that joins it to the
                next one so the list reads as a sequence rather than bullets. */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 auto' }}>
              <span aria-hidden="true" style={{
                width: 26, height: 26, borderRadius: 999, flex: '0 0 auto',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 500, lineHeight: 1,
                background: done ? T.accent : T.surface,
                color: done ? T.onAccent : T.graphite,
                border: `0.5px solid ${done ? T.accent : T.stone}`,
              }}>{done ? '✓' : i + 1}</span>
              {!last && <span style={{ flex: 1, width: '0.5px', background: T.mist, minHeight: 16 }} />}
            </div>
            <div style={{ paddingBottom: last ? 0 : 20, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4, fontWeight: 500, color: T.ink, textWrap: 'pretty' }}>
                {done && <span style={srOnly}>Done. </span>}
                {s.title}
              </p>
              {s.body && (
                <p style={{ margin: '4px 0 0', fontSize: 13.5, lineHeight: 1.7, color: T.stone, maxWidth: '54ch', textWrap: 'pretty' }}>
                  {s.body}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * @param {Object}  props
 * @param {Object}  props.previewQuote  render this quote object instead of
 *   loading one by route id. Used by the quote builder to show unsaved edits
 *   exactly as the customer will read them, without saving or sending first.
 * @param {Node}    props.footer  rendered after the whole quote, below the
 *   customer's sticky summary bar — so it is only reachable by scrolling past
 *   the end of what the customer sees.
 */
export default function CustomerQuotePage(props) {
  const params=useParams();
  const [search]=useSearchParams();
  // A different link starts a new lookup; never show the preceding quote while
  // the next route/token is loading, even when React reuses this route.
  return <CustomerQuoteContent key={`${props.previewQuote?.id || params.id}:${search.get('t') || ''}:${search.get('preview') || ''}`} {...props}/>;
}

function CustomerQuoteContent({ previewQuote = null, footer = null }) {
  // Customer-facing: pins the page to the fixed brand kit whatever theme staff
  // are running. Also covers the staff send-preview, which is the point of a
  // preview — it has to be what the customer actually gets.
  usePublicPage();
  const quoteDocumentRef=useRef(null);
  const routeParams    = useParams();
  const id             = previewQuote?.id || routeParams.id;
  const [searchParams] = useSearchParams();
  // An embedded preview is a staff preview by definition: no tracking, no
  // status change, and drafts still render.
  const isStaffPreview = !!previewQuote || searchParams.get('preview') === '1';
  // The capability token that makes this link a link rather than a guess. Quote
  // ids are sequential, so without it the id space could simply be walked.
  const token          = searchParams.get('t') || '';
  const navigate       = useNavigate();

  // Leaving the standalone staff preview. It opens with `window.open`, so on a
  // desktop you close the tab — but inside the installed PWA there is no tab
  // bar and no browser back, and the preview route renders outside the app
  // shell, so a phone had no way back out of it at all. Close the window when
  // this view was script-opened and can be closed; otherwise walk back to the
  // quote the preview is of.
  const exitStaffPreview = () => {
    const opened = !!window.opener;
    if (opened) {
      window.close();
      // window.close() is a no-op for a view the script cannot close (iOS
      // standalone among them), so fall through rather than leaving the
      // button dead.
      if (!window.closed) {
        if (id) navigate(`/quotes/${id}`);
        else if (window.history.length > 1) navigate(-1);
      }
      return;
    }
    if (id) navigate(`/quotes/${id}`);
    else if (window.history.length > 1) navigate(-1);
  };

  // Business/payment details come from the shared Supabase row, not just
  // localStorage: a customer opens this page on their own device, where the
  // local copy doesn't exist and the defaults would show placeholder details.
  const [businessSettings, setBusinessSettings] = useState(getQuoteSettings);
  useEffect(() => {
    let cancelled = false;
    fetchPublicQuoteSettings()
      .then(s => { if (!cancelled && s) setBusinessSettings(s); })
      .catch(() => { /* keep the local fallback */ });
    return () => { cancelled = true; };
  }, []);

  const [quote, setQuote] = useState(() => {
    if (previewQuote) return previewQuote;
    return isStaffPreview ? getQuote(id) : null;
  });
  const settings = useMemo(() => ({...businessSettings, businessEmail:quote?.contactEmail || businessSettings.businessEmail}), [businessSettings, quote?.contactEmail]);
  // The builder can hand over a fresh snapshot while the preview is open.
  const [previewRev, setPreviewRev] = useState(previewQuote);
  if (previewQuote && previewQuote !== previewRev) {
    setPreviewRev(previewQuote);
    setQuote(previewQuote);
  }
  const [selectedOptionals, setSelectedOptionals] = useState([]);
  const [localStatus, setLocalStatus] = useState(null); // 'accepted' | 'declined'
  const [expanded, setExpanded] = useState(false);
  // Accepting is irreversible from the customer's side — it flips the quote's
  // status, recomputes the totals and advances the job to Approved. It used to
  // happen on a single tap of a button that sits in the sticky bar from the
  // moment the page opens, so a mis-tap while scrolling ordered the house.
  const [sheet, setSheet] = useState(null);          // 'accept' | 'decline'
  const [declineReason, setDeclineReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [decisionError,setDecisionError]=useState('');
  const tailRef = useRef(null);

  // ── Jumping from the plan to a line ──────────────────────────────────────
  // One node per window group, registered as it renders. `flashKey` is what
  // stops the landing being disorienting: scrolling someone to a card that
  // looks exactly like its neighbours leaves them hunting for what moved.
  const groupNodes = useRef(new Map());
  const [flashKey, setFlashKey] = useState(null);

  const flashTimer = useRef(null);
  const [planHighlight, setPlanHighlight] = useState(null);
  // The details rail starts folded, and only on a phone: the CSS reveals it
  // unconditionally once there is a column to put it in.
  const [railOpen, setRailOpen] = useState(false);

  // Light is the quote. The glass skin is there for anyone who wants it and is
  // remembered per device, but it is not what a quote arrives as: paper is what
  // this document is, it is what prints, and it is the one a customer is least
  // likely to be surprised by when they open a link from a text message.
  // Deliberately NOT keyed off prefers-color-scheme — a phone in night mode
  // should not silently change what someone's quote looks like.
  const [darkSkin, setDarkSkin] = useState(() => {
    try { return localStorage.getItem('lusso_quote_skin') === 'dark'; } catch { return false; }
  });
  // The class goes on <html>, not on a wrapper div, for the same reason the
  // app's own glass does: the wallpaper is a fixed layer at z-index -1, and an
  // in-flow background on <body> paints on top of it and hides it entirely.
  // Only <html> can put the fallback colour behind the photo.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('quote-skin');
    root.classList.toggle('quote-skin-dark', darkSkin);
    return () => root.classList.remove('quote-skin', 'quote-skin-dark');
  }, [darkSkin]);
  const toggleSkin = () => setDarkSkin(d => {
    const next = !d;
    try { localStorage.setItem('lusso_quote_skin', next ? 'dark' : 'light'); } catch { /* private mode */ }
    return next;
  });
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  const jumpToGroup = (key) => {
    const node = groupNodes.current.get(key);
    if (!node) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    setFlashKey(key);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashKey(null), 1900);
  };

  const [lookup, setLookup] = useState({kind:'loading'});
  const [loadAttempt, setLoadAttempt] = useState(1);
  const [supportId] = useState(() => uuidv4());
  const [diagnostics] = useState(() => createQuoteDiagnostics(supabase, {
    build: typeof __BUILD_SHA__ === 'undefined' ? 'dev' : __BUILD_SHA__,
  }));
  const hadFailure=useRef(false);
  const supportReference=`QL-${supportId.slice(0,8).toUpperCase()}`;
  useEffect(() => {
    if (isStaffPreview && (previewQuote || getQuote(id))) return;
    const controller=new AbortController();
    let cancelled=false;
    const report=(kind,result={})=>{
      if(isStaffPreview)return;
      diagnostics.record({quoteId:id,supportId,kind,attempt:loadAttempt,status:result.status,code:result.code});
      void diagnostics.flush(id,token);
    };
    async function run() {
      if(!token){setLookup({kind:'missing_token'});report('missing_token');return;}
      if(!supabase){setLookup({kind:'request_failed'});report('request_failed');return;}
      setLookup({kind:'loading'});
      const result=await loadPublicQuote(supabase,id,token,{signal:controller.signal});
      if(cancelled)return;
      setLookup(result);
      if(result.kind==='loaded') {
        setQuote(result.quote);
        if(['Draft','Expired'].includes(result.quote.status))report('unavailable');
        else if(hadFailure.current)report('recovered');
        else void diagnostics.flush(id,token);
      } else {hadFailure.current=true;report(result.kind,result);}
    }
    void run();
    const onOnline=()=>{void diagnostics.flush(id,token);};
    window.addEventListener('online',onOnline);
    return ()=>{cancelled=true;controller.abort();window.removeEventListener('online',onOnline);};
  },[id,token,isStaffPreview,previewQuote,loadAttempt,diagnostics,supportId]);
  const retryLookup=()=>{setLookup({kind:'loading'});setLoadAttempt(n=>n+1);};

  // The customer's own device has no localStorage copy of the customer record,
  // and `customers` isn't readable with the anon key — so without this every
  // real customer was greeted as "Valued customer", saw "quotation for you" as
  // the heading, and had an empty name/email attached to their acceptance.
  // Only staff previewing the page ever saw their own data. This RPC returns
  // just the name, email addresses and phone for the customer this quote belongs to.
  const [remoteCustomer, setRemoteCustomer] = useState(null);
  useEffect(() => {
    if (!supabase || !id || getCustomer(quote?.customerId)) return;
    let cancelled = false;

    if (!token) return;
    supabase.rpc('get_public_quote_customer', { p_id: id, p_token: token })
      .then(({ data, error }) => { if (!cancelled && !error && data) setRemoteCustomer(data); });
    return () => { cancelled = true; };
  }, [id, token, quote?.customerId]);

  // A quote that has already been accepted must come back with the customer's
  // own choices ticked. Starting from an empty array showed someone revisiting
  // their accepted quote "0 of 8 options" and a total that didn't match what
  // they'd agreed to. Adjusted during render rather than in an effect (React's
  // "reset state when a prop changes" pattern) so the first paint is already
  // correct instead of flashing the wrong total.
  const [seededFor, setSeededFor] = useState(null);
  if (quote?.id && seededFor !== quote.id) {
    setSeededFor(quote.id);
    let localChoices = null;
    try { localChoices = readQuoteChoiceDraft(window.localStorage, quoteChoiceDraftKey(id, token, isStaffPreview), quote); } catch { /* storage unavailable */ }
    const saved = localChoices ?? quote.selectedLineItemIds;
    if (Array.isArray(saved) && (saved.length || localChoices !== null)) {
      setSelectedOptionals(saved);
    } else {
      // Nothing chosen yet, so open on the defaults the quote was built with.
      // A quote that is all "choose one" with no default opens at a total
      // missing every window — the customer reads a price that was never the
      // price of the job, and has to tick twelve boxes to find the real one.
      const defaults = (quote.lineItems || [])
        .filter(li => li.preselected && (li.type === 'Optional' || li.type === 'Multiple Choice'))
        .map(li => li.id);
      if (defaults.length) setSelectedOptionals(defaults);
    }
  }

  // MUST stay above the early returns below. A customer's browser has no
  // local copy of the quote, so the first render has no quote and bails out to
  // the 404 screen; the fetch then resolves and the full page renders. Any
  // hook declared past those returns runs only on that second pass, and React
  // throws #310 — "rendered more hooks than during the previous render" — and
  // unmounts the page to a blank screen. Staff never saw it: getQuote() finds
  // the quote in localStorage on the first render, so the early return never
  // happens and the hook count never changes.
  const [pdfBusy, setPdfBusy] = useState(false);
  useEffect(() => {
    if (!quote?.id || seededFor !== quote.id) return;
    try { saveQuoteChoiceDraft(window.localStorage, quoteChoiceDraftKey(id, token, isStaffPreview), quote, selectedOptionals); } catch { /* storage unavailable */ }
  }, [quote, seededFor, id, token, isStaffPreview, selectedOptionals]);

  const isFirstOpen = !quote?.firstOpenedAt;
  const { trackAccept, trackDecline } = useQuoteTracking((!isStaffPreview && quote) ? id : null, isFirstOpen, token);

  if (!quote) {
    const shell = (body) => (
      <div style={{ minHeight:'100vh', background:T.page, fontFamily:T.font, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
        <div style={{textAlign:'center',maxWidth:440}} aria-live="polite">{body}</div>
      </div>
    );
    const retryButton=<button type="button" onClick={retryLookup} style={{marginTop:20,padding:'12px 24px',border:0,borderRadius:8,background:T.accent,color:T.onAccent,cursor:'pointer',font:'inherit'}}>Try again</button>;
    const reference=<p style={{color:T.stone,marginTop:20,fontSize:12}}>If you contact Lusso, please quote reference {supportReference}.</p>;
    if(!isStaffPreview && !token)return shell(<>
      <h1 style={{fontSize:28,fontWeight:400,color:T.ink}}>Incomplete link</h1>
      <p style={{color:T.stone,marginTop:12}}>Part of this quote link is missing. Open the button in the original quote email, or ask Lusso to send the link again.</p>
      {reference}
    </>);
    if(lookup.kind==='loading')return shell(<>
      <p role="status" style={{color:T.stone}}>Loading your quote…</p>
    </>);
    if(['offline','timeout','request_failed'].includes(lookup.kind))return shell(<>
      <h1 style={{fontSize:28,fontWeight:400,color:T.ink}}>{lookup.kind==='offline' ? 'You appear to be offline' : 'We couldn’t load your quote'}</h1>
      <p style={{color:T.stone,marginTop:12}}>{lookup.kind==='offline' ? 'Check your internet connection, then try again.' : 'There was a temporary connection or service problem. Please try again.'}</p>
      {retryButton}{reference}
    </>);
    return shell(<>
      <h1 style={{fontSize:28,fontWeight:400,color:T.ink}}>We couldn’t open this link</h1>
      <p style={{color:T.stone,marginTop:12}}>Open the button in your original quote email. If it still won’t open, contact Lusso so we can check the link.</p>
      {retryButton}{reference}
    </>);
  }

  // Offline / not-yet-sent quotes must not be visible on the public link.
  if (!isStaffPreview && (quote.status === 'Draft' || quote.status === 'Expired')) {
    return (
      <div style={{ minHeight: '100vh', background: T.page, fontFamily: T.font, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div style={{ textAlign: 'center', maxWidth: 420 }}>
          <p style={{ fontSize: 40, fontWeight: 300, color: T.mist, margin: 0 }}>Unavailable</p>
          <p style={{ color: T.stone, marginTop: 8 }}>This quote isn’t currently available to view. Please contact us and we’ll send you an up-to-date version.</p>
          <p style={{color:T.stone,marginTop:16,fontSize:12}}>Reference {supportReference}</p>
        </div>
      </div>
    );
  }

  const customer  = getCustomer(quote.customerId) || remoteCustomer;
  const isExpired = quote.expiryDate && isPast(new Date(quote.expiryDate));
  const accepted  = localStatus === 'accepted' || quote.status === 'Accepted';
  const declined  = localStatus === 'declined' || quote.status === 'Declined';
  const locked    = isExpired || accepted || declined || Boolean(quote.superseded);

  const gstRate = quote.gstRate || 10;
  const totals = computeQuoteTotals(
    quote.lineItems, quote.depositType, quote.depositValue, gstRate, quote.includesGST,
    selectedOptionals, quote.discountType, quote.discountValue, quote.motorisationPresets,
    quote.motorisationApproval,
  );

  // ── How GST is presented ─────────────────────────────────────────────────
  // `includesGST` means GST is ADDED on top (the Xero-exclusive convention), so
  // every figure computeQuoteTotals and linePricing return is already ex-GST.
  // Lines, discounts and the subtotal are shown exactly as they come: ex-GST,
  // the way the invoice that follows is written, with GST added once at the
  // bottom as its own row.
  //
  // The headline total stays GST-INCLUSIVE and says so. That is the number
  // being accepted and the number that gets paid, and under the single-price
  // rule it has to be stated at least as prominently as the components above
  // it — which is why it is the 28px figure at the foot of the summary and the
  // figure in the sticky bar, while the ex-GST rows are 13.5px.
  //
  // Nothing here feeds back into what gets saved: computeQuoteTotals still
  // owns the maths and totals.total is still GST-inclusive.
  const ex = (amount) => Number(amount || 0);

  // ── Build room sections from the real line items ─────────────────────────
  // One heading per room, with the windows in it lettered A / B / C beneath.
  // Those letters are not invented here: the plan takeoff writes them into the
  // location itself ("Bed 5 A"), and that string travels through the measure
  // sheet and onto the purchase order — so the letter the customer reads is the
  // same one the installer is standing in front of. groupByRoom takes the
  // room and the letter back apart for display and never renumbers them.
  // Remotes and chargers are resolved once, here, and everything below (rooms,
  // summary, plan join, totals) reads `items`.
  //
  // On a quote where staff accepted the suggestion they are already real lines
  // and this is a no-op. Where nobody was asked yet, or they said no, the gate
  // (quote.motorisationApproval) keeps them off the customer's quote entirely —
  // the total shown here is then the total the server computed and the one that
  // gets invoiced. And on a quote from before the ask the old behaviour stands:
  // derived from whichever motors the customer has live right now, so a quote
  // offering chain-or-battery at every window prices its handsets as they
  // decide instead of charging for motorisation nobody chose.
  const items = withMotorisationAccessories(quote.lineItems || [], selectedOptionals, quote.motorisationPresets, quote.motorisationApproval);
  // Only documents with bytes behind them. A record whose upload half-failed
  // would render as a link to nowhere on a customer's quote.
  const quoteDocuments = (quote.documents || []).filter(d => d?.path);
  const contentRows=quoteContentRows({...quote,lineItems:items,documents:quoteDocuments});
  const requiredItems = items.filter(li => li.type === 'Required' || li.type === 'Part');
  const optionalItems = items.filter(li => li.type === 'Optional');
  const choiceItems   = items.filter(li => li.type === 'Multiple Choice');

  const isSelected = (li) => li.type === 'Required' || li.type === 'Part' || selectedOptionals.includes(li.id);

  // quoteSections is shared with the quote builder, so what a staff member
  // assembled is laid out here exactly as they saw it.
  const rooms = quoteSections(items);

  // ── Plan ↔ quote wiring ──────────────────────────────────────────────────
  // The plan's runs and the quote's lines are two views of the same windows,
  // joined on the location string the takeoff wrote into both. A run that finds
  // no line stays readable but isn't clickable: a plan that jumps you to the
  // wrong window is worse than one that doesn't jump at all.
  const itemsByLoc = new Map();
  items.forEach(li => {
    const k = normLoc(li.location);
    if (!k) return;
    if (!itemsByLoc.has(k)) itemsByLoc.set(k, []);
    itemsByLoc.get(k).push(li);
  });
  // Which on-screen window group each line belongs to, so a jump lands on the
  // whole window rather than on one line inside it.
  //
  // groupByRoom only makes `entry.key` unique WITHIN a room, so "Master Bedroom
  // A" and "Living Room A" are both `ref:A`. Keyed on that alone the ref map
  // collided across rooms and one room's unmount deleted another room's node,
  // which is why the first build of this jumped nowhere at all.
  const groupId = (room, entry) => `${room}::${entry.key}`;
  const groupKeyByItemId = new Map();
  rooms.forEach(r => r.entries.forEach(e => (e.items || []).forEach(li => groupKeyByItemId.set(li.id, groupId(r.room, e)))));

  const resolvePlanEntry = (entry) => {
    const matched = itemsByLoc.get(normLoc(entry.quoteLocation)) || itemsByLoc.get(normLoc(entry.label)) || [];
    const active = matched.filter(isSelected);
    const target = active[0] || matched[0] || null;
    // Price follows the live selection, exactly like every other figure on this
    // page. An unticked optional reads as what it is rather than as $0.
    const priced = active.reduce((s, li) => s + ex(linePricing(li).lineTotal), 0);
    return {
      matched,
      active,
      selectionControls: rooms.flatMap(r => r.entries).flatMap(e => e.blocks)
        .filter(block => (block.kind === 'choice' || block.kind === 'optional') && block.items.some(li => matched.some(m => m.id === li.id)))
        .map(block => {
          const diff = block.kind === 'choice' ? optionDiff(block.items.map(li => li.displayName || li.productNameSnapshot || '')) : null;
          return <div key={block.key} role={block.kind === 'choice' ? 'radiogroup' : undefined} aria-label={block.kind === 'choice' ? `Options for ${entry.label}` : undefined} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {block.items.map((li, i) => renderOptionCard({ item: { ...li, _group: block.items }, kind: block.kind,
              compact: true, titleOverride: /240\s*v/i.test(li.displayName || '') ? '240V motorised' : /battery|wirefree/i.test(li.displayName || '') ? 'Battery motorised' : /manual|wand|hand|chain/i.test(li.displayName || '') ? 'Manual' : diff ? diff.mids[i] : '', benefit: '' }))}
            {block.kind === 'choice' && !block.required && <button type="button" disabled={locked} className="quote-plan-control" onClick={() => clearChoice(block.items)}>Prefer none of these for now</button>}
          </div>;
        }),
      details: active.map(li => ({
        name: li.displayName || li.productNameSnapshot || entry.product || 'Window treatment',
        fabric: li.fabricColour || '',
        operation: li.operationType || li.control || '',
        description: li.description || '',
      })),
      title: active.length === 1
        ? (active[0].displayName || active[0].productNameSnapshot || entry.product || 'Window treatment')
        : active.length > 1
          ? `${active.length} items at this window`
          : matched.length ? 'Not added to your order' : (entry.product || 'Window treatment'),
      priceText: quote.priceDisplay === 'quote-total' ? '' : active.length ? money(priced) : '',
      targetKey: target ? (groupKeyByItemId.get(target.id) || null) : null,
    };
  };

  // Everything quoted that the drawing doesn't show: remotes, handsets, taking
  // the old blinds away. Without saying so, a plan missing them reads as a plan
  // missing something.
  const planLocs = new Set((quote.planSnapshot?.schedule || []).map(e => normLoc(e.quoteLocation || e.label)).filter(Boolean));
  // Only worth saying once the join is actually working. On a snapshot captured
  // before the labels and the locations were the same string — every one taken
  // before today — nothing matches, and an ungated version of this would tell
  // the customer their entire quote is missing from the plan.
  const planJoined = items.some(li => planLocs.has(normLoc(li.location)));
  const offPlanNames = !planJoined ? [] : [...new Set(
    items.filter(li => isSelected(li) && !planLocs.has(normLoc(li.location)))
      .map(li => li.displayName || li.productNameSnapshot)
      .filter(Boolean),
  )];

  // Blocks the customer has to answer before they can accept. Without this a
  // quote offering "manual / battery motor / hardwired" could be accepted with
  // none of them picked, and the order that came out the other side was
  // missing a decision nobody had made.
  const unansweredRequired = unansweredChoices(rooms, selectedOptionals);

  // ── Decision state, per room ───────────────────────────────────────────────
  // One pass over the same rooms → entries → blocks the page renders, so the
  // heading, the contents panel, the "next decision" jump and the review sheet
  // all count the same things. Anything that disagreed with the total bar
  // would be worse than not saying it.
  //
  // `open` counts every unanswered choice, not only the required ones. The
  // required set still governs whether Accept unlocks — that is a contract and
  // is left alone — but for FINDING your way around, a choice nobody has
  // answered is a thing to go back to whether or not it blocks the button.
  const roomStats = rooms.map(({ room, entries }) => {
    const blocks    = entries.flatMap(e => (e.blocks || []).map(b => ({ b, entry: e })));
    const choices   = blocks.filter(x => x.b.kind === 'choice');
    const optionals = blocks.filter(x => x.b.kind === 'optional');
    const open      = choices.filter(x => !x.b.items.some(li => selectedOptionals.includes(li.id)));
    return {
      room,
      entryCount:  entries.length,
      choices:     choices.length,
      chosen:      choices.length - open.length,
      open:        open.length,
      optionals:   optionals.length,
      added:       optionals.filter(x => selectedOptionals.includes(x.b.items[0]?.id)).length,
      openKeys:    open.map(x => groupId(room, x.entry)),
      anchorKey:   entries.length ? groupId(room, entries[0]) : null,
      // The wording is shared with the quote builder so the two cannot
      // describe the same room differently.
      status:      roomDecisionStatus(entries, selectedOptionals),
    };
  });

  /** The one fact worth putting next to a room name, and how loud to say it. */
  const roomStatus = (st) => ({ text: st.status.text, tone: st.status.open ? T.bronze : T.stone });

  /**
   * A choice block, named the way the page names it.
   *
   * The blocked-accept message asked the customer to "choose an option under
   * ${g.title}" — and a block has no `title`, only an `eyebrow` and its items,
   * so every one of those sentences went out with a hole where the name should
   * be. The shared half of the option names is the same heading the block is
   * printed under, which is the thing they would be looking for.
   */
  const choiceLabel = (b) => {
    const names = (b.items || []).map(li => li.displayName || li.productNameSnapshot || '').filter(Boolean);
    return optionDiff(names)?.shared || names[0] || 'one of the alternatives';
  };

  // Every unanswered choice on the quote, in the order they appear on it, so
  // "next decision" walks the page from the top rather than jumping about.
  const openDecisionKeys = roomStats.flatMap(st => st.openKeys);

  // What the customer is about to agree to, in the order they read it. The
  // confirm sheet listed every live line flat, so a twelve-line order arrived
  // as twelve rows with the room repeated down the right of each one; grouped,
  // it is the quote they just worked through, shortened.
  // Each surviving line remembers what kind of decision put it here, so the
  // confirm sheet and the PDF can say "you chose this" rather than presenting
  // a choice the customer made and a line that was never in question as the
  // same thing. The shape stays a list of line items — the sheet reads them
  // directly — with the decision hung off two underscore fields.
  // EVERY quoted line, each remembering what kind of decision it was and
  // which way it went. The document wants both halves — what was taken and
  // what was turned down — and the confirm sheet wants only what is being
  // bought, so one derivation serves both and they cannot disagree.
  const reviewRooms = rooms
    .map(({ room, entries }) => ({
      room,
      lines: entries.flatMap(e => (e.blocks || []).flatMap(b => b.items
        .map(li => ({ ...li, _kind: b.kind, _groupSize: b.items.length, _taken: isSelected(li) })))),
    }))
    .filter(r => r.lines.length);

  /** Only what the customer is actually buying — the confirm sheet's view. */
  const acceptedRooms = reviewRooms
    .map(r => ({ room: r.room, lines: r.lines.filter(l => l._taken) }))
    .filter(r => r.lines.length);

  /** What to print under a line to show it was the customer's decision. */
  const decisionNote = (li) => {
    if (li._kind === 'choice') return `Chosen from ${li._groupSize} options`;
    if (li._kind === 'optional') return 'Optional extra, added';
    return '';
  };

  // ── Take-away copies ──────────────────────────────────────────────────────
  // Built from the SELECTION as it stands, not from the page: a customer who
  // tries the battery option and saves a copy, then tries the chain one and
  // saves another, gets two documents that each say what they were looking at.
  const quoteSnapshot = () => ({
    quoteNumber:  quoteReference(quote),
    revision: quoteVersion(quote).revision,
    customerName: customer?.name || '',
    title:        `${settings.businessName} quotation for ${customer?.name || 'you'}`,
    siteAddress:  quote.siteAddress || '',
    issued:       quote.createdAt ? fmtDate(quote.createdAt) : '',
    expiry:       quote.expiryDate ? fmtDate(new Date(quote.expiryDate)) : '',
    rooms: reviewRooms.map(r => ({
      room: r.room,
      lines: r.lines.map(li => ({
        // Trimmed on the way out: a room typed as "Board room A " on one line
        // and "Board room A" on the next is invisible on screen and prints as
        // a crooked gap in the document.
        id:       li.id,
        name:     String(li.displayName || li.productNameSnapshot || 'Window treatment').trim(),
        location: String(li.location || '').trim(),
        note:     li._taken ? decisionNote(li) : '',
        taken:    li._taken,
        quantity: Number(li.quantity) || 1,
        total:    ex(linePricing(li).lineTotal),
      })),
    })),
    summaryRows: summaryRows.map(r => ({ label: r.label, value: r.value })),
    total:       figures.total,
    gstSuffix:   figures.gstSuffix || '',
    // The same sentence the total bar shows, so the document and the screen
    // agree about how much of the quote was the customer's to decide.
    selectionNote,
    depositNote: depoLabel ? `A ${depoLabel} deposit (${figures.deposit}) confirms your order.` : '',
    terms:       quote.termsAndConditions || '',
    textItems:   quote.textItems || [],
    documents: quoteDocuments.map(doc=>({...doc,url:quoteDocUrl(doc)})),
    contentRows:contentRows.map(row=>row.kind==='price'?{kind:'price',key:row.key,room:row.room,itemIds:row.entry.items.map(item=>item.id)}:{kind:row.kind,item:row.kind==='document'?{...row.item,url:quoteDocUrl(row.item)}:row.item}),
    priceDisplay: quote.priceDisplay || 'all',
    footer:      [settings.businessName, settings.businessPhone, settings.businessEmail].filter(Boolean).join('  ·  '),
    formatMoney: money,
  });

  const handleDownloadPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    // Both controls export only this customer document. The browser retains
    // its real layout and offers Save as PDF, without capturing staff overlays.
    try { await downloadQuotePdf(quoteSnapshot(),quoteDocumentRef.current); }
    catch { window.alert('Could not prepare the quote PDF. Please try again.'); }
    finally { setPdfBusy(false); }
  };

  /**
   * The quote's contents, as a thing you can steer by.
   *
   * One component, two homes: parked beside the quote on a wide screen, and
   * raised as a sheet from the total bar on a narrow one. A customer with
   * twelve decisions spread over five rooms and nine screens of scrolling had
   * no way to see where they were, what was left, or how to get back to it.
   */
  const renderNavList = (onNavigate) => (
    <nav aria-label="Quote contents" style={{ display: 'grid', gap: 1 }}>
      <p style={{ ...fieldLabel, margin: '0 0 8px' }}>Contents</p>
      {roomStats.map((st) => {
        const status = roomStatus(st);
        return (
          <button
            key={st.room}
            type="button"
            // Land on what this room still wants, or on the room itself once
            // it wants nothing.
            onClick={() => { jumpToGroup(st.openKeys[0] || st.anchorKey); onNavigate?.(); }}
            style={{
              display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10,
              width: '100%', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer',
              background: st.open ? T.well : 'none',
              border: 'none', borderRadius: 9, padding: '8px 10px', margin: 0,
            }}
          >
            <span style={{ fontSize: 13.5, color: T.ink, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.room}</span>
            <span style={{ fontSize: 11, color: status.tone, whiteSpace: 'nowrap' }}>{status.text}</span>
          </button>
        );
      })}
      <div style={{ marginTop: 10, paddingTop: 12, borderTop: `0.5px solid ${T.mist}`, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
          <span style={fieldLabel}>Total{quote.includesGST ? ' inc GST' : ''}</span>
          <span style={{ fontSize: 17, fontWeight: 300, letterSpacing: '-0.3px', color: T.ink }}>{figures.total}</span>
        </div>
        {openDecisionKeys.length > 0 && (
          <button
            type="button"
            onClick={() => { jumpToGroup(openDecisionKeys[0]); onNavigate?.(); }}
            style={{
              width: '100%', fontFamily: 'inherit', fontSize: 12, cursor: 'pointer',
              background: 'none', border: `0.5px solid ${T.bronze}`, color: T.bronze,
              borderRadius: 999, padding: '8px 12px', textAlign: 'center',
            }}
          >
            {openDecisionKeys.length} still to choose →
          </button>
        )}
      </div>
    </nav>
  );

  const selectableIds = [...optionalItems, ...choiceItems].map(li => li.id);
  const selectedCount = selectableIds.filter(sid => selectedOptionals.includes(sid)).length;
  const progress = quoteSelectionProgress(rooms, selectedOptionals);
  const selectionRows = [
    ...(progress.choiceCount ? [{ label: 'Choices made', value: `${progress.choicesMade} of ${progress.choiceCount}` }] : []),
    ...(progress.extraCount ? [{ label: 'Optional extras added', value: `${progress.extrasAdded} of ${progress.extraCount}` }] : []),
  ];
  const selectionNote = selectionRows.map(r => `${r.value} ${r.label.toLowerCase()}`).join(' · ');
  const selectedLabel = progress.choiceCount
    ? `${progress.choicesMade} of ${progress.choiceCount} choices made${progress.extrasAdded ? ` · ${progress.extrasAdded} extra${progress.extrasAdded === 1 ? '' : 's'} added` : ''}`
    : selectionNote;
  // A quote with nothing to add and nothing to choose between should not talk
  // about options at all — "0 of 0" and an invitation to toggle things read as
  // though something is missing from the page.
  const hasOptions = selectableIds.length > 0;

  // Summary rows — reconcile per-line + quote-level discounts.
  const activeItems = items.filter(isSelected);
  // GST-free lines are excluded from the GST base, which made the summary look
  // like it was charging the wrong rate — 10% of the subtotal didn't match the
  // GST line and nothing on the page said why.
  const gstFreeTotal = activeItems
    .filter(li => li.taxable === false)
    .reduce((sum, li) => sum + linePricing(li).lineTotal, 0);
  // Every summary figure ex-GST, straight off computeQuoteTotals, so the ladder
  // is plain addition the customer can follow:
  //   items − discounts = totals.subtotal, + GST = totals.total.
  const lineDiscountEx  = activeItems.reduce((s, li) => s + ex(linePricing(li).discountTotal || 0), 0);
  const quoteDiscountEx = ex(totals.discount);
  // What the lines came to before anything came off them. Derived from the
  // subtotal OUTWARDS rather than re-summed from the lines, so "items less the
  // discounts" cannot disagree with the figure GST is then charged on.
  const itemsEx = ex(totals.subtotal) + lineDiscountEx + quoteDiscountEx;

  const rowLabel = { fontSize: 13.5, color: T.graphite };
  const rowValue = { fontSize: 13.5, fontWeight: 500, color: T.ink, whiteSpace: 'nowrap' };
  const summaryRows = [];
  const hasDiscount = lineDiscountEx > 0 || quoteDiscountEx > 0;
  // "Items" rather than a second "Subtotal": with GST added below, the row the
  // discounts come off and the row GST is charged on are two different
  // numbers, and calling both of them Subtotal is how a customer ends up
  // reading the same word twice against different figures.
  if (hasDiscount) {
    summaryRows.push({ label: 'Items', value: money(itemsEx), lStyle: rowLabel, vStyle: rowValue });
  }
  if (lineDiscountEx > 0) summaryRows.push({ label: 'Package discount', value: '−' + money(lineDiscountEx), lStyle: rowLabel, vStyle: { ...rowValue, color: T.bronze } });
  if (quoteDiscountEx > 0) summaryRows.push({ label: quote.discountLabel || (quote.discountType === 'Percentage' ? `Discount (${quote.discountValue}%)` : 'Discount'), value: '−' + money(quoteDiscountEx), lStyle: rowLabel, vStyle: { ...rowValue, color: T.bronze } });
  // The base GST is charged on, then GST itself — an addend now, not a
  // disclosure, so the three rows add up to the total printed underneath.
  // Only worth saying when there is GST to add: on a GST-free quote with no
  // discounts this would be the total written twice.
  if (quote.includesGST) {
    summaryRows.push({ label: 'Subtotal (ex GST)', value: money(ex(totals.subtotal)), lStyle: rowLabel, vStyle: rowValue });
    summaryRows.push({ label: `GST (${gstRate}%)`, value: money(totals.gst), lStyle: rowLabel, vStyle: rowValue });
  } else if (hasDiscount) {
    summaryRows.push({ label: 'Subtotal', value: money(ex(totals.subtotal)), lStyle: rowLabel, vStyle: rowValue });
  }

  // ── Every figure this page quotes, derived once ───────────────────────────
  // The summary, the sticky bar, the confirm sheet and the accepted state all
  // read from here. Each of them used to format `totals` itself, which is how
  // one page could end up quoting two different numbers for one selection.
  const figures = {
    total:    money(totals.total),
    deposit:  money(totals.deposit),
    balance:  money(Math.max(0, totals.total - totals.deposit)),
    // The suffix that makes the headline total a lawful single price.
    gstSuffix: quote.includesGST ? ' inc GST' : '',
  };

  // ── Actions ──────────────────────────────────────────────────────────────
  const acceptable = !locked && selectedCount + requiredItems.length > 0 && unansweredRequired.length === 0;
  const listAnd = (parts) => parts.length < 2 ? (parts[0] || '')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const scrollToTail = () => requestAnimationFrame(() => tailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  const handleAccept = async () => {
    if (locked || busy) return;
    setBusy(true);
    // Staff preview (?preview=1) must never record tracking or mutate status —
    // show the confirmation locally only.
    if (!isStaffPreview) {
      // The RPC is authoritative — it saves the selections, recomputes the
      // totals and advances the job server-side. acceptQuote() only updates a
      // localStorage copy, so it does nothing on a customer's device and is
      // kept purely to keep a staff member's own browser in step.
      try { await trackAccept(customer?.name || '', customer?.email || '', selectedOptionals); }
      catch(error) { setDecisionError(error.message); setBusy(false); return; }
      acceptQuote(quote.id, { name: customer?.name || 'Customer', email: customer?.email || '' }, selectedOptionals);
    }
    setBusy(false); setSheet(null); setLocalStatus('accepted'); setExpanded(false); scrollToTail();
  };
  const handleDecline = async () => {
    if (locked || busy) return;
    setBusy(true);
    const reason = declineReason.trim();
    if (!isStaffPreview) {
      // The reason travels with the event and lands on the quote + the staff
      // email. The page never used to ask for one, so decline_reason was always
      // blank and nobody knew whether it was the price, the fabric or the wait.
      try { await trackDecline(reason); }
      catch(error) { setDecisionError(error.message); setBusy(false); return; }
      declineQuote(quote.id, reason);
    }
    setBusy(false); setSheet(null); setLocalStatus('declined'); setExpanded(false); scrollToTail();
  };
  // Picking a chip swaps the category and keeps whatever they have typed. It
  // used to overwrite the box outright, so anyone who wrote their reason first
  // and then tapped the nearest label lost what they wrote.
  const pickDeclineChip = (chip) => setDeclineReason(prev => {
    const current = leadingChip(prev);
    const rest = (current ? prev.slice(current.length).replace(/^:\s*/, '') : prev).trim();
    return rest ? `${chip}: ${rest}` : chip;
  });
  const askAccept  = () => { if (!acceptable) return; setDecisionError(''); setSheet('accept'); };
  const askDecline = () => { if (locked) return; setDecisionError(''); setDeclineReason(''); setSheet('decline'); };
  const reopen = () => setLocalStatus(null);

  const toggleOptional = (itemId) => { if (locked) return; setSelectedOptionals(p => p.includes(itemId) ? p.filter(x => x !== itemId) : [...p, itemId]); };
  const selectChoice = (gItems, itemId) => {
    if (locked) return;
    const otherIds = gItems.map(i => i.id).filter(x => x !== itemId);
    setSelectedOptionals(p => {
      const without = p.filter(x => !otherIds.includes(x));
      return without.includes(itemId) ? without.filter(x => x !== itemId) : [...without, itemId];
    });
  };
  const clearChoice = (gItems) => { if (locked) return; const ids = gItems.map(i => i.id); setSelectedOptionals(p => p.filter(x => !ids.includes(x))); };

  const pay = settings.paymentDetails || {};
  const reviewsUrl = googleReviewsLink(settings);
  const testimonials = settings.testimonials || [];
  const termsText = quote.termsAndConditions || settings.defaultTerms;
  const depoLabel = quote.depositType === 'Percentage' ? `${quote.depositValue}%`
    : quote.depositType === 'Fixed Amount' ? money(quote.depositValue) : null;

  // ── Trust, stated only where it is true ──────────────────────────────────
  // All of these render nothing when unset. None of them ship with a default:
  // a claim about the business on a customer's quote has to be one the business
  // actually made, which is why Settings starts empty rather than seeded.
  const trustPoints  = (settings.trustPoints || []).map(t => String(t || '').trim()).filter(Boolean);
  const warrantyText = String(settings.warrantyText || '').trim();
  const hasRating    = !!settings.googleRating;

  // ── Honest urgency ───────────────────────────────────────────────────────
  // The expiry is real — it is on the quote — so it gets said plainly and once.
  // The countdown only appears in the last week, when it is information rather
  // than pressure, and there is no timer, no "others are viewing", no scarcity
  // we would have to invent.
  const daysLeft = (!isExpired && quote.expiryDate)
    ? differenceInCalendarDays(new Date(quote.expiryDate), new Date())
    : null;
  const showCountdown = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
  const countdownText = daysLeft === 0 ? 'Last day' : daysLeft === 1 ? '1 day left' : `${daysLeft} days left`;
  const expiryReason  = String(settings.expiryReason || '').trim();

  // ── What happens next ────────────────────────────────────────────────────
  // The check-measure step is only promised when the quote actually contains a
  // size taken off the plan rather than off the window. Promising a visit we
  // aren't making is worse than not mentioning it.
  const hasUnmeasured = (quote.planSnapshot?.schedule || []).some(e => !e.measured);
  const leadWeeks = Number(settings.leadTimeWeeks) || null;
  const nextSteps = [
    {
      title: 'You accept this quote',
      body: 'Tap accept and we are notified straight away. Your selections are saved exactly as you left them.',
    },
    {
      title: depoLabel ? `You pay the ${depoLabel} deposit` : 'You pay the deposit',
      body: 'We call within one business day to go through it, or you can transfer it straight away using our account details on this page and we will match it to your order.',
    },
    ...(hasUnmeasured ? [{
      title: 'We check-measure on site',
      body: 'Some sizes on this quote were taken from the plan. We confirm every one of them at your place before anything is ordered, and tell you in writing if a price moves.',
    }] : []),
    {
      title: 'Your order is made',
      body: leadWeeks
        ? `Everything is made to your measurements. Allow about ${leadWeeks} week${leadWeeks === 1 ? '' : 's'} from the day your order is confirmed.`
        : 'Everything is made to your measurements. We will confirm the timing with you once your order is placed.',
    },
    {
      title: 'We install',
      body: 'Our own installers fit everything and take the packaging away with them. We book a time that suits you.',
    },
  ];

  // ── The soft exit ────────────────────────────────────────────────────────
  // Somebody who is unsure has two buttons in front of them, and one of them is
  // Decline. A question is the cheaper thing to offer, so it is offered first,
  // on whichever channel the business actually answers.
  const digits = (v) => String(v || '').replace(/[^\d+]/g, '');
  const askHref = settings.businessPhoneSms
    ? `sms:${digits(settings.businessPhoneSms)}?&body=${encodeURIComponent(`Hi, a question about quote ${quoteReference(quote)}: `)}`
    : settings.businessPhone ? `tel:${digits(settings.businessPhone)}`
    : settings.businessEmail ? `mailto:${settings.businessEmail}?subject=${encodeURIComponent(`Question about quote ${quoteReference(quote)}`)}`
    : '';

  // One measure for the header, the body and the sticky bar, so all three share
  // a left edge. It used to be 880 while the body shell is 1200, which put the
  // headline 165px to the right of the first line of the quote under it.
  // Inside the body column this is wider than the column, so it simply fills
  // it; the line lengths that matter are capped per block.
  const container = { maxWidth: 1200, margin: '0 auto', width: '100%', boxSizing: 'border-box' };
  const h3 = { margin: 0, fontWeight: 300, fontSize: 20, letterSpacing: '-0.3px', color: T.ink };

  // The staff-preview strip is sticky at the very top, so room headings have to
  // start below it or they stick underneath and are never seen. Zero for a
  // customer, who never gets that strip.
  const roomStickyTop = (isStaffPreview && !previewQuote) ? STAFF_STRIP_H : 0;

  // ── Option card ────────────────────────────────────────────────────────
  // Render ordinary keyed elements rather than declaring a component here.
  // A nested component gets a new identity on every focus/plan update: React
  // would remove the pressed card before its click/tap could finish.
  const renderOptionCard = ({ item, kind, compare = false, titleOverride = '', benefit = '', compact = false }) => {
    const on = isSelected(item);
    const fixed = kind === 'included';
    const choice = kind === 'choice';
    const { finalSell, lineTotal, preDiscountSell, discountTotal } = linePricing(item);
    const qty = Number(item.quantity) || 1;
    const round = choice || fixed ? 999 : 4;
    const clickable = !fixed && !locked;
    const desc = [item.description, item.customerNotes].filter(Boolean).join(' · ');
    // With a shared heading above, the card's own description is the heading
    // again in longer words. The benefit is the thing that is not said anywhere
    // else on the page.
    const cardBody = titleOverride
      ? [benefit, item.customerNotes].filter(Boolean).join(' · ')
      : desc;
    const toggle = () => (choice ? selectChoice(item._group, item.id) : toggleOptional(item.id));
    // Sizes are never shown to the customer, whatever the per-quote flag says.
    // A millimetre figure on a quote invites someone to check it against a tape
    // measure in their own hallway and query the quote over a number that is
    // ours to get right, and that the check-measure exists to confirm. It also
    // reads as a specification when what this page is for is a decision.
    const meta = (!quote.priceDisplay || quote.priceDisplay === 'all') && qty > 1 ? `${qty} of them` : '';
    // A GST-free line must say so. Labelling it like everything else is what
    // made the summary look as though it had the wrong GST on it.
    // "ex GST" under all 24 prices said once per card what the page already
    // says at the top and the total bar repeats at the bottom. GST-free is a
    // different matter — that one is a fact about THIS line and appears
    // nowhere else, so it stays.
    const gstNote = item.taxable === false ? 'GST free' : '';
    // Ex-GST, like every other line on the page. GST is added once, at the end.
    const shownTotal = ex(lineTotal);
    const shownUnit  = ex(finalSell);
    return (
      <div key={item.id} data-quote-print-block
        onClick={clickable ? toggle : undefined}
        // Keyboard support: these are the page's real controls, and they were
        // unreachable without a mouse — plain divs with an onClick, no role and
        // no tab stop, so nobody on a keyboard or screen reader could choose
        // anything at all.
        role={fixed ? undefined : (choice ? 'radio' : 'checkbox')}
        aria-checked={fixed ? undefined : on}
        aria-disabled={locked || undefined}
        tabIndex={clickable ? 0 : undefined}
        onKeyDown={clickable ? (e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); toggle(); }
        } : undefined}
        style={{
          display: 'flex', gap: compact ? 10 : compare ? 10 : 14, padding: compact ? 10 : 18, borderRadius: T.radius,
          ...(compare
            ? { flexDirection: 'column', alignItems: 'stretch', height: '100%' }
            : { alignItems: compact ? 'center' : 'flex-start', flexWrap: compact ? 'nowrap' : 'wrap' }),
          background: fixed ? 'transparent' : T.paperPure,
          // One hairline the whole way round. This used to carry a 2px
          // border-left as the accent, which at an 8px radius was merely a
          // stripe and at 14px tapers into a visible wedge where the thick
          // edge meets the thin one through the curve. Selection is already
          // said three other ways — the border goes to ink, the card lifts on
          // a shadow, and the control and its pill fill in — so the stripe was
          // a fourth that only cost us the corner.
          border: `0.5px solid ${on ? T.ink : T.mist}`,
          boxShadow: on && !fixed ? T.shadowCard : T.cardShadow,
          backdropFilter: fixed ? 'none' : T.frost, WebkitBackdropFilter: fixed ? 'none' : T.frost,
          cursor: fixed ? 'default' : (locked ? 'default' : 'pointer'),
          transition: `border-color 200ms ${T.ease}, box-shadow 200ms ${T.ease}`,
        }}>
        {/* Selection control — only for togglable items. Non-optional (included)
            lines have nothing to toggle, so no checkbox/tick is shown. */}
        {!fixed && (
          <div style={{
            flex: '0 0 auto', width: compact ? 20 : 24, height: compact ? 20 : 24, marginTop: 1, borderRadius: round,
            display: 'flex', alignItems: 'center', justifyContent: 'center', transition: `all 200ms ${T.ease}`,
            background: on ? T.accent : T.surface, border: `1px solid ${on ? T.accent : T.stone}`,
          }}>
            {choice && on
              ? <span style={{ width: 8, height: 8, borderRadius: 999, background: T.onAccent, display: 'block' }} />
              : (on ? <span style={{ fontSize: 12, lineHeight: 1, color: T.paper }}>✓</span> : null)}
          </div>
        )}
        {/* The 200px basis is a minimum WIDTH for the row layout, where this
            block sits beside the price. A compare card is a column, so along
            that axis the same basis is a minimum HEIGHT — 200px of box around
            ~120px of text, which is the dead band that opened up between the
            description and the price. Side by side the block should be exactly
            as tall as what is in it. */}
        <div style={compare
          ? { flex: '0 1 auto', minWidth: 0 }
          : { flex: compact ? '1 1 auto' : '1 1 200px', minWidth: 0 }}>
          {/* displayName is composed and stamped by the builder on save — the
              product type alone reads "Curtain", which tells the customer
              nothing about what they are buying. Older quotes saved before it
              existed fall back to the raw snapshot. */}
          {/* Inside a "choose one" the shared half of the name is already a
              heading over the block, so the card carries only its own half —
              and says what that half gets you instead of repeating the spec
              the heading just gave. */}
          <p style={{ margin: 0, fontSize: compact ? 13 : 16, lineHeight: 1.4, fontWeight: 500, color: on || fixed ? T.ink : T.graphite, textWrap: 'pretty' }}>
            {titleOverride || item.displayName || item.productNameSnapshot || 'Window treatment'}
          </p>
          {!compact && cardBody && <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.7, color: T.stone, textWrap: 'pretty' }}>{cardBody}</p>}
          {meta && <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.6, color: T.stone }}>{meta}</p>}
          {/* Only lines the customer can act on carry a state pill. Stamping
              "Included" on every fixed line said the same thing the whole page
              already says, once per row. */}
          {/* Only the chosen card says so. "Not selected" on every other one
              repeated what its own empty control already says, 18 times on a
              quote this size, and gave the thing you did NOT pick the same
              weight of furniture as the thing you did. */}
          {!compact && !fixed && on && (
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 7, marginTop: compare ? 8 : 12, padding: '5px 10px 5px 8px', borderRadius: 999,
              fontSize: 10, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase',
              background: on ? T.accent : 'transparent', border: on ? 'none' : `0.5px solid ${T.mist}`, color: on ? T.onAccent : T.stone,
            }}>
              <span style={{ width: 5, height: 5, borderRadius: 999, display: 'block', background: on ? T.bronze : T.mist }} />
              <span>{on ? 'Selected' : 'Not selected'}</span>
            </div>
          )}
        </div>
        {/* marginLeft:auto keeps the price hard right both inline on desktop and
            on its own wrapped line on a phone, where it used to float mid-card
            so no two prices lined up down the page. */}
        {quote.priceDisplay !== 'quote-total' && <div style={compare
          ? { textAlign: 'left', flex: '0 0 auto', marginTop: 'auto', paddingTop: 0 }
          : { textAlign: 'right', flex: '0 0 auto', marginLeft: 'auto' }}>
          {discountTotal > 0 && <div style={{ fontSize: 13, color: T.stone, textDecoration: 'line-through' }}>{money(ex(preDiscountSell * qty))}</div>}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, justifyContent: compare ? 'flex-start' : 'flex-end', flexWrap: 'wrap' }}>
            <span style={{ fontSize: compact ? 14 : 18, fontWeight: on ? 500 : 400, letterSpacing: '-0.2px', whiteSpace: 'nowrap', color: on ? T.ink : T.stone }}>{money(shownTotal)}</span>
          </div>
          {(!quote.priceDisplay || quote.priceDisplay === 'all') && (gstNote || qty > 1) && (
            <div style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.stone, marginTop: 4 }}>
              {gstNote}{qty > 1 ? `${gstNote ? ' · ' : ''}${money(shownUnit)} × ${qty}` : ''}
            </div>
          )}
          {discountTotal > 0 && (
            <div style={{ marginTop: 8, fontSize: 10.5, fontWeight: 500, letterSpacing: '0.06em', color: T.bronze }}>Discount −{money(ex(discountTotal))}</div>
          )}
        </div>}
      </div>
    );
  };

  const renderSupplement = row => row.kind==='text' ? (
    <section key={row.key} style={{marginTop:24}}>
      {row.item.heading && <h3 style={{...h3,margin:'0 0 10px'}}>{row.item.heading}</h3>}
      {row.item.body && <p style={{margin:0,whiteSpace:'pre-wrap',fontSize:14,lineHeight:1.8}}>{row.item.body}</p>}
    </section>
  ) : (
    <a key={row.key} href={quoteDocUrl(row.item)} target="_blank" rel="noreferrer" style={{display:'flex',alignItems:'center',gap:14,padding:'14px 16px',marginTop:18,border:`0.5px solid ${T.mist}`,borderRadius:T.radius,background:T.paperPure,fontSize:14,color:T.ink,textDecoration:'none'}}>
      <span style={{flex:1}}>{row.item.name || 'Document'}</span><span style={{fontSize:11,color:T.stone}}>{docKind(row.item)}{row.item.sizeBytes?` · ${formatBytes(row.item.sizeBytes)}`:''}</span><span aria-hidden="true">↗</span>
    </a>
  );

  // "Valid until" describes the document; "Pricing held until" describes what
  // the customer actually gets out of the date, which is that the number in
  // front of them is the number until then.
  const validityText = isExpired
    ? `Expired ${quote.expiryDate ? fmtDate(new Date(quote.expiryDate)) : ''}`
    : quote.expiryDate ? `Pricing held until ${fmtDate(new Date(quote.expiryDate))}` : 'No expiry';

  return (
    <div ref={quoteDocumentRef} data-quote-document style={{ minHeight: '100vh', background: T.page, position: 'relative' }}>
      {isStaffPreview && !previewQuote && (
        <div data-noprint="true" style={{ position: 'sticky', top: 0, zIndex: 50, background: T.raised, color: T.onRaised, height: STAFF_STRIP_H, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 10, padding: '0 10px 0 16px', fontSize: 11, fontWeight: 500, letterSpacing: '0.06em' }}>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Staff preview — this is the customer&rsquo;s view. No tracking or status changes are recorded.
          </span>
          {/* The way out. Sized as a real touch target because on a phone this
              is the only one there is. */}
          <button
            type="button" onClick={exitStaffPreview} aria-label="Close preview"
            style={{
              flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6,
              fontFamily: 'inherit', fontSize: 11.5, fontWeight: 600, letterSpacing: '0.04em',
              color: T.onRaised, background: 'transparent',
              border: `1px solid ${T.borderInverse}`, borderRadius: 999,
              minHeight: 32, padding: '0 12px', cursor: 'pointer',
            }}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
            Close
          </button>
        </div>
      )}

      <div style={{ fontFamily: T.font, background: 'transparent', color: T.graphite, WebkitFontSmoothing: 'antialiased', minHeight: '100%', display: 'flex', flexDirection: 'column', fontSize: 15 }}>

        {/* ── Header ─────────────────────────────────────────────────────── */}
        {/* The gutter lives on the inner measure, not on the header box, so the
            headline starts on the same vertical as the first line of the quote
            rather than 22px inside it. */}
        <header style={{ background: T.raised, color: T.onRaised, padding: '24px 0 30px', backdropFilter: T.frost, WebkitBackdropFilter: T.frost }}>
          <div style={{ ...container, padding: '0 22px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
              <img src="/brand/lusso-white.png" alt="Lusso" style={{ width: 124, height: 'auto', display: 'block' }} />
              {/* A quote is a thing people forward to a partner, take to a
                  builder, or sit on for a fortnight. Up here with the masthead
                  because that is where you look for the document's own
                  controls, and `data-noprint` so the buttons never appear on
                  the paper they produce. */}
              <div data-noprint="true" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button
                  type="button" title="Choose Save as PDF in the print dialog" onClick={handleDownloadPdf} disabled={pdfBusy}
                  style={{
                    fontFamily: 'inherit', fontSize: 11.5, letterSpacing: '0.02em', whiteSpace: 'nowrap',
                    padding: '7px 13px', borderRadius: 999, cursor: pdfBusy ? 'default' : 'pointer',
                    background: 'none', border: `0.5px solid ${T.borderInverse}`, color: T.onInverseMuted,
                  }}
                >
                  {pdfBusy ? 'Preparing…' : 'Download PDF'}
                </button>
                <button
                  type="button" onClick={handleDownloadPdf}
                  style={{
                    fontFamily: 'inherit', fontSize: 11.5, letterSpacing: '0.02em', whiteSpace: 'nowrap',
                    padding: '7px 13px', borderRadius: 999, cursor: 'pointer',
                    background: 'none', border: `0.5px solid ${T.borderInverse}`, color: T.onInverseMuted,
                  }}
                >
                  Print
                </button>
                <SkinToggle dark={darkSkin} onToggle={toggleSkin} />
              </div>
            </div>
            <div style={{ marginTop: 26 }}><Eyebrow color={T.bronzeRaised} dash={T.bronzeRaised}>Quotation {quoteReference(quote)}{quoteVersion(quote).revision>1 ? ` · Version ${quoteVersion(quote).revision}` : ''}</Eyebrow>{quote.superseded && <p role="status" style={{fontSize:13,marginTop:12}}>This is an earlier version. Please use the latest quote email to confirm your selections.</p>}</div>
            <h1 style={{ margin: '10px 0 0', fontWeight: 300, fontSize: 29, lineHeight: 1.2, letterSpacing: '-0.5px', color: T.paper, textWrap: 'pretty', maxWidth: '26ch' }}>
              {settings.businessName} quotation for {customer?.name || 'you'}
            </h1>
            {quote.siteAddress && <p style={{ margin: '12px 0 0', fontSize: 13.5, lineHeight: 1.7, color: T.onInverseMuted }}>{quote.siteAddress}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 20 }}>
              <span style={{ fontSize: 11, letterSpacing: '0.06em', padding: '6px 12px', border: `0.5px solid ${T.borderInverse}`, borderRadius: 999, color: T.onInverseMuted }}>Issued {fmtDate(quote.createdAt)}</span>
              <span style={{ fontSize: 11, letterSpacing: '0.06em', padding: '6px 12px', borderRadius: 999, border: `0.5px solid ${isExpired ? T.bronzeRaised : T.borderInverse}`, color: T.onInverseMuted }}>{validityText}</span>
              {/* Only in the last week, and only ever a count of days. */}
              {/* Bronze is the accent, but bronze type on ink measures 2.88:1,
                  so the colour goes on the hairline and the words stay on the
                  one colour that is legible against this header. */}
              {showCountdown && (
                <span style={{ fontSize: 11, letterSpacing: '0.06em', padding: '6px 12px', borderRadius: 999, border: `0.5px solid ${T.bronzeRaised}`, color: T.onInverseMuted }}>{countdownText}</span>
              )}
            </div>
            {expiryReason && !isExpired && (
              <p style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.6, color: T.onInverseMuted, maxWidth: '52ch' }}>{expiryReason}</p>
            )}
          </div>
        </header>

        {/* ── Body: the quote, with who it is between alongside it ──────── */}
        {/* The From/For pair used to sit between the header and the first
            word of the quote, so the first thing a customer scrolled past was
            our postal address and ABN. It is reference material: true, needed,
            and not what they opened the link to read. On a wide screen it now
            runs down the right as a rail; on a phone, where there is no right,
            it falls to the bottom and starts folded. */}
        <div className="quote-shell">
          <div className="quote-main">
        {/* ── Intro message ──────────────────────────────────────────────── */}
        {/* Written per quote in the builder under a field literally labelled
            "Introduction Message (customer-facing)" — and rendered, until now,
            only on the internal staff view. */}
        {quote.introMessage && (
          <div style={{ ...container, padding: '28px 22px 0' }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.75, color: T.graphite, maxWidth: '62ch', whiteSpace: 'pre-wrap' }}>
              {quote.introMessage}
            </p>
          </div>
        )}

        {/* ── Options ────────────────────────────────────────────────────── */}
        <div data-quote-room-list style={{ ...container, padding: '34px 22px 0' }}>
          <div style={{ borderTop: `2px solid ${T.bronze}`, paddingTop: 16, maxWidth: '60ch' }}>
            {/* Only call this section "options" when there is something to
                choose. On a quote with no optionals and no alternatives, "Your
                options" promised a decision the page never offered. */}
            <h2 style={{ margin: 0, fontWeight: 300, fontSize: 21, letterSpacing: '-0.3px', color: T.ink }}>
              {hasOptions ? 'Your options' : 'What we\u2019ve quoted'}
            </h2>
            <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.7, color: T.graphite }}>
              Everything below is quoted for your rooms.{hasOptions ? ' Toggle the pieces you want, or choose between treatments where we have offered alternatives, and your total updates as you go.' : ''}{quote.includesGST ? ' Prices are shown excluding GST; GST is added once in the summary at the end.' : ''}
            </p>
          </div>


          {contentRows.map(contentRow => {
            if(contentRow.kind!=='price')return renderSupplement(contentRow);
            const {room,entry}=contentRow,entries=[entry],roomIdx=rooms.findIndex(value=>value.room===room);
            // "Optional — add if you want it" on three optionals in a row said
            // it three times. Label the start of a run, not every line in it.
            let lastEyebrow = '';
            const status = roomStatus(roomStats[roomIdx]);
            return (
            <section key={contentRow.key} data-quote-room-item={room} style={{ marginTop: contentRow.showRoomHeading ? 38 : 18 }}>
              {/* The room name stays put while its items scroll under it.
                  A long room ran well past a screen, and the only way to tell
                  which room you were reading was to scroll back up to it.

                  It is cut from the same material as the cards it labels —
                  surface, rim, frost and radius, straight off `card`. The
                  first attempt was a full-bleed band of page colour fading to
                  transparent, and it read as a fault rather than a material:
                  square corners run out to the viewport edges, and the fade
                  leaves a visible hem part-way down wherever the thing behind
                  it is darker than the page. Glass needs a shape and a rim to
                  be glass. With them it is the one element allowed to float
                  over the quote, so it needs no rule under it either. */}
              {contentRow.showRoomHeading && <StickyQuoteRoomHeading room={room} top={roomStickyTop+8} style={{
                position: 'sticky', top: roomStickyTop + 8, zIndex: 3,
                background: T.surface,
                border: `0.5px solid ${T.mist}`,
                borderRadius: T.radius,
                boxShadow: T.cardShadow,
                backdropFilter: T.frost, WebkitBackdropFilter: T.frost,
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 16, flexWrap: 'wrap', padding: '9px 16px', marginBottom: 18,
              }}>
                <h3 style={{ ...h3, fontSize: 17 }}>{room}</h3>
                {/* "2 items" was a fact about the quote. What someone scrolling
                    a five-room quote needs is whether this room still wants
                    something from them. */}
                <span style={{ fontSize: 11, color: status.tone, whiteSpace: 'nowrap' }}>{status.text}</span>
              </StickyQuoteRoomHeading>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {entries.map(entry => (
                  <div
                    key={entry.key}
                    ref={node => { const gid = groupId(room, entry); if (node) groupNodes.current.set(gid, node); else groupNodes.current.delete(gid); }}
                    // Lights up briefly when the plan sends someone here, and
                    // lights the matching run on the plan on the way back.
                    onMouseEnter={() => setPlanHighlight(normLoc(entry.items?.[0]?.location))}
                    onMouseLeave={() => setPlanHighlight(null)}
                    onFocus={() => setPlanHighlight(normLoc(entry.items?.[0]?.location))}
                    onBlur={() => setPlanHighlight(null)}
                    style={{
                      display: 'flex', alignItems: 'flex-start', gap: 14,
                      scrollMarginTop: 80, scrollMarginBottom: 110,
                      borderRadius: 10, padding: 6, margin: -6,
                      boxShadow: flashKey === groupId(room, entry) ? `0 0 0 2px ${T.bronze}` : '0 0 0 0 rgba(0,0,0,0)',
                      transition: `box-shadow 420ms ${T.ease}`,
                    }}
                  >
                    <RefBadge>{entry.ref}</RefBadge>
                    <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {entry.blocks.map(block => {
                        const isChoice = block.kind === 'choice';
                        // One alternative is not a comparison — a group of one
                        // keeps the ordinary full-width row.
                        const side = isChoice && block.items.length > 1;
                        const anyPicked = block.items.some(i => selectedOptionals.includes(i.id));
                        // A choice block always keeps its label — each one is
                        // a separate decision, even back to back.
                        const showEyebrow = !!block.eyebrow && (isChoice || block.eyebrow !== lastEyebrow);
                        lastEyebrow = block.eyebrow;
                        // What the options share, lifted into a heading, so each
                        // card is left holding only the word that decides it.
                        const diff = side
                          ? optionDiff(block.items.map(li => li.displayName || li.productNameSnapshot || ''))
                          : null;
                        const sharedDesc = diff
                          ? descriptionTail(
                              optionDiff(block.items.map(li => li.description || ''))?.shared || '',
                              diff.shared,
                            )
                          : '';
                        return (
                          <div key={block.key} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {showEyebrow && (
                              <Eyebrow color={isChoice ? T.bronze : T.stone} dash={isChoice ? T.bronze : T.stone}>{block.eyebrow}</Eyebrow>
                            )}
                            {diff && (
                              <div style={{ marginTop: -2 }}>
                                <p style={{ margin: 0, fontSize: 16, lineHeight: 1.4, fontWeight: 500, color: T.ink, textWrap: 'pretty' }}>{diff.shared}</p>
                                {sharedDesc && (
                                  <p style={{ margin: '5px 0 0', fontSize: 13, lineHeight: 1.65, color: T.stone, textWrap: 'pretty' }}>{sharedDesc}</p>
                                )}
                              </div>
                            )}
                            <div style={isChoice
                              ? {
                                  // Side by side, because the decision is a
                                  // comparison. Stacked, each option read as
                                  // another charge rather than an alternative
                                  // to the one above it. auto-fit collapses to
                                  // one column on a phone with no breakpoint,
                                  // and it should: two cards squeezed into a
                                  // 375px screen is worse than reading them
                                  // one after the other.
                                  //
                                  // The floor is the LARGER of the readable
                                  // minimum and one share of the row, so the
                                  // track count can never exceed the number of
                                  // options. With a bare 230px minimum a wide
                                  // desktop row fits three tracks, and a pair
                                  // of options left a third of the row empty —
                                  // auto-fit could not collapse it, because
                                  // "Prefer none of these" spans every track.
                                  // Two options now take half the row each.
                                  display: 'grid',
                                  gridTemplateColumns: side
                                    ? `repeat(auto-fit, minmax(max(${block.items.length > 2 ? 190 : 230}px, calc((100% - ${(block.items.length - 1) * 10}px) / ${block.items.length})), 1fr))`
                                    : '1fr',
                                  alignItems: 'stretch',
                                  gap: 10, background: T.well, border: `0.5px solid ${T.mist}`, borderRadius: 12, padding: 16,
                                }
                              : { display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {block.items.map((item, i) => renderOptionCard({
                                item: { ...item, _group: block.items },
                                kind: block.kind,
                                compare: side,
                                titleOverride: diff ? diff.mids[i] : '',
                                benefit: diff ? benefitFor(diff.mids[i]) : '',
                              }))}
                              {isChoice && !block.required && (
                                <button type="button" onClick={() => clearChoice(block.items)} disabled={locked}
                                  style={{ gridColumn: '1 / -1', justifySelf: 'start', alignSelf: 'flex-start', background: 'none', border: 'none', padding: '6px 0 2px', fontFamily: 'inherit', fontSize: 12.5, color: !anyPicked ? T.ink : T.stone, cursor: locked ? 'default' : 'pointer', textDecoration: 'underline', textDecorationColor: T.mist, textUnderlineOffset: 4 }}>
                                  Prefer none of these for now
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
            );
          })}
        </div>

        {quote.planSnapshot?.pages?.length > 0 && (
          <div style={{ ...container, padding: '40px 22px 0' }}>
            <PlanSection
              snapshot={quote.planSnapshot}
              resolve={resolvePlanEntry}
              quoteTotal={`${figures.total}${figures.gstSuffix}`}
              onJump={jumpToGroup}
              highlightLoc={planHighlight}
            />
            {offPlanNames.length > 0 && (
              <p style={{ margin: '14px 0 0', fontSize: 12.5, lineHeight: 1.7, color: T.stone, maxWidth: '60ch' }}>
                Also quoted, and not something the drawing shows: {listAnd(offPlanNames)}.
              </p>
            )}
          </div>
        )}

        {/* ── Summary + terms + payment + reviews + CTA ──────────────────── */}
        <div style={{ ...container, padding: '40px 22px 0' }} ref={tailRef}>
          <section style={{ ...card, padding: 22 }}>
            <Eyebrow>Summary</Eyebrow>
            {selectionRows.map(r => (
              <div key={r.label} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, marginTop: 16 }}>
                <span style={{ fontSize: 14 }}>{r.label}</span>
                <span style={{ fontSize: 14, fontWeight: 500, color: T.ink }}>{r.value}</span>
              </div>
            ))}
            <hr style={hairline} />
            <div style={{ display: 'grid', gap: 12 }}>
              {summaryRows.map((r, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
                  <span style={r.lStyle}>{r.label}</span><span style={r.vStyle}>{r.value}</span>
                </div>
              ))}
            </div>
            {quote.includesGST && gstFreeTotal > 0 && (
              <p style={{ margin: '12px 0 0', fontSize: 11.5, lineHeight: 1.6, color: T.stone }}>
                {money(gstFreeTotal)} of the items above are GST free, so no GST has been added for them.
              </p>
            )}
            <hr style={{ ...hairline, margin: '18px 0' }} />
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
              <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase', color: T.stone }}>Total AUD{figures.gstSuffix}</span>
              <span style={{ fontSize: 28, fontWeight: 300, letterSpacing: '-0.5px', color: T.ink }}>{figures.total}</span>
            </div>
            {depoLabel && <p style={{ margin: '10px 0 0', fontSize: 11.5, lineHeight: 1.6, color: T.stone }}>A {depoLabel} deposit ({figures.deposit}) confirms your order.</p>}

            {/* What the price buys beyond the product, where the price is. Each
                of these is set in Settings or not shown at all. */}
            {(trustPoints.length > 0 || warrantyText) && (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: `0.5px solid ${T.mist}`, display: 'flex', flexWrap: 'wrap', gap: '10px 20px' }}>
                {[...trustPoints, ...(warrantyText ? [warrantyText] : [])].map((point, i) => (
                  <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, lineHeight: 1.5, color: T.graphite }}>
                    <span aria-hidden="true" style={{ width: 10, height: 1, background: T.bronze, display: 'block', flex: '0 0 auto' }} />
                    {point}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Terms & Conditions */}
          {(termsText || settings.termsAttachmentUrl || settings.termsUrl || settings.privacyUrl) && (
            <section style={{ marginTop: 34 }}>
              <Eyebrow>Terms and conditions</Eyebrow>
              {termsText && <p style={{ margin: '14px 0 0', fontSize: 14, lineHeight: 1.7, maxWidth: '60ch', whiteSpace: 'pre-wrap' }}>{termsText}</p>}
              {settings.termsAttachmentUrl && (
                <a href={settings.termsAttachmentUrl} target="_blank" rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 14, padding: '12px 16px', border: `0.5px solid ${T.mist}`, borderRadius: 6, background: T.paperPure, fontSize: 13.5, color: T.ink, textDecoration: 'none' }}>
                  {settings.termsAttachmentLabel || 'Download full Terms & Conditions'} <span aria-hidden="true">↗</span>
                </a>
              )}

              {/* The published terms and privacy policy. Someone being asked to
                  accept a quote and hand over their details should be able to
                  read both without going looking for them. Each link is only
                  rendered when a URL is set, so this can never point at a page
                  that isn't there. */}
              {(settings.termsUrl || settings.privacyUrl) && (
                <p style={{ margin: '16px 0 0', fontSize: 12.5, lineHeight: 1.7, color: T.graphite }}>
                  By accepting you agree to our{' '}
                  {settings.termsUrl && (
                    <a href={settings.termsUrl} target="_blank" rel="noreferrer"
                      style={{ color: T.bronze, textDecoration: 'underline', textUnderlineOffset: 2 }}>
                      Terms &amp; Conditions
                    </a>
                  )}
                  {settings.termsUrl && settings.privacyUrl && ', and to our '}
                  {settings.privacyUrl && (
                    <a href={settings.privacyUrl} target="_blank" rel="noreferrer"
                      style={{ color: T.bronze, textDecoration: 'underline', textUnderlineOffset: 2 }}>
                      Privacy Policy
                    </a>
                  )}
                  {settings.privacyUrl ? ' describing how we handle your information.' : '.'}
                </p>
              )}
            </section>
          )}

          {/* To place your order */}
          <section style={{ marginTop: 34, borderTop: `0.5px solid ${T.mist}`, paddingTop: 28 }}>
            <h3 style={h3}>To place your order</h3>
            {settings.orderTerms && <p style={{ margin: '12px 0 0', fontSize: 14, lineHeight: 1.7, maxWidth: '60ch' }}>{settings.orderTerms}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 20 }}>
              {depoLabel && (
                <div style={{ ...card, flex: '1 1 240px' }}>
                  <div style={fieldLabel}>Terms of trade</div>
                  <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.7 }}>
                    {quote.termsAndConditions || `${depoLabel} deposit on acceptance. ${settings.termsOfTrade || ''}`}
                  </p>
                </div>
              )}
              {(pay.bsb || pay.accountNumber) && (
                <div style={{ ...card, flex: '1 1 240px' }}>
                  <div style={fieldLabel}>Direct deposit</div>
                  <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                    {pay.bsb && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5 }}><span style={{ color: T.stone }}>BSB</span><span style={{ letterSpacing: '0.06em', color: T.ink }}>{pay.bsb}</span></div>}
                    {pay.accountNumber && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5 }}><span style={{ color: T.stone }}>Account</span><span style={{ letterSpacing: '0.06em', color: T.ink }}>{pay.accountNumber}</span></div>}
                    {pay.accountName && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5 }}><span style={{ color: T.stone }}>Name</span><span style={{ color: T.ink, textAlign: 'right' }}>{pay.accountName}</span></div>}
                  </div>
                </div>
              )}
              {(pay.creditCardNote || pay.amexSurchargePercent) && (
                <div style={{ ...card, flex: '1 1 240px' }}>
                  <div style={fieldLabel}>Credit card</div>
                  <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.7 }}>{pay.creditCardNote || 'Please call to pay by card.'}{pay.amexSurchargePercent ? ` Amex attracts a ${pay.amexSurchargePercent}% surcharge.` : ''}</p>
                </div>
              )}
            </div>
          </section>

          {/* Reviews */}
          {/* The rating is its own fact and no longer waits on testimonials to
              be written. It used to be nested inside this block, so a business
              with a 4.9 from 120 reviews and an empty testimonials list showed
              the customer neither. */}
          {(testimonials.length > 0 || hasRating) && (
            <section style={{ marginTop: 34, borderTop: `0.5px solid ${T.mist}`, paddingTop: 28 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <Eyebrow>Reviews</Eyebrow>
                  {hasRating && (
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 12 }}>
                      {/* Decorative: the sentence beside it carries the rating,
                          so a screen reader isn't made to spell out five stars. */}
                      <span aria-hidden="true" style={{ fontSize: 15, letterSpacing: '0.18em', color: T.bronze }}>★★★★★</span>
                      <span style={{ fontSize: 13.5, color: T.graphite }}>{settings.googleRating} from {settings.googleReviewCount || 'many'} Google reviews</span>
                    </div>
                  )}
                </div>
                {reviewsUrl && <a href={reviewsUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: T.bronze, textDecoration: 'none' }}>See all reviews ↗</a>}
              </div>
              {testimonials.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 20 }}>
                  {testimonials.map((t, i) => (
                    <blockquote key={i} style={{ flex: '1 1 230px', margin: 0, ...card }}>
                      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: T.graphite }}>{t.quote}</p>
                      <footer style={{ marginTop: 14, fontSize: 11, letterSpacing: '0.06em', color: T.stone }}>{t.name}{t.location ? ` · ${t.location}` : ''}</footer>
                    </blockquote>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* What happens next — the five weeks after the button, before the
              button. Hidden once declined, where it would be a sales pitch. */}
          {!declined && !isExpired && (
            <section style={{ marginTop: 34, borderTop: `0.5px solid ${T.mist}`, paddingTop: 28 }}>
              <Eyebrow>What happens next</Eyebrow>
              <h3 style={{ ...h3, marginTop: 14 }}>{accepted ? 'Where your order is up to' : 'From here to installed'}</h3>
              <NextSteps steps={nextSteps} doneCount={accepted ? 1 : 0} />
            </section>
          )}

          {/* CTA / terminal states */}
          <section style={{ marginTop: 34, borderTop: `0.5px solid ${T.mist}`, paddingTop: 28, paddingBottom: 8 }}>
            {!accepted && !declined && !isExpired && (
              <div>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, maxWidth: '60ch', color: T.graphite }}>
                  {acceptable
                    ? `Accepting confirms your selection at ${figures.total}${quote.includesGST ? ' including GST' : ''}.`
                    : unansweredRequired.length
                      ? `Please choose an option under ${listAnd(unansweredRequired.map(choiceLabel))} before accepting.`
                      : 'Select at least one option above to accept this quotation.'}
                </p>
                <div data-noprint="true" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 20 }}>
                  <Button size="lg" variant="primary" disabled={!acceptable} onClick={askAccept}>Accept quotation</Button>
                  {/* Offered before Decline, and reachable on the channel the
                      business actually answers on. Someone who is merely unsure
                      should not have Decline as their only way to act. */}
                  {askHref && <Button size="lg" variant="secondary" href={askHref}>Ask a question</Button>}
                  <Button size="lg" variant="secondary" onClick={askDecline}>Decline quotation</Button>
                </div>
                {hasRating && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 20 }}>
                    <span aria-hidden="true" style={{ fontSize: 13, letterSpacing: '0.16em', color: T.bronze }}>★★★★★</span>
                    <span style={{ fontSize: 12.5, color: T.stone }}>
                      {settings.googleRating} from {settings.googleReviewCount || 'many'} Google reviews
                    </span>
                  </div>
                )}
              </div>
            )}
            {!accepted && !declined && isExpired && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: T.well, borderRadius: 8, padding: 18 }}>
                <span style={{ width: 18, height: 2, background: T.bronze, display: 'block', marginTop: 9, flex: '0 0 auto' }} />
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.7, color: T.graphite }}>
                  This quotation expired on {fmtDate(new Date(quote.expiryDate))}, so it can no longer be accepted online. Call us on {settings.businessPhone} and we will refresh the pricing on the same selections.
                </p>
              </div>
            )}
            {accepted && (
              <div style={{ background: T.raised, borderRadius: 8, padding: 26, backdropFilter: T.frost, WebkitBackdropFilter: T.frost }}>
                <Eyebrow color={T.bronze}>Accepted</Eyebrow>
                <h3 style={{ margin: '14px 0 0', fontWeight: 300, fontSize: 23, letterSpacing: '-0.4px', color: T.paper }}>Thank you — your quotation is accepted.</h3>
                <p style={{ margin: '12px 0 0', fontSize: 13.5, lineHeight: 1.75, color: T.onInverseMuted, maxWidth: '52ch' }}>
                  We have your selections and will call within one business day to arrange your deposit and book the install.{customer?.email ? ` A copy has been emailed to ${customer.email}.` : ''}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, marginTop: 22, paddingTop: 20, borderTop: `0.5px solid ${T.borderInverse}` }}>
                  <div><div style={{ ...fieldLabel, color: T.onInverseMuted }}>Accepted total{figures.gstSuffix}</div><p style={{ margin: '6px 0 0', fontSize: 19, fontWeight: 300, color: T.paper }}>{figures.total}</p></div>
                  {selectionRows.map(r => <div key={r.label}><div style={{ ...fieldLabel, color: T.onInverseMuted }}>{r.label}</div><p style={{ margin: '6px 0 0', fontSize: 19, fontWeight: 300, color: T.paper }}>{r.value}</p></div>)}
                  <div><div style={{ ...fieldLabel, color: T.onInverseMuted }}>Accepted</div><p style={{ margin: '6px 0 0', fontSize: 19, fontWeight: 300, color: T.paper }}>{fmtDate(new Date())}</p></div>
                </div>
              </div>
            )}

            {/* Pay now, if they want to. Someone who has just decided to spend
                five figures is as ready as they will ever be, and making them
                wait for a phone call to find out where to send the deposit is
                the one moment of friction we control entirely. The reference is
                the quote number so the payment matches itself up. */}
            {/* Gated on the bank details, NOT on the deposit terms: only 15 of
                3,700 quotes carry a structured depositType, so tying this to it
                would have hidden the account details from almost everyone who
                accepts — which is the exact wait this block exists to remove. */}
            {accepted && (pay.bsb || pay.accountNumber) && (
              <div style={{ ...card, padding: 22, marginTop: 14 }}>
                <Eyebrow>{depoLabel ? 'Your deposit' : 'Payment'}</Eyebrow>
                <h3 style={{ ...h3, marginTop: 14 }}>{depoLabel ? `Pay ${figures.deposit} to confirm` : 'How to pay'}</h3>
                <p style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.7, color: T.graphite, maxWidth: '56ch' }}>
                  {depoLabel
                    ? 'You can transfer it now using the details below, or wait for our call and we will take it over the phone. Either is fine.'
                    : 'We will confirm your deposit when we call. If you would rather get it moving now, these are our account details.'}
                </p>
                <div style={{ display: 'grid', gap: 10, marginTop: 18, paddingTop: 16, borderTop: `0.5px solid ${T.mist}` }}>
                  {pay.accountName && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13.5 }}><span style={{ color: T.stone }}>Account name</span><span style={{ color: T.ink, textAlign: 'right' }}>{pay.accountName}</span></div>}
                  {pay.bsb && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13.5 }}><span style={{ color: T.stone }}>BSB</span><span style={{ letterSpacing: '0.06em', color: T.ink }}>{pay.bsb}</span></div>}
                  {pay.accountNumber && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13.5 }}><span style={{ color: T.stone }}>Account number</span><span style={{ letterSpacing: '0.06em', color: T.ink }}>{pay.accountNumber}</span></div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13.5, paddingTop: 10, borderTop: `0.5px solid ${T.mist}` }}>
                    <span style={{ color: T.stone }}>Reference</span>
                    <span style={{ letterSpacing: '0.06em', fontWeight: 500, color: T.ink }}>{quoteReference(quote)}</span>
                  </div>
                  {depoLabel && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13.5 }}>
                      <span style={{ color: T.stone }}>Amount</span>
                      <span style={{ fontWeight: 500, color: T.ink }}>{figures.deposit}</span>
                    </div>
                  )}
                </div>
                {depoLabel && (
                  <p style={{ margin: '14px 0 0', fontSize: 12, lineHeight: 1.6, color: T.stone }}>
                    The balance of {figures.balance} is due on installation.
                  </p>
                )}
              </div>
            )}
            {declined && !accepted && (
              <div style={{ ...card, border: `0.5px solid ${T.stone}`, padding: 24 }}>
                <p style={{ margin: 0, fontSize: 16, color: T.ink, fontWeight: 500 }}>Quotation declined</p>
                <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.75, color: T.graphite, maxWidth: '52ch' }}>
                  Thank you for letting us know. If anything about the fabrics or the price needs another look, call us on {settings.businessPhone} — we are happy to re-quote.
                </p>
                {!isExpired && <button type="button" onClick={reopen} style={{ marginTop: 16, background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', fontSize: 13, color: T.bronze, cursor: 'pointer' }}>Reopen this quotation</button>}
              </div>
            )}
          </section>

          <div style={{ height: 8 }} />
        </div>
          </div>

          <aside className="quote-rail">
            <button
              type="button"
              className="quote-rail-toggle"
              onClick={() => setRailOpen(o => !o)}
              aria-expanded={railOpen}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 12, padding: '14px 0', margin: 0, background: 'none', cursor: 'pointer',
                border: 0, borderTop: `0.5px solid ${T.mist}`, fontFamily: 'inherit',
                fontSize: 13, color: T.graphite, textAlign: 'left',
              }}
            >
              Business and contact details
              <span aria-hidden="true" style={{ fontSize: 10, letterSpacing: '0.1em', color: T.bronze }}>
                {railOpen ? 'HIDE ▲' : 'SHOW ▼'}
              </span>
            </button>
            <div className="quote-rail-body" style={{ display: railOpen ? 'grid' : 'none', gap: 14 }}>
            <div style={{ ...card, flex: '1 1 250px' }}>
              <Eyebrow>From</Eyebrow>
              <p style={{ margin: '14px 0 0', fontSize: 16, fontWeight: 500, color: T.ink }}>{settings.businessName}</p>
              {quote.salesperson && <p style={{ margin: '2px 0 0', fontSize: 13.5, color: T.stone }}>{quote.salesperson}</p>}
              <hr style={hairline} />
              <div style={{ display: 'grid', gap: 12 }}>
                {/* The postal address is not shown. A customer needs to know
                    how to reach a person, not where to send a letter, and on a
                    phone it was four lines of the rail doing nothing. The
                    setting stays — it still backs the write-guard in db.js
                    that stops a stale tab clobbering the shared row. */}
                {settings.businessPhone && (
                  <div>
                    <div style={fieldLabel}>Phone</div>
                    <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{settings.businessPhone}</p>
                    {settings.businessPhoneSms && (
                      <p style={{ margin: '2px 0 0', fontSize: 12.5, color: T.stone }}>or text {settings.businessPhoneSms}</p>
                    )}
                  </div>
                )}
                {settings.businessEmail && <div><div style={fieldLabel}>Email</div><p style={{ margin: '4px 0 0', fontSize: 13.5 }}><a href={`mailto:${settings.businessEmail}`} style={{ color: T.bronze, textDecoration: 'none' }}>{settings.businessEmail}</a></p></div>}
                {settings.businessWebsite && <div><div style={fieldLabel}>Website</div><p style={{ margin: '4px 0 0', fontSize: 13.5 }}><a href={`https://${String(settings.businessWebsite).replace(/^https?:\/\//, '')}`} target="_blank" rel="noreferrer" style={{ color: T.bronze, textDecoration: 'none' }}>{settings.businessWebsite}</a></p></div>}
                {settings.businessABN && <div><div style={fieldLabel}>ABN</div><p style={{ margin: '4px 0 0', fontSize: 13.5, letterSpacing: '0.04em' }}>{settings.businessABN}</p></div>}
              </div>
            </div>

            <div style={{ ...card, flex: '1 1 250px' }}>
              <Eyebrow>For</Eyebrow>
              <p style={{ margin: '14px 0 0', fontSize: 16, fontWeight: 500, color: T.ink }}>{customer?.name || 'Valued customer'}</p>
              {customerEmailAddresses(customer || {}).map(email => <p key={email.toLowerCase()} style={{ margin: '2px 0 0', fontSize: 13.5, color: T.stone, overflowWrap: 'anywhere' }}>{email}</p>)}
              <hr style={hairline} />
              <div style={{ display: 'grid', gap: 12 }}>
                {quote.siteAddress && <div><div style={fieldLabel}>Site address</div><p style={{ margin: '4px 0 0', fontSize: 13.5, lineHeight: 1.6 }}>{quote.siteAddress}</p></div>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 24px' }}>
                  <div><div style={fieldLabel}>Quote number</div><p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{quoteReference(quote)}</p></div>
                  <div><div style={fieldLabel}>Date</div><p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{fmtDate(quote.createdAt)}</p></div>
                </div>
                {quote.expiryDate && <div><div style={fieldLabel}>Expiry date</div><p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{fmtDate(new Date(quote.expiryDate))}</p></div>}
              </div>
            </div>
            </div>
          </aside>
        </div>

        {/* ── Confirm sheet ──────────────────────────────────────────────── */}
        {sheet && (
          <div
            onClick={() => !busy && setSheet(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(16,17,19,0.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 16 }}
          >
            <div
              role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}
              style={{ width: '100%', maxWidth: 460, background: T.deep, borderRadius: 20, padding: 24, boxShadow: T.shadowCard, maxHeight: '88vh', overflowY: 'auto',
                       backdropFilter: T.deepFrost, WebkitBackdropFilter: T.deepFrost }}
            >
              {decisionError && <p role="alert" style={{color:'#fca5a5',marginBottom:16}}>{decisionError}</p>}
              {sheet === 'contents' ? (
                <>
                  {renderNavList(() => setSheet(null))}
                  <div style={{ marginTop: 18 }}>
                    <Button size="lg" variant="secondary" onClick={() => setSheet(null)}>Close</Button>
                  </div>
                </>
              ) : sheet === 'accept' ? (
                <>
                  <Eyebrow>Confirm</Eyebrow>
                  <h3 style={{ ...h3, marginTop: 14 }}>Accept this quotation?</h3>
                  <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.7, color: T.graphite }}>
                    This confirms your order at the total below and we&rsquo;ll call to arrange your deposit.
                    Once accepted, changes need to go through us.
                  </p>
                  <div style={{ marginTop: 18, borderTop: `0.5px solid ${T.mist}`, paddingTop: 14, display: 'grid', gap: 14 }}>
                    {acceptedRooms.map(r => (
                      <div key={r.room} style={{ display: 'grid', gap: 7 }}>
                        <p style={{ ...fieldLabel, margin: 0 }}>{r.room}</p>
                        {r.lines.map(li => (
                          <div key={li.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 13 }}>
                            <span style={{ color: T.graphite, minWidth: 0 }}>
                              {/* Same name as the card above it. This sheet read
                                  the raw snapshot, so the line a customer had
                                  just chosen as "Sheer linen curtain, wave fold"
                                  was presented back to them for confirmation as
                                  "Curtain". */}
                              {li.displayName || li.productNameSnapshot || 'Window treatment'}
                              {/* The room is the heading now; a location only
                                  earns its place when it says something the
                                  heading does not, like which window. */}
                              {li.location && li.location !== r.room
                                ? <span style={{ color: T.stone }}> · {li.location}</span>
                                : null}
                            </span>
                            {quote.priceDisplay !== 'quote-total' && <span style={{ color: T.ink, whiteSpace: 'nowrap' }}>{money(ex(linePricing(li).lineTotal))}</span>}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: 14, borderTop: `0.5px solid ${T.mist}`, paddingTop: 14, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
                    <span style={{ ...fieldLabel }}>Total AUD{figures.gstSuffix}</span>
                    <span style={{ fontSize: 22, fontWeight: 300, letterSpacing: '-0.4px', color: T.ink }}>{figures.total}</span>
                  </div>
                  {depoLabel && (
                    <p style={{ margin: '8px 0 0', fontSize: 12, lineHeight: 1.6, color: T.stone }}>
                      A {depoLabel} deposit ({figures.deposit}) will be arranged with you by phone.
                    </p>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 22 }}>
                    <Button size="lg" variant="primary" disabled={busy} onClick={handleAccept}>
                      {busy ? 'Accepting…' : 'Yes, accept'}
                    </Button>
                    <Button size="lg" variant="secondary" disabled={busy} onClick={() => setSheet(null)}>Back</Button>
                  </div>
                </>
              ) : (
                <>
                  <Eyebrow>Before you go</Eyebrow>
                  <h3 style={{ ...h3, marginTop: 14 }}>Decline this quotation?</h3>
                  <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.7, color: T.graphite }}>
                    If anything is close but not quite right, telling us why is usually enough for us to
                    fix it — it costs you nothing and we&rsquo;ll re-quote.
                  </p>
                  {/* A blank box asking "why?" gets left blank, which is how
                      decline_reason stayed empty and nobody knew whether it was
                      the price, the fabric or the wait. One tap fills it in,
                      and the box is still there to say more. */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
                    {DECLINE_CHIPS.map(chip => {
                      const picked = leadingChip(declineReason) === chip;
                      return (
                        <button
                          key={chip} type="button" aria-pressed={picked}
                          onClick={() => pickDeclineChip(chip)}
                          style={{
                            padding: '8px 14px', borderRadius: 999, cursor: 'pointer',
                            fontFamily: 'inherit', fontSize: 13, lineHeight: 1,
                            background: picked ? T.accent : 'transparent',
                            color: picked ? T.onAccent : T.graphite,
                            border: `0.5px solid ${picked ? T.ink : T.stone}`,
                            transition: `background 200ms ${T.ease}, color 200ms ${T.ease}, border-color 200ms ${T.ease}`,
                          }}>
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                  <label style={{ ...fieldLabel, display: 'block', marginTop: 16 }} htmlFor="decline-reason">Anything else? (optional)</label>
                  <textarea
                    id="decline-reason"
                    value={declineReason} onChange={e => setDeclineReason(e.target.value)} rows={3}
                    placeholder="Too expensive, going with someone else, timing isn't right…"
                    style={{ width: '100%', boxSizing: 'border-box', marginTop: 8, padding: '10px 12px', fontFamily: 'inherit', fontSize: 13.5, lineHeight: 1.6, color: T.ink, background: T.well, border: `0.5px solid ${T.mist}`, borderRadius: 8, resize: 'vertical' }}
                  />
                  <div data-noprint="true" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 20 }}>
                    <Button size="lg" variant="secondary" disabled={busy} onClick={handleDecline}>
                      {busy ? 'Sending…' : 'Decline quotation'}
                    </Button>
                    <Button size="lg" variant="primary" disabled={busy} onClick={() => setSheet(null)}>Keep looking</Button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Sticky summary bar ─────────────────────────────────────────── */}
        <div data-noprint="true" style={{ position: 'sticky', bottom: 0, marginTop: 'auto', background: T.bar, backdropFilter: T.frost, WebkitBackdropFilter: T.frost, borderTop: `0.5px solid ${T.mist}`, zIndex: 5 }}>
          <div style={{ ...container, padding: '0 22px' }}>
            {expanded && (
              <div style={{ padding: '18px 0 4px', borderBottom: `0.5px solid ${T.mist}` }}>
                <div style={{ display: 'grid', gap: 11, paddingBottom: 16 }}>
                  {summaryRows.concat([{ label: `Total AUD${figures.gstSuffix}`, value: figures.total, lStyle: { ...rowLabel, fontWeight: 500, color: T.ink }, vStyle: { ...rowValue, fontSize: 15 } }]).map((r, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
                      <span style={r.lStyle}>{r.label}</span><span style={r.vStyle}>{r.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 0 16px' }}>
              {/* The counter used to be a readout inside the breakdown button:
                  it could tell you nine decisions were outstanding but not take
                  you to one of them, on a quote nine screens long.

                  On a phone this row has about 120px to live in once Ask and
                  Accept have taken theirs, so it gets ONE control, not three:
                  the breakdown collapses to a chevron on the total it belongs
                  to, and the counter opens the contents — which carries the
                  room list and the jump together. Three separate chips wrapped
                  the bar onto three lines and ate a fifth of the screen. */}
              <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                <button
                  type="button" onClick={() => setExpanded(e => !e)}
                  aria-label={expanded ? 'Hide breakdown' : 'Show breakdown'}
                  style={{ display: 'flex', alignItems: 'baseline', gap: 7, background: 'none', border: 'none', padding: 0, margin: 0, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer', minWidth: 0 }}
                >
                  <span style={{ fontSize: 22, fontWeight: 300, letterSpacing: '-0.4px', color: T.ink, whiteSpace: 'nowrap' }}>{figures.total}</span>
                  <span aria-hidden="true" style={{ fontSize: 10, letterSpacing: '0.1em', color: T.bronze }}>{expanded ? '▲' : '▼'}</span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 3, minWidth: 0 }}>
                  {/* The contents live behind this at every width now: the
                      rail copy was taking the top of the page's right-hand
                      column on a desktop, above the business details, for a
                      list most people never needed open. */}
                  {hasOptions ? (
                    <button
                      type="button" onClick={() => setSheet('contents')}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit', cursor: 'pointer',
                        background: 'none', borderRadius: 999, padding: '3px 9px', fontSize: 11, whiteSpace: 'nowrap',
                        border: `0.5px solid ${openDecisionKeys.length ? T.bronze : T.mist}`,
                        color: openDecisionKeys.length ? T.bronze : T.stone,
                      }}
                    >
                      {openDecisionKeys.length ? `${openDecisionKeys.length} to choose` : selectedLabel}
                      <span aria-hidden="true">›</span>
                    </button>
                  ) : (
                    <span style={{ fontSize: 11, color: openDecisionKeys.length ? T.bronze : T.stone, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {openDecisionKeys.length
                        ? `${openDecisionKeys.length} still to choose`
                        : hasOptions
                          ? `${selectedLabel}${quote.includesGST ? ' · total inc GST' : ''}`
                          : (quote.includesGST ? 'total inc GST' : `${items.length} item${items.length === 1 ? '' : 's'}`)}
                    </span>
                  )}
                </div>
              </div>

              {/* The question sits between the total and Accept, where someone
                  hesitating over the number is already looking. Hidden once the
                  quote is settled, when there is nothing left to ask about
                  here. */}
              {askHref && !accepted && !declined && !isExpired && (
                <a
                  href={askHref}
                  style={{
                    flex: '0 0 auto', fontSize: 13, lineHeight: 1, color: T.ink, textDecoration: 'none',
                    padding: '11px 14px', borderRadius: 999, border: `0.5px solid ${T.stone}`, whiteSpace: 'nowrap',
                  }}>
                  Ask
                </a>
              )}
              <div style={{ flex: '0 0 auto' }}>
                <Button size="md" variant="primary" disabled={!acceptable || accepted || declined}
                  onClick={accepted || declined ? undefined : askAccept}>
                  {accepted ? 'Accepted' : isExpired ? 'Expired' : 'Accept'}
                </Button>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Anything the embedder puts here sits BELOW the quote's own sticky
          summary bar, so it can only be reached by scrolling past the end of
          what the customer sees. That is the point: the send control in the
          builder is deliberately behind the whole quote. */}
      {footer && <div data-noprint="true">{footer}</div>}
    </div>
  );
}
