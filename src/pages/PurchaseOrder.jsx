import StickyActionBar from '../components/StickyActionBar';
import {approvedOrderSelection} from '../lib/workflowOverview';
import {useEditorSaveShortcut} from '../hooks/useEditorSaveShortcut';
import {useProjectSearchParams} from '../contexts/ProjectWorkspaceContext';
import {useProjectParams} from '../contexts/ProjectWorkspaceContext';
import { useState, useRef, useEffect, useCallback } from 'react';
import {Link} from 'react-router-dom';
import { format, addDays } from 'date-fns';
import { v4 as uuidv4 } from 'uuid';
import { Download, Printer, FileText, Send, Loader, Save, Trash2, Plus, ChevronDown, Ruler, AlertTriangle, History } from 'lucide-react';
import {
  getMeasureSheet, saveMeasureSheet, getActiveProductTypes, getCustomer, getJob,
  getPoPresets, getPoPresetForEmail, savePoPreset, deletePoPreset,
  getPurchaseOrder, getPurchaseOrdersBySheet, savePurchaseOrder, getQuotesByJob, getMeasureSheetsByJob, getPurchaseOrdersByJob,
  addActivity, advanceJobStatus, orderGate,
} from '../store/data';
import { useProfile } from '../contexts/UserProfileContext';
import { sendPurchaseOrder } from '../lib/email';
import { toast } from '../components/ToastContainer';
import Card from '../components/Card';
import CollapsibleSection from '../components/CollapsibleSection';
import useCollapsedSections from '../hooks/useCollapsedSections';
import PoPreview from '../components/PoPreview';
import PoHistoryList from '../components/PoHistoryList';
import MeasureSheetTable from '../components/MeasureSheetTable';
import {
  PO_HEADERS, MOTOR_HEADER, rowCells, buildPoSnapshot, isCurtainLine,
  wandIsEmpty, remoteIsEmpty,
  buildPoPdfBase64, downloadPoPdf, exportPoXlsx, printPoNode, poFileBase,
} from '../lib/poDocument';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RECIPIENT_KEY = 'lusso_po_recipient';

// ── Wand rules ────────────────────────────────────────────────────────────────
// Wands required per curtain, keyed by Control code. Most specific code first
// so "C/O F/R" isn't caught by "C/O" or "F/R".
// Keys are letters-only so every notation matches: FR / F/R, C/O-FR / C/O F/R,
// C/O / CO, etc. Most specific first so C/O-FR isn't caught by C/O or F/R.
const WAND_RULES = [
  { code: 'COFR', wands: 4 },
  { code: 'CO',   wands: 2 },
  { code: 'FR',   wands: 2 },
  { code: 'LHS',  wands: 1 },
  { code: 'RHS',  wands: 1 },
];
const normOp = (op) => String(op || '').toUpperCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
const opKey  = (op) => String(op || '').toUpperCase().replace(/[^A-Z]/g, ''); // letters only
function wandsForOp(op) {
  const k = opKey(op);
  if (!k) return 0;
  for (const r of WAND_RULES) if (k === r.code) return r.wands;      // exact
  for (const r of WAND_RULES) if (k.includes(r.code)) return r.wands; // tolerant of extra text
  return 0;
}

// ── Motor side vs stack side ─────────────────────────────────────────────────
// A one-way draw curtain stacks on its control side, and the motor belongs at
// that same end so it finishes up hidden behind the stacked fabric. A left
// motor against a right-stacking curtain (or the reverse) is a keying slip that
// only shows itself once the track has been made — so it gets flagged here,
// while the PO can still be changed.
// C/O, C/O-FR and FR stack at both ends, so either motor side is valid.
const BOTH_ENDS = ['CO', 'COFR', 'FR'];
// Normalise a Control / Motor side value to 'L', 'R', or null when it doesn't
// pin down one end (blank, N/A, or a both-ends control).
function sideCode(value) {
  const k = String(value || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!k || BOTH_ENDS.includes(k)) return null;
  if (k === 'L' || k === 'LEFT'  || k === 'LHS') return 'L';
  if (k === 'R' || k === 'RIGHT' || k === 'RHS') return 'R';
  return null;
}
const SIDE_WORD = { L: 'left', R: 'right' };

export default function PurchaseOrder() {
  const editorRef=useRef(null),saveButtonRef=useRef(null),reviewRef=useRef(null);
  const collapse = useCollapsedSections('purchaseorder');
  const { id } = useProjectParams();
  const [searchParams] = useProjectSearchParams();
  const { displayName = '' } = useProfile() || {};

  // ── The measure sheet, editable from here ─────────────────────────────────
  // Held in state rather than read fresh each render, because this page now
  // edits it. Everything downstream — the curtain list, the rows, the preview —
  // derives from this, so a correction made here shows up on the PO instantly
  // AND lands on the sheet itself. Fixing a width used to mean leaving the
  // half-built order, editing the sheet, and coming back to start again.
  const [sheet, setSheet] = useState(() => getMeasureSheet(id));
  const productTypes = getActiveProductTypes();
  const customer = sheet ? getCustomer(sheet.customerId) : null;
  const job = sheet?.jobId ? getJob(sheet.jobId) : null;

  // ?po=<id> re-opens a saved order — a draft you left, or one that has already
  // gone out. Every input is restored from the stored copy, so the edit starts
  // from the document you had rather than from a blank order.
  const reopenedId = searchParams.get('po') || null;
  const reopened = reopenedId ? getPurchaseOrder(reopenedId) : null;
  // A saved draft is where you left off; `snapshot` is the last document that
  // actually went out. Prefer the draft — that's the whole point of saving one.
  const reopenedSnap = reopened?.draftSnapshot || reopened?.snapshot || null;
  const [savedSignature,setSavedSignature]=useState(()=>reopenedSnap?JSON.stringify(reopenedSnap):null);
  const [savedAt,setSavedAt]=useState(reopened?.updatedAt || null);
  useEditorSaveShortcut(editorRef,saveButtonRef,Boolean(sheet));

  // A re-issue keeps the date the order was first placed — it is the same PO
  // under the same number, not a new one.
  const dateOrdered = reopened?.dateOrdered || format(new Date(), 'dd/MM/yyyy');
  const jobNumber = job?.jobNumber || '';
  const customerName = customer?.name || '';
  const defaultMessage = `Hi,\n\nPlease find attached the curtain purchase order${jobNumber ? ` for job ${jobNumber}` : ''}${customerName ? ` (${customerName})` : ''}.\n\nThanks,\nLusso`;

  // React Compiler memoizes these — a manual useMemo can't be preserved once
  // the derived objects flow into other hooks, so leave them as plain derivations.
  const allCurtains = (sheet?.lineItems || []).filter(isCurtainLine).map((it, i) => ({ ...it, _key: it.id || `idx-${i}` }));
  const approvedSelection=job?approvedOrderSelection(job,getQuotesByJob(job.id),getMeasureSheetsByJob(job.id),getPurchaseOrdersByJob(job.id),sheet?.id):null;

  // Which line items go on THIS order — some curtains may go to a different
  // supplier, or the customer didn't proceed with all of them. Excluded by
  // key, so a fresh order includes everything by default.
  const [excludedKeys, setExcludedKeys] = useState(() => {
    // Re-opened order: keep exactly the lines that were on it.
    if (reopenedSnap?.lineKeys?.length) {
      const on = new Set(reopenedSnap.lineKeys);
      return new Set(allCurtains.filter(c => !on.has(c._key)).map(c => c._key));
    }
    if(approvedSelection)return new Set(allCurtains.filter(c=>!approvedSelection.lineIds.has(c._key)).map(c=>c._key));
    return new Set();
  });
  const curtains = allCurtains.filter(c => !excludedKeys.has(c._key));
  const toggleCurtain = (key) => setExcludedKeys(prev => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });

  // ── Check-measure gate ────────────────────────────────────────────────────
  // Curtains are cut to size and non-returnable. A line whose dimensions were
  // scaled off a plan is an estimate, so ordering against one is how a whole
  // job becomes scrap. The gate covers only the curtains ON THIS ORDER, and it
  // can be overridden — but only deliberately, and the override is logged.
  const gate = orderGate(curtains,sheet);
  const [gateOverride, setGateOverride] = useState(false);
  const blocked = gate.blocked && !gateOverride;

  // Split-across-suppliers flow: keys already put on a PO this session (sent,
  // downloaded or printed). Whatever's left over can be carried into a fresh
  // order in one tap without re-ticking.
  const [orderedKeys, setOrderedKeys] = useState(() => new Set());
  const [nextDismissed, setNextDismissed] = useState(false);
  const markOrdered = () => {
    // An override is a deliberate decision to order against plan-scaled sizes.
    // Record who made it and on what — this is the line that gets looked up
    // when a workroom asks why a curtain came back 40 mm short.
    if (gate.blocked && gateOverride && job?.id) {
      addActivity({
        jobId: job.id,
        type: 'purchase-order',
        message: `PO placed with ${gate.count} un-check-measured plan estimate${gate.count === 1 ? '' : 's'}: ${gate.labels.join(', ')}`,
        user: displayName || 'Someone',
      });
    }
    setOrderedKeys(prev => new Set([...prev, ...curtains.map(c => c._key)]));
    setNextDismissed(false); // re-arm the carry-over prompt for the new leftover
  };
  const remaining = allCurtains.filter(c => !orderedKeys.has(c._key));
  const startNextPO = () => {
    // Keep only the not-yet-ordered curtains selected.
    setExcludedKeys(new Set(orderedKeys));
    setPoId(null); // a genuinely different order — files as its own PO
    setRecipient('');
    setNextDismissed(true); // those items are now selected — hide the prompt until the next order
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(`Next order started — ${remaining.length} remaining curtain${remaining.length !== 1 ? 's' : ''} selected.`);
  };

  // Per-order inputs
  const [dateRequired, setDateRequired] = useState(reopened?.dateRequired || '');
  const [extraNotes, setExtraNotes] = useState(reopened?.extraNotes || '');

  // The order this page is writing to. Set once the PO has been issued (or on
  // re-open), so a second action on the same order updates that history entry
  // instead of filing a duplicate.
  const [poId, setPoId] = useState(reopenedId);
  const [history, setHistory] = useState(() => getPurchaseOrdersBySheet(id));
  const issued = poId ? history.find(po => po.id === poId) : null;

  // A line that was on the original order but has since been deleted from the
  // measure sheet can't be rebuilt here — say so rather than quietly dropping it.
  const missingLines = (reopenedSnap?.lineKeys || [])
    .filter(k => !allCurtains.some(c => c._key === k)).length;

  // Repeatable accessory entries (hidden until added; blanks omitted from PO).
  const [wands, setWands] = useState(() => (reopenedSnap?.wands || []).map(w => ({ id: uuidv4(), ...w })));     // { id, qty, colour, length }
  const [remotes, setRemotes] = useState(() => (reopenedSnap?.remotes || []).map(r => ({ id: uuidv4(), ...r }))); // { id, qty, type, colour }
  const addWand    = () => setWands(w => [...w, { id: uuidv4(), qty: '', colour: '', length: '' }]);
  const updateWand = (id, f, v) => setWands(w => w.map(x => x.id === id ? { ...x, [f]: v } : x));
  const removeWand = (id) => setWands(w => w.filter(x => x.id !== id));

  // Wands required from the curtains' Control codes (F/R, LHS, RHS, C/O…), × line
  // qty. Plain derivation — React Compiler memoizes it (curtains is recomputed
  // each render, so a manual useMemo dep can't be preserved).
  const wandCalc = (() => {
    const byCode = {};
    let total = 0, unmatched = 0;
    curtains.forEach(c => {
      const per = wandsForOp(c.control);
      const qty = Math.max(1, Number(c.quantity) || 1);
      if (per <= 0) { if (c.control) unmatched += 1; return; }
      const code = normOp(c.control);
      byCode[code] = byCode[code] || { count: 0, wands: 0 };
      byCode[code].count += qty;
      byCode[code].wands += per * qty;
      total += per * qty;
    });
    return { total, byCode, unmatched };
  })();

  const addSuggestedWands = () => setWands(w => [...w, { id: uuidv4(), qty: String(wandCalc.total), colour: '', length: '' }]);
  const addRemote    = () => setRemotes(r => [...r, { id: uuidv4(), qty: '', type: '', colour: '' }]);
  const updateRemote = (id, f, v) => setRemotes(r => r.map(x => x.id === id ? { ...x, [f]: v } : x));
  const removeRemote = (id) => setRemotes(r => r.filter(x => x.id !== id));

  const [recipient, setRecipient] = useState(() => reopened?.recipient || localStorage.getItem(RECIPIENT_KEY) || '');
  const [sending, setSending] = useState(false);
  const [presets, setPresets] = useState(() => getPoPresets());
  // Body initialises from the remembered recipient's preset (or the default),
  // then auto-fills on recipient change via applyRecipient() — stays editable.
  const [message, setMessage] = useState(() => {
    if (reopened?.message) return reopened.message;
    const preset = getPoPresetForEmail(localStorage.getItem(RECIPIENT_KEY) || '');
    return preset ? preset.message : defaultMessage;
  });

  // Set the recipient and, if it matches a saved preset, auto-fill the body.
  const applyRecipient = (value) => {
    setRecipient(value);
    const preset = getPoPresetForEmail(value);
    if (preset) setMessage(preset.message);
  };


  // ── Writing the sheet back ────────────────────────────────────────────────
  // Debounced, like the measure sheet page: a width is typed a digit at a time
  // and each one must not be a write. The latest sheet rides in a ref so the
  // timer always flushes what is on screen now, and a pending edit is flushed
  // on unmount so navigating away cannot lose it.
  const sheetRef = useRef(sheet);
  useEffect(() => { sheetRef.current = sheet; }, [sheet]);
  const flushRef = useRef(null);          // the pending timer
  const shrinkRef = useRef(false);        // a deliberate delete may shrink the sheet
  // The version this page is editing from — see saveMeasureSheet. The measure
  // sheet is very often open in another tab while a PO is built from it, which
  // is exactly the case that used to end in one of them silently losing.
  const baseUpdatedAtRef = useRef(sheet?.updatedAt || null);
  const [sheetConflict, setSheetConflict] = useState(false);

  const persistSheet = useCallback(() => {
    const next = sheetRef.current;
    if (!next?.id) return;
    try {
      const saved = saveMeasureSheet(next, {
        allowShrink: shrinkRef.current,
        baseUpdatedAt: baseUpdatedAtRef.current,
      });
      // Refused: the stored copy moved on. Say so rather than looping on a
      // write that will keep being refused.
      if (saved?.__conflict) { setSheetConflict(true); return; }
      if (saved?.updatedAt) baseUpdatedAtRef.current = saved.updatedAt;
      shrinkRef.current = false;
      setSheetConflict(false);
    } catch (e) {
      console.error('[PO] could not save the measure sheet', e);
      toast('Could not save that change to the measure sheet.', 'error');
    }
  }, []);

  // Drop what is on screen here and take the stored copy.
  const reloadSheet = useCallback(() => {
    const fresh = getMeasureSheet(sheetRef.current?.id);
    if (!fresh) return;
    baseUpdatedAtRef.current = fresh.updatedAt || null;
    setSheet(fresh);
    setSheetConflict(false);
    toast('Loaded the newer measure sheet.');
  }, []);

  const queueSheetSave = useCallback(() => {
    if (flushRef.current) clearTimeout(flushRef.current);
    flushRef.current = setTimeout(() => { flushRef.current = null; persistSheet(); }, 800);
  }, [persistSheet]);

  useEffect(() => () => {
    // Unmount: flush anything still waiting rather than dropping it.
    if (flushRef.current) { clearTimeout(flushRef.current); persistSheet(); }
  }, [persistSheet]);

  // MeasureSheetTable addresses lines by index into the array it was given, so
  // it is handed the WHOLE sheet, not just the curtains. Filtering would mean
  // translating every index back, and getting that wrong edits the wrong line.
  const setLineItem = useCallback((idx, field, value) => {
    setSheet(prev => {
      if (!prev?.lineItems?.[idx]) return prev;
      const lineItems = prev.lineItems.map((li, i) => (i === idx ? { ...li, [field]: value } : li));
      return { ...prev, lineItems };
    });
    queueSheetSave();
  }, [queueSheetSave]);

  const removeLineItem = useCallback((idx) => {
    shrinkRef.current = true;   // asked for, so the content guard should allow it
    setSheet(prev => (
      !prev?.lineItems || prev.lineItems.length <= 1
        ? prev
        : { ...prev, lineItems: prev.lineItems.filter((_, i) => i !== idx) }
    ));
    queueSheetSave();
  }, [queueSheetSave]);

  // Per-line motor side, keyed by item id (defaults to the stored motorSide).
  // Only the per-ORDER overrides are stored here; the sheet's own motorSide is
  // the fallback. Seeding this with every line's value (as it used to) froze a
  // copy at mount, so a motor side corrected in the sheet editor below would
  // never reach the PO.
  const [motorSides, setMotorSides] = useState(() => ({ ...(reopenedSnap?.motorSides || {}) }));
  const motorFor = (it) => motorSides[it._key] ?? it.motorSide ?? '';
  const setMotor = (it, v) => setMotorSides(m => ({ ...m, [it._key]: v }));

  // Motorised tracks are the exception, so the Motor side column is off by
  // default and only added when this order actually has motors. Remembered.
  const [motorised, setMotorised] = useState(() =>
    reopenedSnap ? !!reopenedSnap.motorised : localStorage.getItem('lusso_po_motorised') === 'true');
  const [motorOpen, setMotorOpen] = useState(() =>
    reopenedSnap ? !!reopenedSnap.motorised : localStorage.getItem('lusso_po_motorised') === 'true');
  const [curtainsOpen, setCurtainsOpen] = useState(false);
  const [sheetEditOpen, setSheetEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const toggleMotorised = () => setMotorised(v => { const n = !v; localStorage.setItem('lusso_po_motorised', String(n)); return n; });

  // Accessory reminder: the pending action sits here while the prompt is up,
  // and each kind is only ever asked about once (see withAccessoryCheck below).
  const [accessoryPrompt, setAccessoryPrompt] = useState(null);
  const [accessoryAcked, setAccessoryAcked] = useState({});

  if (!sheet) {
    return (
      <div className="p-6 max-w-7xl mx-auto">
        <p className="mt-6 text-slate-500">Measure sheet not found.</p>
      </div>
    );
  }

  // Show the Motor side column when the order is flagged motorised OR any
  // curtain actually has a motor side filled in — a populated column must
  // never be dropped from the PO output.
  const hasMotorData = curtains.some(it => String(motorFor(it) || '').trim() !== '');
  const showMotor = motorised || hasMotorData;
  const headers = showMotor ? PO_HEADERS : PO_HEADERS.filter(h => h !== MOTOR_HEADER);
  const rows = curtains.map((it, i) => {
    const cells = rowCells(it, i, motorFor(it));
    return showMotor ? cells : cells.slice(0, -1);
  });

  // Motor side vs stack side. Only meaningful once this is a motorised order —
  // a curtain with no motor, or a control that stacks both ends, can't clash.
  const motorClashes = !showMotor ? [] : curtains.reduce((acc, it, i) => {
    const stack = sideCode(it.control);
    const motor = sideCode(motorFor(it));
    if (stack && motor && stack !== motor) {
      acc.push({ key: it._key, index: i, label: it.location || `Curtain ${i + 1}`, stack, motor, control: it.control || '' });
    }
    return acc;
  }, []);
  const clashKeys = new Set(motorClashes.map(c => c.key));
  const clashRows = new Set(motorClashes.map(c => c.index));

  // Jump straight to the per-curtain motor inputs from the warning banner.
  const openMotorSides = () => {
    setMotorOpen(true);
    requestAnimationFrame(() => {
      document.getElementById('po-motor-sides')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Only entries with at least one filled field reach the PO.
  const liveWands = wands.filter(w => !wandIsEmpty(w));
  const liveRemotes = remotes.filter(r => !remoteIsEmpty(r));

  // ── Accessory reminder ────────────────────────────────────────────────────
  // The accessories are the easiest thing to forget, and a missing one means a
  // second order to the same supplier. A motorised line needs a remote to drive
  // it; a line with no motor is hand-drawn and needs a wand. The two never
  // apply at once — a motorised order isn't asked about wands.
  const motorLineCount = curtains.filter(it => String(motorFor(it) || '').trim() !== '').length;
  const missingAccessory =
    motorLineCount > 0 ? (liveRemotes.length === 0 ? 'remotes' : null)
                       : (liveWands.length === 0 ? 'wands' : null);

  // Wraps an outgoing action (send / print / PDF / XLSX). Asked once per kind —
  // after that the user has answered it and the PO gets out of the way.
  const withAccessoryCheck = (verb, action) => () => {
    if (missingAccessory && !accessoryAcked[missingAccessory]) {
      setAccessoryPrompt({ kind: missingAccessory, verb, action });
      return;
    }
    action();
  };
  const confirmAccessoryPrompt = () => {
    const pending = accessoryPrompt;
    setAccessoryPrompt(null);
    if (!pending) return;
    setAccessoryAcked(a => ({ ...a, [pending.kind]: true }));
    pending.action();
  };
  const goToAccessories = () => {
    setAccessoryPrompt(null);
    collapse.setOpen('accessories', true);
    requestAnimationFrame(() => {
      document.getElementById('po-accessories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // ── The document itself ────────────────────────────────────────────────────
  // One frozen object holding both the PO as it prints and the inputs behind
  // it. Everything downstream — preview, PDF, XLSX, email, history — reads
  // this, so the stored copy of a sent order is the order that was sent.
  const snapshot = buildPoSnapshot({
    jobNumber, customerName, dateOrdered, dateRequired,
    headers, rows, showMotor, motorised,
    wands, remotes, extraNotes,
    lineKeys: curtains.map(c => c._key),
    motorSides,
    recipient: recipient.trim(),
    message,
  });

  const subject = `Curtain Purchase Order${jobNumber ? ` – ${jobNumber}` : customerName ? ` – ${customerName}` : ''}`;

  /**
   * File the order in the PO history.
   *
   * The first outgoing action on an order creates the entry; anything after
   * that (a re-print, a re-send, a re-issue after editing) updates the same
   * one, so the history holds orders rather than button presses.
   */
  const recordPo = (status, extra = {}) => {
    const asDraft = status === 'draft';
    try {
      const record = savePurchaseOrder({
        id: poId || undefined,
        status,
        jobId: sheet?.jobId || null,
        measureSheetId: id,
        customerId: sheet?.customerId || null,
        customerName, jobNumber,
        recipient: recipient.trim(),
        subject,
        message,
        dateOrdered,
        dateRequired,
        extraNotes,
        itemCount: rows.length,
        // A draft files the work in progress and leaves the issued document
        // alone; issuing writes the document and clears the draft.
        ...(asDraft ? { draftSnapshot: snapshot } : { snapshot }),
        createdBy: displayName || 'Someone',
        ...extra,
      });
      setPoId(record.id);
      setHistory(getPurchaseOrdersBySheet(id));
      setSavedSignature(JSON.stringify(snapshot));
      setSavedAt(new Date().toISOString());
      return record;
    } catch (e) {
      // History is a record, not a gate — a PO must still go out if it fails.
      console.error('[PO] could not file the order in history', e);
      return null;
    }
  };

  /**
   * Keep the order without issuing it.
   *
   * Deliberately skips the check-measure gate and the accessory reminder: both
   * exist to stop a BAD ORDER going out, and nothing goes out here. Blocking a
   * save behind them would just mean the work is lost instead.
   */
  const handleSaveDraft = () => {
    const record = recordPo('draft');
    if (!record) { toast('Could not save the draft.', 'error'); return; }
    toast(`Saved — ${record.poNumber} is in the order history.`);
  };

  const handleExport = () => {
    exportPoXlsx(snapshot);
    recordPo('exported');
    markOrdered();
  };

  const handlePrint = () => {
    printPoNode('po-print');
    recordPo('printed');
    markOrdered();
  };

  const handleDownloadPdf = async () => {
    try {
      await downloadPoPdf(snapshot);
      recordPo('downloaded');
      markOrdered();
    } catch (e) {
      console.error('[PO] PDF download failed', e);
      toast('Could not generate the PDF.', 'error');
    }
  };

  const handleSend = async () => {
    const to = recipient.trim();
    if (!EMAIL_RE.test(to)) { toast('Enter a valid recipient email address.', 'error'); return; }
    if (!curtains.length) { toast('No curtains to send.', 'error'); return; }
    setSending(true);
    try {
      const contentBase64 = await buildPoPdfBase64(snapshot);
      const result = await sendPurchaseOrder({
        to,
        subject,
        message: (message || '').trim() || defaultMessage,
        filename: `${poFileBase(snapshot)}.pdf`,
        contentBase64,
        jobId: sheet?.jobId,   // so the send is logged against the job
      });
      localStorage.setItem(RECIPIENT_KEY, to);
      // Only treat the order as placed on a CONFIRMED send. An unconfirmed 2xx
      // (ambiguous response) must not silently advance the job to "Ordered".
      if (result?.unconfirmed) {
        toast(`Sent to ${to}, but delivery wasn't confirmed — the job status was left unchanged.`, 'error');
      } else {
        const record = recordPo('sent', { recipient: to, sentAt: new Date().toISOString() });
        if (sheet.jobId) {
          addActivity({
            jobId: sheet.jobId,
            type: 'po_sent',
            message: `Curtain PO${record?.poNumber ? ` ${record.poNumber}` : ''} sent to ${to}`,
            user: displayName || 'System',
          });
          advanceJobStatus(sheet.jobId, 'Ordered', displayName || 'System');
        }
        markOrdered();
        toast(`Purchase order sent to ${to}.`);
      }
    } catch (err) {
      toast(err.message || 'Could not send the purchase order.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSavePreset = () => {
    const email = recipient.trim();
    if (!EMAIL_RE.test(email)) { toast('Enter a valid email before saving a preset.', 'error'); return; }
    savePoPreset({ email, message });
    setPresets(getPoPresets());
    toast(`Saved message preset for ${email}.`);
  };

  const handleDeletePreset = (preset) => {
    deletePoPreset(preset.id);
    setPresets(getPoPresets());
    toast('Preset deleted.', 'info');
  };

  const activePreset = getPoPresetForEmail(recipient);

  const inputCls = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400';

  return (
    <div ref={editorRef} className="order-editor p-4 sm:p-6 max-w-7xl mx-auto space-y-6 pb-28">

      {/* Header — review the PO before issuing it. */}
      <Card className="p-5 project-view-toolbar">
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <FileText size={18} /> Curtain Purchase Order
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          {curtains.length === allCurtains.length
            ? `${curtains.length} curtain${curtains.length !== 1 ? 's' : ''}`
            : `${curtains.length} of ${allCurtains.length} curtains selected`} from {customerName || 'this sheet'}
          {jobNumber ? ` · ${jobNumber}` : ''}
        </p>
        <p className="text-xs text-slate-400 mt-1.5">Review the selected items and order details before sending. Save now keeps your work without issuing the order.</p>
        {!reopened && approvedSelection && <p className="mt-3 text-xs text-amber-700">Preselected from accepted quote {approvedSelection.quoteNumber}: approved openings without an issued order. Review the selected curtains before sending.{approvedSelection.unmatched>0?` ${approvedSelection.unmatched} approved item(s) need matching or an external order check.`:''}</p>}
      </Card>

      {/* Picking a saved order back up. A draft has not gone anywhere, so it
          must not be dressed up as a re-issue — saying "the supplier will need
          the new copy" about a document no supplier has ever seen is how you
          get a needless phone call. */}
      {issued && (
        <div className={`rounded-xl px-4 py-3 border flex items-start gap-3 ${
          issued.status === 'draft' ? 'bg-slate-50 border-slate-200' : 'bg-amber-50 border-amber-200'
        }`}>
          <History size={18} className={`mt-0.5 flex-shrink-0 ${issued.status === 'draft' ? 'text-slate-400' : 'text-amber-500'}`} />
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-semibold ${issued.status === 'draft' ? 'text-slate-700' : 'text-amber-800'}`}>
              {issued.status === 'draft'
                ? `Picking up ${issued.poNumber || 'a saved draft'} — not sent yet`
                : `Editing ${issued.poNumber || 'a purchase order'} that has already gone out`}
            </p>
            <p className={`text-xs mt-0.5 ${issued.status === 'draft' ? 'text-slate-500' : 'text-amber-700'}`}>
              {issued.status === 'draft'
                ? 'Saved but never issued. Keep editing and save again, or send it when it\'s ready.'
                : <>
                    {issued.status === 'sent' && issued.recipient ? `Sent to ${issued.recipient}. ` : ''}
                    Send or download it again to re-issue — any change makes it revision {(issued.revision || 1) + 1},
                    and the supplier will need the new copy.
                  </>}
            </p>
            {missingLines > 0 && (
              <p className="text-xs text-orange-700 font-medium mt-1">
                {missingLines} curtain{missingLines === 1 ? '' : 's'} on the saved order {missingLines === 1 ? 'is' : 'are'} no
                longer on the measure sheet, so {missingLines === 1 ? "it isn't" : "they aren't"} on this one.
                {issued.status === 'draft' ? '' : ` The copy that went out still shows ${missingLines === 1 ? 'it' : 'them'}.`}
              </p>
            )}
            <Link to={`/purchase-orders/${issued.id}`} className="text-xs font-medium text-amber-700 hover:underline mt-1 inline-block">
              {issued.status === 'draft' ? 'Open the saved order' : 'See the copy that went out'}
            </Link>
          </div>
        </div>
      )}

      {/* Orders already placed off this sheet */}
      {history.length > 0 && (
        <Card>
          <button type="button" onClick={() => setHistoryOpen(o => !o)} aria-expanded={historyOpen}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/60 transition-colors">
            <div className="min-w-0">
              <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                <History size={15} className="text-slate-400" /> Purchase order history
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {history.length} order{history.length !== 1 ? 's' : ''} placed off this sheet — open one to see exactly what was sent, or to edit and re-issue it.
              </p>
            </div>
            <ChevronDown size={16} className={`text-slate-400 flex-shrink-0 transition-transform ${historyOpen ? 'rotate-180' : ''}`} />
          </button>
          {historyOpen && (
            <div className="border-t border-slate-100">
              <PoHistoryList orders={history} currentId={poId} />
            </div>
          )}
        </Card>
      )}

      {/* Check-measure gate — the last stop before size errors become scrap */}
      {gate.blocked && (
        <div className={`rounded-xl px-4 py-3 border ${gateOverride ? 'bg-slate-50 border-slate-200' : 'bg-red-50 border-red-200'}`}>
          <div className="flex items-start gap-3">
            <Ruler size={18} className={gateOverride ? 'text-slate-400 mt-0.5' : 'text-red-500 mt-0.5'} />
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-semibold ${gateOverride ? 'text-slate-700' : 'text-red-800'}`}>
                {gate.count} curtain{gate.count === 1 ? '' : 's'} on this order {gate.count === 1 ? 'is' : 'are'} still scaled off the plan
              </p>
              <p className="text-xs text-slate-600 mt-1">
                {gate.labels.slice(0, 5).join(', ')}{gate.labels.length > 5 && ` and ${gate.labels.length - 5} more`}
                {' '}— these dimensions came from a plan takeoff and haven&rsquo;t been check-measured on site.
                Curtains are cut to size and can&rsquo;t be returned.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <Link
                  to={`/measure-sheets/${id}/edit`}
                  className="text-xs font-medium text-amber-600 hover:underline"
                >
                  Open the measure sheet to confirm them
                </Link>
                <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gateOverride}
                    onChange={e => setGateOverride(e.target.checked)}
                    className="accent-red-500"
                  />
                  I&rsquo;ve confirmed these sizes another way — order anyway
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Motor side vs stack side — caught before the track gets made */}
      {motorClashes.length > 0 && (
        <div className="rounded-xl px-4 py-3 border bg-orange-50 border-orange-200">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="text-orange-500 mt-0.5 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-orange-800">
                {motorClashes.length} curtain{motorClashes.length === 1 ? ' has' : 's have'} the motor on the opposite side to the stack
              </p>
              <ul className="mt-1.5 space-y-0.5">
                {motorClashes.map(c => (
                  <li key={c.key} className="text-xs text-slate-600">
                    <span className="font-medium text-slate-700">{c.index + 1}. {c.label}</span>
                    {' — '}{SIDE_WORD[c.motor]} motor on a {SIDE_WORD[c.stack]}-stacking curtain
                    {c.control && <span className="text-slate-400"> (control {c.control})</span>}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-500 mt-2">
                The motor normally sits at the stacking end so it ends up behind the fabric. Change the motor side below,
                or the Control on the measure sheet — or leave it if that&rsquo;s genuinely how the track is being made.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <button type="button" onClick={openMotorSides} className="text-xs font-medium text-amber-600 hover:underline">
                  Review motor sides
                </button>
                <Link to={`/measure-sheets/${id}/edit`} className="text-xs font-medium text-amber-600 hover:underline">
                  Open the measure sheet
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Carry-over prompt: some curtains ordered, others still to place */}
      {orderedKeys.size > 0 && remaining.length > 0 && !nextDismissed && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-amber-800">
              {remaining.length} curtain{remaining.length !== 1 ? 's' : ''} not yet ordered
            </p>
            <p className="text-xs text-amber-700 mt-0.5">Start a fresh PO with just those — e.g. for a different supplier.</p>
          </div>
          <button onClick={startNextPO}
            className="flex-shrink-0 flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-white text-xs font-semibold rounded-lg px-3 py-2 transition-colors">
            <Plus size={13} /> Next PO
          </button>
          <button onClick={() => setNextDismissed(true)} className="flex-shrink-0 text-xs font-medium text-amber-600 hover:text-amber-800 px-1.5">
            Dismiss
          </button>
        </div>
      )}

      {allCurtains.length === 0 ? (
        <>
          <Card><p className="p-8 text-center text-sm text-slate-400">
            This measure sheet has no curtain items to order.
            <span className="block mt-1 text-xs text-slate-400">
              A line only reaches a curtain PO once its product says curtain, sheer or drape — set it below.
            </span>
          </p></Card>
          {/* The editor belongs here MORE than anywhere: a sheet with no
              curtain lines is usually a sheet whose products were never set,
              and this is the only way to fix that without leaving. */}
          <div className="mt-6">
          {/* ── The measure sheet, editable in place ──────────────────────────
                A wrong width is usually spotted here, with the PO in front of
                you. This is the same grid as the measure sheet itself and writes
                to the same record — so the correction lands on the sheet, not
                just on this order, and the preview above updates as you type. */}
            <Card>
              <button type="button" onClick={() => setSheetEditOpen(o => !o)} aria-expanded={sheetEditOpen}
                className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left">
                <div className="min-w-0">
                  <h2 className="font-semibold text-slate-800 text-sm">Measure sheet</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Fix a size or a spec here — it saves to the sheet itself, and the PO follows.
                  </p>
                </div>
                <ChevronDown size={16} className={`text-slate-400 flex-shrink-0 transition-transform ${sheetEditOpen ? 'rotate-180' : ''}`} />
              </button>
              {sheetEditOpen && (
                <div className="border-t border-slate-100 p-3">
                  {sheetConflict && (
                    <div className="flex items-start gap-2.5 bg-orange-50 border border-orange-300 rounded-lg px-3 py-2.5 mb-3">
                      <AlertTriangle size={15} className="text-orange-500 flex-shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-orange-900">The measure sheet changed somewhere else</p>
                        <p className="text-[11px] text-orange-800 mt-0.5">
                          Your last change here hasn&rsquo;t been saved — filing it would wipe theirs.
                          Load their version to carry on from it; the copy on screen stays in the sheet&rsquo;s history.
                        </p>
                        <button type="button" onClick={reloadSheet}
                          className="mt-2 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white">
                          Load their version
                        </button>
                      </div>
                    </div>
                  )}
                  <MeasureSheetTable
                    sheetId={sheet.id}
                    lineItems={sheet.lineItems || []}
                    setLineItem={setLineItem}
                    removeLineItem={removeLineItem}
                    productTypes={productTypes}
                  />
                  <p className="text-[11px] text-slate-400 mt-2 px-1">
                    Every line on the sheet is here, not only the curtains — it is the sheet.
                    Changes save on their own.
                  </p>
                </div>
              )}
            </Card>

          </div>
        </>
      ) : (
        <>
          {/* Line-item selection — collapsed by default (rarely changed) */}
          {allCurtains.length > 1 && (() => {
            const partial = curtains.length !== allCurtains.length;
            return (
              <Card>
                <button type="button" onClick={() => setCurtainsOpen(o => !o)} aria-expanded={curtainsOpen}
                  className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/60 transition-colors">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-slate-800 text-sm">Curtains on this order</h2>
                    <p className={`text-xs mt-0.5 ${partial ? 'text-amber-600 font-medium' : 'text-slate-400'}`}>
                      {partial
                        ? `${curtains.length} of ${allCurtains.length} selected — tap to change`
                        : `All ${allCurtains.length} curtains — tap to pick which go on this order`}
                    </p>
                  </div>
                  <ChevronDown size={16} className={`text-slate-400 flex-shrink-0 transition-transform ${curtainsOpen ? 'rotate-180' : ''}`} />
                </button>
                {curtainsOpen && (
                  <>
                    <div className="px-5 py-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-400 min-w-0">Untick anything going to a different supplier, or that the customer didn't proceed with.</p>
                      <div className="flex gap-2 flex-shrink-0">
                        <button onClick={() => setExcludedKeys(new Set())}
                          className="text-xs font-medium text-amber-600 hover:underline">All</button>
                        <span className="text-slate-300">·</span>
                        <button onClick={() => setExcludedKeys(new Set(allCurtains.map(c => c._key)))}
                          className="text-xs font-medium text-slate-500 hover:underline">None</button>
                      </div>
                    </div>
                    <div className="lusso-row-stack border-t lusso-row-line">
                      {allCurtains.map((c, i) => {
                        const included = !excludedKeys.has(c._key);
                        return (
                          <button key={c._key} type="button" aria-pressed={included} onClick={() => toggleCurtain(c._key)}
                            className={`lusso-row-hit w-full flex items-center gap-3 px-4 py-2.5 text-left ${included ? '' : 'opacity-50'}`}>
                            <span className={`w-4 h-4 rounded flex items-center justify-center flex-shrink-0 border ${included ? 'bg-amber-500 border-amber-500' : 'border-slate-300'}`}>
                              {included && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5L5 9L9.5 3.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                            </span>
                            <span className="text-xs text-slate-400 tabular-nums w-5 flex-shrink-0">{i + 1}</span>
                            <span className="flex-1 min-w-0">
                              <span className="lusso-row-primary text-sm">{c.location || 'Curtain'}</span>
                              <span className="text-xs text-slate-400 ml-2">
                                {[c.fabricColour, (c.widthMm || c.width) && `${c.widthMm || c.width}×${c.dropMm || c.drop || '?'}`, c.control].filter(Boolean).join(' · ')}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                {curtains.length === 0 && (
                  <p className="px-5 py-3 bg-amber-50 border-t border-amber-100 text-xs text-amber-700">Nothing selected — tap above and tick at least one curtain.</p>
                )}
              </Card>
            );
          })()}

        {/* ── The measure sheet, editable in place ──────────────────────────
              A wrong width is usually spotted here, with the PO in front of
              you. This is the same grid as the measure sheet itself and writes
              to the same record — so the correction lands on the sheet, not
              just on this order, and the preview above updates as you type. */}
          <Card>
            <button type="button" onClick={() => setSheetEditOpen(o => !o)} aria-expanded={sheetEditOpen}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left">
              <div className="min-w-0">
                <h2 className="font-semibold text-slate-800 text-sm">Measure sheet</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Fix a size or a spec here — it saves to the sheet itself, and the PO follows.
                </p>
              </div>
              <ChevronDown size={16} className={`text-slate-400 flex-shrink-0 transition-transform ${sheetEditOpen ? 'rotate-180' : ''}`} />
            </button>
            {sheetEditOpen && (
              <div className="border-t border-slate-100 p-3">
                {sheetConflict && (
                  <div className="flex items-start gap-2.5 bg-orange-50 border border-orange-300 rounded-lg px-3 py-2.5 mb-3">
                    <AlertTriangle size={15} className="text-orange-500 flex-shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-orange-900">The measure sheet changed somewhere else</p>
                      <p className="text-[11px] text-orange-800 mt-0.5">
                        Your last change here hasn&rsquo;t been saved — filing it would wipe theirs.
                        Load their version to carry on from it; the copy on screen stays in the sheet&rsquo;s history.
                      </p>
                      <button type="button" onClick={reloadSheet}
                        className="mt-2 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white">
                        Load their version
                      </button>
                    </div>
                  </div>
                )}
                <MeasureSheetTable
                  sheetId={sheet.id}
                  lineItems={sheet.lineItems || []}
                  setLineItem={setLineItem}
                  removeLineItem={removeLineItem}
                  productTypes={productTypes}
                />
                <p className="text-[11px] text-slate-400 mt-2 px-1">
                  Every line on the sheet is here, not only the curtains — it is the sheet.
                  Changes save on their own.
                </p>
              </div>
            )}
          </Card>

          {/* Motorised order — expandable; controls the Motor side column on the PO */}
          <Card id="po-motor-sides">
            <button type="button" onClick={() => setMotorOpen(o => !o)} aria-expanded={motorOpen}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-semibold text-slate-800 text-sm">Motorised order</h2>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${motorised ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{motorised ? 'On' : 'Off'}</span>
                {motorClashes.length > 0 && (
                  <span className="flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                    <AlertTriangle size={11} /> {motorClashes.length} to check
                  </span>
                )}
              </div>
              <ChevronDown size={16} className={`text-slate-400 flex-shrink-0 transition-transform ${motorOpen ? 'rotate-180' : ''}`} />
            </button>
            {motorOpen && (
              <div className="px-5 pb-5 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-xs text-slate-500 flex-1">Adds the Motor side (L/R) column to the PO plus the per-curtain inputs below. Leave off for non-motorised orders.</p>
                  <button type="button" onClick={toggleMotorised} role="switch" aria-checked={motorised}
                    className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${motorised ? 'bg-amber-500' : 'bg-slate-200'}`}>
                    <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${motorised ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                {motorised && (
                  <div className="mt-4">
                    <p className="text-xs font-medium text-slate-600 mb-2">Motor side (per curtain)</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {curtains.map((it, i) => {
                        // Stack side comes from the curtain's Control; a clash is a
                        // motor keyed to the opposite end (see motorClashes above).
                        const stack = sideCode(it.control);
                        const clash = clashKeys.has(it._key);
                        return (
                          <div key={it.id || i}
                            className={`border rounded-lg px-3 py-2 ${clash ? 'border-orange-300 bg-orange-50' : 'border-slate-200'}`}>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-sm text-slate-700 truncate">{i + 1}. {it.location || '—'}</span>
                              <div className="flex gap-1 flex-shrink-0">
                                {['L', 'R'].map(side => (
                                  <button key={side} onClick={() => setMotor(it, motorFor(it) === side ? '' : side)}
                                    className={`text-xs font-semibold w-8 py-1 rounded-md border transition-colors ${
                                      motorFor(it) === side
                                        ? (clash ? 'bg-orange-500 text-white border-orange-500' : 'bg-amber-500 text-white border-amber-500')
                                        : 'text-slate-500 border-slate-200 hover:border-slate-300'
                                    }`}>
                                    {side}
                                  </button>
                                ))}
                              </div>
                            </div>
                            {stack ? (
                              <p className={`text-[11px] mt-1 ${clash ? 'text-orange-700 font-medium' : 'text-slate-400'}`}>
                                Stacks {SIDE_WORD[stack]}{it.control ? ` (${it.control})` : ''}
                                {clash && ' — motor is on the other end'}
                              </p>
                            ) : (
                              <p className="text-[11px] mt-1 text-slate-400">
                                {it.control ? `${it.control} — stacks both ends` : 'No control set — stack side unknown'}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Accessories — repeatable wand & remote entries (hidden until added) */}
          <CollapsibleSection
          anchor="po-accessories"
          className=""
          bodyClass=""
          id="accessories" collapse={collapse} title="Accessories" hint="Add wands and remotes as needed — only added items appear on the PO."
        >
            {wandCalc.total > 0 ? (
              <div className="mx-5 mt-4 rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-amber-800">Suggested: {wandCalc.total} wand{wandCalc.total !== 1 ? 's' : ''}</p>
                  <p className="text-xs text-amber-700 mt-0.5">
                    {Object.entries(wandCalc.byCode).map(([code, d]) => `${d.count}× ${code} → ${d.wands}`).join('  ·  ')}
                    {wandCalc.unmatched > 0 && `  ·  ${wandCalc.unmatched} without a recognised control code`}
                  </p>
                </div>
                <button type="button" onClick={addSuggestedWands}
                  className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-white flex-shrink-0">
                  <Plus size={13} /> Add {wandCalc.total} wands
                </button>
              </div>
            ) : (
              <div className="mx-5 mt-4 rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="text-xs text-slate-500">
                  Auto wand count: set each curtain's <span className="font-medium text-slate-600">Control</span> to F/R, LHS, RHS, C/O or C/O F/R and Lusso will suggest the wand quantity here (F/R 2, LHS 1, RHS 1, C/O 2, C/O F/R 4).
                </p>
              </div>
            )}
            <div className="p-5 space-y-6">
              {[
                { label: 'Wands', addLabel: 'Add wands', items: wands, add: addWand, update: updateWand, remove: removeWand,
                  fields: [['qty', 'Quantity', 'number', 'e.g. 10'], ['colour', 'Colour', 'text', 'e.g. White'], ['length', 'Length (mm)', 'number', 'e.g. 1200']] },
                { label: 'Remotes', addLabel: 'Add remote', items: remotes, add: addRemote, update: updateRemote, remove: removeRemote,
                  fields: [['qty', 'Quantity', 'number', 'e.g. 2'], ['type', 'Type', 'text', 'e.g. 5-channel'], ['colour', 'Colour', 'text', 'e.g. White']] },
              ].map(group => (
                <div key={group.label}>
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <p className="text-sm font-medium text-slate-700">{group.label}</p>
                    <button type="button" onClick={group.add}
                      className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-amber-200 text-amber-600 hover:bg-amber-50">
                      <Plus size={13} /> {group.addLabel}
                    </button>
                  </div>
                  {group.items.length === 0 ? (
                    <p className="text-xs text-slate-400">No {group.label.toLowerCase()} added.</p>
                  ) : (
                    <div className="space-y-2">
                      {group.items.map(item => (
                        <div key={item.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 sm:items-end border border-slate-200 rounded-lg p-3">
                          {group.fields.map(([f, fLabel, fType, fPh]) => (
                            <label key={f} className="text-xs">
                              <span className="block text-slate-500 mb-1">{fLabel}</span>
                              <input type={fType} min={fType === 'number' ? '0' : undefined} className={inputCls}
                                value={item[f]} onChange={e => group.update(item.id, f, e.target.value)} placeholder={fPh} />
                            </label>
                          ))}
                          <button type="button" onClick={() => group.remove(item.id)} title="Remove"
                            className="h-[38px] flex items-center justify-center gap-1.5 px-3 rounded-lg border border-slate-200 text-slate-400 hover:text-red-500 hover:border-red-200">
                            <Trash2 size={14} /><span className="sm:hidden text-xs font-medium">Remove</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CollapsibleSection>

          {/* PO preview (printed/exported layout) */}
          <Card>
            <PoPreview snapshot={snapshot} id="po-print" highlightRows={clashRows} />
          </Card>

          {/* ── Order details + send — at the bottom, after reviewing the PO ── */}
          <div ref={reviewRef} className="scroll-mt-4" tabIndex={-1}>
          <Card>
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="font-semibold text-slate-800 text-sm">Order details &amp; send</h2>
            </div>
            <div className="p-5 space-y-4">
              {/* Date required + date ordered */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="text-sm">
                  <span className="block text-xs text-slate-500 mb-1">Date required</span>
                  {dateRequired === 'ASAP' ? (
                    <div className={`${inputCls} flex items-center justify-between`}>
                      <span className="font-medium text-slate-800">ASAP</span>
                      <button type="button" onClick={() => setDateRequired('')}
                        className="text-xs text-amber-600 hover:underline">Pick a date</button>
                    </div>
                  ) : (
                    <input type="date" className={inputCls} value={dateRequired}
                      onChange={e => setDateRequired(e.target.value)} />
                  )}
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    <button type="button" onClick={() => setDateRequired(format(addDays(new Date(), 21), 'yyyy-MM-dd'))}
                      className="text-xs font-medium px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">3 weeks</button>
                    <button type="button" onClick={() => setDateRequired(format(addDays(new Date(), 28), 'yyyy-MM-dd'))}
                      className="text-xs font-medium px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">4 weeks</button>
                    <button type="button" onClick={() => setDateRequired('ASAP')}
                      className="text-xs font-medium px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">ASAP</button>
                  </div>
                </div>
                <label className="text-sm">
                  <span className="block text-xs text-slate-500 mb-1">Date ordered</span>
                  <input className={inputCls} value={dateOrdered} disabled />
                </label>
              </div>

              {/* Extra notes */}
              <label className="text-sm block">
                <span className="block text-xs text-slate-500 mb-1">Extra notes</span>
                <textarea rows={2} className={inputCls} value={extraNotes} onChange={e => setExtraNotes(e.target.value)} placeholder="Anything the supplier should know…" />
              </label>

              {/* Send section */}
              <div className="border-t border-slate-100 pt-4 space-y-4">
                {/* Recipient */}
                <div>
                  <label className="text-xs font-medium text-slate-500 mb-1 block">Supplier email</label>
                  <input
                    type="email"
                    list="po-preset-emails"
                    value={recipient}
                    onChange={e => applyRecipient(e.target.value)}
                    placeholder="supplier@email.com"
                    className="border border-slate-200 rounded-lg px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <datalist id="po-preset-emails">
                    {presets.map(p => <option key={p.id} value={p.email} />)}
                  </datalist>
                </div>

                {/* Saved presets — dropdown */}
                {presets.length > 0 && (
                  <div>
                    <label className="text-xs font-medium text-slate-500 mb-1 block">Use a saved supplier message</label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <select
                          value={activePreset?.id || ''}
                          onChange={e => { const p = presets.find(x => x.id === e.target.value); if (p) applyRecipient(p.email); }}
                          className="appearance-none w-full border border-slate-200 rounded-lg pl-3 pr-8 py-2 text-sm bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
                        >
                          <option value="">Choose a preset…</option>
                          {presets.map(p => <option key={p.id} value={p.id}>{p.email}</option>)}
                        </select>
                        <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      </div>
                      {activePreset && (
                        <button onClick={() => handleDeletePreset(activePreset)} title="Delete this preset"
                          className="flex-shrink-0 text-slate-400 hover:text-red-500 p-2 border border-slate-200 rounded-lg hover:bg-slate-50">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Message */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-xs text-slate-500">
                      Message sent with the PO{recipient ? ` to ${recipient}` : ''}
                      {activePreset && <span className="ml-1 text-amber-600">· from saved preset</span>}
                    </p>
                    <button onClick={handleSavePreset}
                      className="text-xs font-medium text-amber-600 hover:underline flex items-center gap-1 flex-shrink-0">
                      <Save size={12} /> {activePreset ? 'Update preset' : 'Save as preset'}
                    </button>
                  </div>
                  <textarea rows={4} value={message} onChange={e => setMessage(e.target.value)}
                    className={inputCls} placeholder="Message to the supplier…" />
                </div>

              {/* Actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={withAccessoryCheck('Send', handleSend)} disabled={sending || !curtains.length || blocked}
                  title={blocked ? 'Check-measure the plan-estimate lines first' : undefined}
                  className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-white">
                  {sending ? <Loader size={14} className="animate-spin" /> : <Send size={14} />} Send PO
                </button>
                <button onClick={withAccessoryCheck('Print', handlePrint)} disabled={blocked}
                  title={blocked ? 'Check-measure the plan-estimate lines first' : undefined}
                  className="flex items-center gap-1.5 text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
                  <Printer size={14} /> Print
                </button>
                <button onClick={withAccessoryCheck('Download', handleDownloadPdf)} disabled={!curtains.length || blocked}
                  title={blocked ? 'Check-measure the plan-estimate lines first' : undefined}
                  className="flex items-center gap-1.5 text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
                  <FileText size={14} /> Download PDF
                </button>
                <button onClick={withAccessoryCheck('Export', handleExport)} disabled={blocked}
                  title={blocked ? 'Check-measure the plan-estimate lines first' : undefined}
                  className="flex items-center gap-1.5 text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
                  <Download size={14} /> Export XLSX
                </button>
              </div>
              </div>{/* end send section */}
            </div>
          </Card>
          </div>
        </>
      )}

      {/* Accessory reminder — last check before the PO leaves */}
      {accessoryPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setAccessoryPrompt(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="p-5">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-500" />
                {accessoryPrompt.kind === 'remotes' ? 'No remotes on this order' : 'No wands on this order'}
              </h3>
              {accessoryPrompt.kind === 'remotes' ? (
                <p className="text-sm text-slate-600 mt-2">
                  {motorLineCount} curtain{motorLineCount === 1 ? ' has' : 's have'} a motor side set, but no remotes have
                  been added. Motorised curtains need something to drive them — did you forget the remotes?
                </p>
              ) : (
                <p className="text-sm text-slate-600 mt-2">
                  Nothing on this order is motorised and no wands have been added. Hand-drawn curtains are operated by a
                  wand — did you forget them?
                  {wandCalc.total > 0 && ` Lusso suggests ${wandCalc.total} from the control codes.`}
                </p>
              )}
            </div>
            <div className="flex gap-2 px-5 pb-5">
              <button onClick={goToAccessories}
                className="flex-1 text-sm font-semibold px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-white">
                Add {accessoryPrompt.kind}
              </button>
              <button onClick={confirmAccessoryPrompt}
                className="flex-1 text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600">
                {accessoryPrompt.verb} anyway
              </button>
            </div>
          </div>
        </div>
      )}
      <StickyActionBar><div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs text-slate-500" role="status">{savedSignature===JSON.stringify(snapshot)?`Saved${savedAt?' · '+new Date(savedAt).toLocaleTimeString():''}`:'Unsaved order changes'}<p className="text-[10px] mt-1">Ctrl/Cmd+S · saving does not send the order</p></div><div className="flex gap-2"><button onClick={()=>{reviewRef.current?.scrollIntoView({behavior:'smooth',block:'start'});reviewRef.current?.focus({preventScroll:true});}} className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-600">Review &amp; send</button><button ref={saveButtonRef} onClick={handleSaveDraft} disabled={!curtains.length || sending} className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>Save now</button></div></div></StickyActionBar>
    </div>
  );
}
