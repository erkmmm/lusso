import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { animate, useReducedMotion } from 'motion/react';
import { focusPlanEntry, planEntryKey, zoomAt } from '../lib/planViewer';

const control = { font: 'inherit', fontSize: 14, color: '#fff', background: '#30353b', border: '1px solid #69717b', borderRadius: 8, padding: '10px 13px', minHeight: 44, cursor: 'pointer' };
const initialView = { zoom: 1, x: 0, y: 0 };

/** A viewport-sized portal also works inside the quote preview's own dialog. */
export default function QuotePlanViewer({ page, pages, entries, resolve, onPageChange, onClose, onJump }) {
  const root = useRef(null), surface = useRef(null), close = useRef(null);
  const pointers = useRef(new Map());
  const animation = useRef(null);
  const reducedMotion = useReducedMotion();
  const viewRef = useRef(initialView);
  const [view, setView] = useState(initialView);
  const [bounds, setBounds] = useState({ width: 1, height: 1 });
  const [selected, setSelected] = useState('');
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
  const reset = () => { animateTo(initialView); setSelected(''); };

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
    const wheel = e => { e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom * Math.exp(-e.deltaY * 0.002), point(e))); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [change]);

  const entry = entries.find(e => planEntryKey(e) === selected);
  const info = entry ? resolve(entry) : null;
  const currentEntries = entries.filter(e => e.pageNumber === page.pageNumber && e.geometry).sort((a, b) => a.number - b.number);
  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label="Full screen plan" style={{ position: 'fixed', inset: 0, zIndex: 10000, width: '100vw', height: '100dvh', display: 'flex', flexDirection: 'column', background: '#171b20', color: '#fff', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: 'max(10px, env(safe-area-inset-top)) 12px 10px' }}>
        <strong style={{ marginRight: 'auto' }}>Your plan · Page {page.pageNumber}</strong>
        {pages.length > 1 && <select aria-label="Plan page" value={page.pageNumber} style={control} onChange={e => onPageChange(pages.find(p => p.pageNumber === Number(e.target.value)))}>{pages.map(p => <option key={p.path} value={p.pageNumber}>Page {p.pageNumber}</option>)}</select>}
        <button style={control} aria-label="Zoom out" disabled={view.zoom <= 1} onClick={() => animateTo(zoomAt(viewRef.current, view.zoom / 1.5))}>−</button>
        <output aria-label="Plan zoom" style={{ minWidth: 45, textAlign: 'center' }}>{Math.round(view.zoom * 100)}%</output>
        <button style={control} aria-label="Zoom in" disabled={view.zoom >= 8} onClick={() => animateTo(zoomAt(viewRef.current, view.zoom * 1.5))}>+</button>
        <button style={control} onClick={reset}>Fit plan</button>
        <button ref={close} style={control} onClick={onClose} aria-label="Close full screen plan">Close ✕</button>
        {currentEntries.length > 0 && <select aria-label="Find a blind" style={{ ...control, width: '100%', maxWidth: 430 }} value={selected} onChange={e => {
          setSelected(e.target.value);
          const target = currentEntries.find(x => planEntryKey(x) === e.target.value);
          animateTo(target ? focusPlanEntry(target, size, fit) : initialView);
        }}><option value="">Find a blind on this page…</option>{currentEntries.map(e => <option key={planEntryKey(e)} value={planEntryKey(e)}>{e.number}. {e.label} — {e.product || 'Covering'}</option>)}</select>}
      </div>
      <div ref={surface} role="region" aria-label={`Plan page ${page.pageNumber}, drag to move`} tabIndex={0}
        style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', touchAction: 'none', cursor: 'grab', outlineOffset: -3 }}
        onKeyDown={e => {
          const direction = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] }[e.key];
          if (direction) { e.preventDefault(); change({ ...viewRef.current, x: viewRef.current.x + direction[0], y: viewRef.current.y + direction[1] }); }
          if (e.key === '+' || e.key === '=') { e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom * 1.5)); }
          if (e.key === '-') { e.preventDefault(); change(zoomAt(viewRef.current, viewRef.current.zoom / 1.5)); }
          if (e.key === '0') { e.preventDefault(); reset(); }
        }}
        onDoubleClick={e => animateTo(view.zoom > 1 ? initialView : zoomAt(viewRef.current, 3, point(e)))}
        onPointerDown={e => { if (e.button !== 0) return; animation.current?.stop(); animation.current = null; e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, point(e)); }}
        onPointerMove={e => {
          if (!pointers.current.has(e.pointerId)) return;
          const before = [...pointers.current.values()], old = pointers.current.get(e.pointerId), now = point(e);
          pointers.current.set(e.pointerId, now);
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
        onPointerUp={e => pointers.current.delete(e.pointerId)} onPointerCancel={e => pointers.current.delete(e.pointerId)} onLostPointerCapture={e => pointers.current.delete(e.pointerId)}>
        <div data-plan-image style={{ position: 'absolute', left: '50%', top: '50%', width: size.width * fit, height: size.height * fit, transformOrigin: 'center', transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.zoom})`, userSelect: 'none', pointerEvents: 'none' }}>
          <img src={page.url} alt={`Plan page ${page.pageNumber}`} draggable={false} style={{ display: 'block', width: '100%', height: '100%', background: '#fff' }} />
          {entry?.geometry?.anchor && <span style={{ position: 'absolute', left: `${entry.geometry.anchor.u * 100}%`, top: `${entry.geometry.anchor.v * 100}%`, transform: 'translate(-50%,-50%)', width: 24 / view.zoom, height: 24 / view.zoom, borderRadius: '50%', border: `${3 / view.zoom}px solid #f59e0b`, boxShadow: `0 0 0 ${5 / view.zoom}px #fff9` }} />}
        </div>
      </div>
      <div style={{ padding: '10px 14px max(10px, env(safe-area-inset-bottom))', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
        {entry ? <><span style={{ flex: 1 }}>{entry.label} · {info.title}{info.priceText ? ` · ${info.priceText}` : ''}</span>{info.targetKey && <button style={control} onClick={() => { onClose(); onJump(info.targetKey); }}>View quote item</button>}</> : <span>Scroll or pinch to zoom · Drag to move · Double-click to zoom · Fit plan to reset</span>}
      </div>
    </div>, document.body,
  );
}
