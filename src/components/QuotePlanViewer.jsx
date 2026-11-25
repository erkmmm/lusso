import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, Maximize2, X, LoaderCircle } from 'lucide-react';
import './QuotePlanViewer.css';
import { ClientPins } from './takeoff/ClientView';
import { animate, useReducedMotion } from 'motion/react';
import { focusPlanEntry, hitPlanEntry, planDestination, planEntryKey, planPageLabel, zoomAt } from '../lib/planViewer';

const initialView = { zoom: 1, x: 0, y: 0 };

/** A viewport-sized portal also works inside the quote preview's own dialog. */
export default function QuotePlanViewer({ page: initialPage, pages, entries, resolve, onClose, onJump, quoteTotal }) {
  const [page, setPage] = useState(initialPage);
  const root = useRef(null), surface = useRef(null), close = useRef(null);
  const pointers = useRef(new Map());
  const animation = useRef(null);
  const gesture = useRef(null);
  const reducedMotion = useReducedMotion();
  const viewRef = useRef(initialView);
  const [view, setView] = useState(initialView);
  const [bounds, setBounds] = useState({ width: 1, height: 1 });
  const [selected, setSelected] = useState('');
  const [hovered, setHovered] = useState('');
  const [loadedImage, setLoadedImage] = useState('');
  const [failedImage, setFailedImage] = useState('');
  const imageSrc = page.cleanUrl || page.url;
  const imageReady = loadedImage === imageSrc;
  const imageFailed = failedImage === imageSrc;
  const size = { width: page.width || 1000, height: page.height || 700 };
  const fit = Math.min(bounds.width / size.width, bounds.height / size.height) * 0.96;
  const setViewNow = useCallback(next => { viewRef.current = next; setView(next); }, []);
  const change = useCallback(next => { animation.current?.stop(); animation.current = null; setViewNow(next); }, [setViewNow]);
  const animateTo = next => {
    animation.current?.stop();
    if (reducedMotion) { setViewNow(next); return; }
    const start = { ...viewRef.current };
    // Match takeoff's camera: image and location highlight move together.
    animation.current = animate(0, 1, {
      duration: 0.36, ease: [0.16, 1, 0.3, 1],
      onUpdate: progress => setViewNow({
        zoom: start.zoom + (next.zoom - start.zoom) * progress,
        x: start.x + (next.x - start.x) * progress,
        y: start.y + (next.y - start.y) * progress,
      }),
      onComplete: () => { animation.current = null; },
    });
  };
  useEffect(() => () => animation.current?.stop(), []);
  const point = e => {
    const r = surface.current.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const hitAt = p => imageReady ? hitPlanEntry(entries, page.pageNumber, p, size, fit, viewRef.current) : null;
  const selectEntry = key => {
    const destination = planDestination(entries, pages, key);
    if (!destination) return;
    const { entry: target, page: nextPage } = destination;
    const nextSize = { width: nextPage.width || 1000, height: nextPage.height || 700 };
    const nextFit = Math.min(bounds.width / nextSize.width, bounds.height / nextSize.height) * 0.96;
    setPage(nextPage);
    setSelected(key);
    setHovered('');
    pointers.current.clear(); gesture.current = null;
    animateTo(target.geometry ? focusPlanEntry(target, nextSize, nextFit) : initialView);
  };
  const showPage = nextPage => {
    if (!nextPage) return;
    setPage(nextPage); setSelected(''); setHovered('');
    pointers.current.clear(); gesture.current = null;
    change(initialView);
  };
  const reset = () => { animateTo(initialView); setSelected(''); setHovered(''); };

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => setBounds({ width: e.contentRect.width, height: e.contentRect.height }));
    observer.observe(surface.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const previous = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    close.current.focus();
    const dialog = root.current;
    const trap = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      if (e.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll('button:not(:disabled),select,[tabindex="0"]')];
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    dialog.addEventListener('keydown', trap);
    return () => { document.body.style.overflow = overflow; dialog.removeEventListener('keydown', trap); if (previous?.isConnected) previous.focus(); };
  }, [onClose]);
  useEffect(() => {
    const el = surface.current;
    const wheel = e => { if (e.target.closest('[aria-label="Window details"]')) return; e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom * Math.exp(-e.deltaY * 0.002), point(e))); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [change]);

  const entry = entries.find(e => planEntryKey(e) === selected);
  const info = entry ? resolve(entry) : null;
  const hoveredEntry = entries.find(e => e.pageNumber === page.pageNumber && planEntryKey(e) === hovered);
  const hoverAnchor = hoveredEntry?.geometry?.anchor || hoveredEntry?.geometry?.points?.[0];
  const currentEntries = entries.filter(e => e.pageNumber === page.pageNumber && e.geometry).sort((a, b) => a.number - b.number);
  const liveMarkup = Boolean(page.cleanUrl);
  const markupEntries = currentEntries.map(e => ({ ...e, key: planEntryKey(e),
    kind: e.geometry.kind, points: e.geometry.points?.map(p => ({ x: p.u * size.width, y: p.v * size.height })),
    anchor: e.geometry.anchor ? { x: e.geometry.anchor.u * size.width, y: e.geometry.anchor.v * size.height } : null,
  }));
  const baseToScreen = p => ({ x: bounds.width / 2 + view.x + (p.x - size.width / 2) * fit * view.zoom,
    y: bounds.height / 2 + view.y + (p.y - size.height / 2) * fit * view.zoom });
  const allEntries = [...entries].sort((a, b) => a.pageNumber - b.pageNumber || a.number - b.number);
  const entryPages = [...new Set(allEntries.map(e => e.pageNumber))];
  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label="Full screen plan" className="quote-plan-viewer">
      <header className="quote-plan-toolbar">
        <div className="quote-plan-heading">Your plan</div>
        {pages.length > 1 && <select className="quote-plan-control quote-plan-page" aria-label="Plan page" value={page.pageNumber} onChange={e => showPage(pages.find(p => p.pageNumber === Number(e.target.value)))}>{pages.map(p => <option key={p.path} value={p.pageNumber}>{planPageLabel(p)}</option>)}</select>}
        {allEntries.length > 0 && <select className="quote-plan-control quote-plan-find" aria-label="Find a blind" value={selected} onChange={e => {
          if (e.target.value) selectEntry(e.target.value); else reset();
        }}><option value="">Find a blind…</option>{entryPages.map(pn => <optgroup key={pn} label={planPageLabel(pages.find(p => p.pageNumber === pn) || { pageNumber: pn })}>
          {allEntries.filter(e => e.pageNumber === pn).map(e => <option key={planEntryKey(e)} value={planEntryKey(e)} disabled={!pages.some(p => p.pageNumber === pn)}>{e.number}. {e.label} — {e.product || 'Covering'}{!e.geometry ? ' · Not marked on plan' : ''}</option>)}
        </optgroup>)}</select>}
        <div className="quote-plan-zoom" role="group" aria-label="Plan zoom controls">
          <button type="button" className="quote-plan-control quote-plan-icon" aria-label="Zoom out" title="Zoom out" disabled={view.zoom <= 1} onClick={() => animateTo(zoomAt(viewRef.current, view.zoom / 1.5))}><Minus size={17} aria-hidden="true" /></button>
          <output aria-label="Plan zoom">{Math.round(view.zoom * 100)}%</output>
          <button type="button" className="quote-plan-control quote-plan-icon" aria-label="Zoom in" title="Zoom in" disabled={view.zoom >= 8} onClick={() => animateTo(zoomAt(viewRef.current, view.zoom * 1.5))}><Plus size={17} aria-hidden="true" /></button>
          <button type="button" className="quote-plan-control quote-plan-icon quote-plan-fit" aria-label="Fit plan" title="Fit plan" onClick={reset}><Maximize2 size={17} aria-hidden="true" /></button>
        </div>
        <button type="button" ref={close} className="quote-plan-control quote-plan-icon quote-plan-close" onClick={onClose} aria-label="Close full screen plan" title="Close plan"><X size={19} aria-hidden="true" /></button>
      </header>
      <div ref={surface} role="region" aria-label={`${planPageLabel(page)} plan, drag to move`} tabIndex={0}
        style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'clip', touchAction: 'none', cursor: 'grab', outlineOffset: -3 }}
        onKeyDown={e => {
          const direction = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] }[e.key];
          if (direction) { e.preventDefault(); change({ ...viewRef.current, x: viewRef.current.x + direction[0], y: viewRef.current.y + direction[1] }); }
          if (e.key === '+' || e.key === '=') { e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom * 1.5)); }
          if (e.key === '-') { e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom / 1.5)); }
          if (e.key === '0') { e.preventDefault(); reset(); }
        }}
        onDoubleClick={e => { if (!hitAt(point(e))) animateTo(view.zoom > 1 ? initialView : zoomAt(viewRef.current, 3, point(e))); }}
        onPointerDown={e => {
          if (e.button !== 0) return;
          animation.current?.stop(); animation.current = null;
          const start = point(e);
          if (!pointers.current.size) gesture.current = { start, key: hitAt(start) ? planEntryKey(hitAt(start)) : null, moved: false };
          else if (gesture.current) gesture.current.moved = true;
          setHovered('');
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, start);
        }}
        onPointerMove={e => {
          if (!pointers.current.has(e.pointerId)) {
            if (e.pointerType !== 'touch' && !e.target.closest('[aria-label="Window details"]')) {
              const hit = hitAt(point(e)); setHovered(hit ? planEntryKey(hit) : '');
            }
            return;
          }
          const before = [...pointers.current.values()], old = pointers.current.get(e.pointerId), now = point(e);
          pointers.current.set(e.pointerId, now);
          if (gesture.current && Math.hypot(now.x - gesture.current.start.x, now.y - gesture.current.start.y) > 6) gesture.current.moved = true;
          if (before.length === 1) change({ ...viewRef.current, x: viewRef.current.x + now.x - old.x, y: viewRef.current.y + now.y - old.y });
          else {
            const after = [...pointers.current.values()];
            const midpoint = ps => ({ x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 });
            const distance = ps => Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
            const a = midpoint(before), b = midpoint(after);
            const next = zoomAt(viewRef.current, viewRef.current.zoom * distance(after) / Math.max(1, distance(before)), a);
            change({ ...next, x: next.x + b.x - a.x, y: next.y + b.y - a.y });
          }
        }}
        onPointerUp={e => {
          const tap = gesture.current;
          pointers.current.delete(e.pointerId);
          if (!pointers.current.size) {
            gesture.current = null;
            if (tap?.key && !tap.moved) selectEntry(tap.key);
          }
        }}
        onPointerLeave={() => setHovered('')}
        onPointerCancel={e => { pointers.current.delete(e.pointerId); gesture.current = null; }}
        onLostPointerCapture={e => { pointers.current.delete(e.pointerId); if (!pointers.current.size) gesture.current = null; }}>

        <div data-plan-image style={{ position: 'absolute', left: '50%', top: '50%', width: size.width * fit, height: size.height * fit, transformOrigin: 'center', transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.zoom})`, userSelect: 'none', pointerEvents: 'none', visibility: imageReady ? 'visible' : 'hidden' }}>
          <img key={imageSrc} src={imageSrc} decoding="async"
            ref={el => { if (el?.complete && el.naturalWidth > 0) setLoadedImage(imageSrc); }}
            onLoad={() => setLoadedImage(imageSrc)} onError={() => setFailedImage(imageSrc)} alt={`${planPageLabel(page)} plan`} draggable={false} style={{ display: 'block', width: '100%', height: '100%', background: '#fff' }} />
          <svg viewBox={`0 0 ${size.width} ${size.height}`} aria-label={`Clickable windows on ${planPageLabel(page)} plan`} role="group"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
            {currentEntries.map(e => {
              const key = planEntryKey(e), g = e.geometry;
              const active = selected === key || hovered === key;
              const screenScale = Math.max(0.0001, fit * view.zoom);
              const xy = p => `${p.u * size.width},${p.v * size.height}`;
              const path = g.points?.length > 1 ? `M ${g.points.map(xy).join(' L ')}` : null;
              const anchor = g.anchor || g.points?.[0];
              return <g key={key} data-plan-entry={key} role="button" tabIndex={0} aria-label={`${e.number}. ${e.label}. Show window details`}
                aria-pressed={selected === key} style={{ cursor: 'pointer', outline: 'none' }}
                onFocus={() => setHovered(key)} onBlur={() => setHovered(h => h === key ? '' : h)}
                onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); selectEntry(key); } }}
                onClick={ev => { if (ev.detail === 0) selectEntry(key); }}>
                {path && <>
                  <path d={path} fill="none" stroke="#fff" strokeWidth={!liveMarkup && active ? 13 / screenScale : 0} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={path} fill="none" stroke={e.colour || '#f59e0b'} strokeWidth={!liveMarkup && active ? 6 / screenScale : 0} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={path} fill="none" stroke="transparent" strokeWidth={28 / screenScale} strokeLinecap="round" pointerEvents="stroke" />
                </>}
                {anchor && <>
                  {!liveMarkup && active && <>
                    <circle cx={anchor.u * size.width} cy={anchor.v * size.height} r={17 / screenScale} fill={e.colour || '#b7793a'} stroke="var(--lusso-bronze, #b7793a)" strokeWidth={3 / screenScale} />
                    <text x={anchor.u * size.width} y={anchor.v * size.height} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={14 / screenScale} fontWeight="700">{e.number}</text>
                  </>}
                  <circle cx={anchor.u * size.width} cy={anchor.v * size.height} r={19 / screenScale} fill="transparent" pointerEvents="all" />
                </>}
              </g>;
            })}
          </svg>
        </div>
        {liveMarkup && imageReady && <ClientPins entries={markupEntries} palette={new Map(currentEntries.map(e => [e.product, e.colour]))}
          baseToScreen={baseToScreen} viewScale={fit * view.zoom} selectedKey={hovered || selected} />}
        {!imageReady && <div className="quote-plan-loading" role="status" aria-live="polite">
          {!imageFailed && <LoaderCircle size={20} aria-hidden="true" />}
          {imageFailed ? 'This plan could not load. Close and reopen it to try again.' : `Loading ${planPageLabel(page)} plan…`}
        </div>}
        {!liveMarkup && hoverAnchor && imageReady && <div role="tooltip" style={{ position: 'absolute', pointerEvents: 'none', zIndex: 2,
          left: Math.max(8, Math.min(bounds.width - 228, bounds.width / 2 + view.x + (hoverAnchor.u - 0.5) * size.width * fit * view.zoom - 110)),
          top: Math.max(8, Math.min(bounds.height - 50, bounds.height / 2 + view.y + (hoverAnchor.v - 0.5) * size.height * fit * view.zoom - 52)),
          maxWidth: 220, padding: '9px 12px', borderRadius: 9, background: 'var(--lq-deep, #fff)', color: 'var(--lusso-ink, #14161a)', border: '1px solid var(--lusso-mist, #dcd8d2)', boxShadow: 'var(--lq-shadow)', backdropFilter: 'var(--lq-deep-frost)', fontSize: 13 }}>{hoveredEntry.label}</div>}
        {entry && <section aria-label="Window details" style={{ position: 'absolute', right: 12, bottom: 12, zIndex: 3, width: 'calc(100% - 24px)', maxWidth: 380, maxHeight: '45%', overflowY: 'auto', padding: 16, boxSizing: 'border-box', background: 'var(--lq-deep, #fff)', color: 'var(--lusso-ink, #14161a)', border: '1px solid var(--lusso-mist, #dcd8d2)', borderRadius: 14, boxShadow: 'var(--lq-shadow)', backdropFilter: 'var(--lq-deep-frost)', cursor: 'default' }}
          onPointerDown={ev => ev.stopPropagation()} onDoubleClick={ev => ev.stopPropagation()}>
          <div style={{ display: 'flex', alignItems: 'start', gap: 10 }}>
            <h2 style={{ margin: 0, flex: 1, fontSize: 16, lineHeight: 1.4 }}>{entry.label}</h2>
            <button type="button" aria-label="Close window details" className="quote-plan-control quote-plan-icon" onClick={() => setSelected('')}><X size={17} aria-hidden="true" /></button>
          </div>
          {!info.selectionControls?.length && <p style={{ margin: '8px 0', fontSize: 14 }}>{info.title}</p>}
          {!entry.geometry && <p style={{ fontSize: 12, color: 'var(--lusso-stone, #746b64)' }}>This window has not been marked on the plan yet.</p>}
          {(info.details || []).map((detail, i) => <p key={i} style={{ margin: '6px 0', fontSize: 13, lineHeight: 1.5, color: 'var(--lusso-graphite, #4b4742)' }}>
            {info.details.length > 1 && <strong>{detail.name}<br /></strong>}
            {[detail.fabric, detail.operation].filter(Boolean).join(' · ') || detail.description}
          </p>)}
          {info.selectionControls}
          {!info.selectionControls?.length && info.priceText && <p style={{ margin: '10px 0', fontSize: 18 }}>{info.priceText} <small style={{ fontSize: 11, color: 'var(--lusso-stone, #746b64)' }}>ex GST</small></p>}
          {quoteTotal && <div role="status" aria-live="polite" aria-label="Quote total" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: '1px solid var(--lusso-mist, #dcd8d2)', paddingTop: 12, marginTop: 12, fontSize: 14 }}><span>Quote total</span><strong>{quoteTotal}</strong></div>}
          {info.targetKey && <button type="button" className="quote-plan-control quote-plan-primary" style={{ marginTop: 4 }} onClick={() => { onClose(); onJump(info.targetKey); }}>View quote item</button>}
        </section>}
      </div>
      <div className="quote-plan-hint">
        Click a window for details · Scroll or pinch to zoom · Drag to move
      </div>
    </div>, document.body,
  );
}
