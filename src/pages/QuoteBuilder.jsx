import QuoteSendDialog from '../components/QuoteSendDialog';
import { quoteDeliveryNotice } from '../lib/quoteSms';
import {quoteEditSnapshot,quoteConflictLabel,quoteConflictValue} from '../lib/quoteEditMerge';
import {quoteReference,quoteVersion} from '../lib/quoteVersions';
import {AnimatePresence,motion,useReducedMotion} from 'motion/react';
import {Reorder} from 'motion/react';
import QuoteContentDragItem from '../components/QuoteContentDragItem';
import {uploadQuoteDoc,ACCEPT_ATTR} from '../lib/quoteDocs';
import {quoteContentRows,moveQuoteContent,reorderQuoteContent,addQuoteAttachments} from '../lib/quoteContent';
import StickyQuoteRoomHeading from '../components/StickyQuoteRoomHeading';
import {quoteLineFieldChange,hasQuoteLineCosts} from '../lib/quoteBuilderItems';
import {retainQuotePlanLinks} from '../lib/quotePlanLinks';
import {changeQuoteOption,quoteOptionValue,updateAlternativeField,removeQuoteAlternative} from '../lib/quoteAlternatives';
import QuoteSupplementEditor from '../components/QuoteSupplementEditor';
import {useAuth} from '../contexts/AuthContext';
import CustomerEmailsEditor from '../components/CustomerEmailsEditor';
import {customerEmailFields} from '../lib/customerEmails';
import {syncNow} from '../store/db';
import { useQuoteSaveShortcut } from '../hooks/useQuoteSaveShortcut';
import { createPortal } from 'react-dom';
import QuoteLibraryDialog from '../components/QuoteLibraryDialog';
import {scrollToEditorItem} from '../lib/editorNavigation';
import {EditorActionMenu,EditorDrawer,EditorItemJump} from '../components/EditorTools';
import '../styles/quote-builder.css';
import '../styles/quote-actions.css';
import '../styles/workspace-mail.css';
import useWorkspaceQuoteForm from '../hooks/useWorkspaceQuoteForm';
import {isTestQuote,quoteRevisionOverrides} from '../lib/projectWorkspace';
import {useProjectSearchParams} from '../contexts/ProjectWorkspaceContext';
import {useProjectNavigate} from '../contexts/ProjectWorkspaceContext';
import {useProjectParams} from '../contexts/ProjectWorkspaceContext';
import { expandOperationAlternatives, openingQuoteSnapshot } from '../lib/openingWorkflow';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useState, useEffect, useId, useRef } from 'react';
import { useActiveSalespeople } from '../hooks/useActiveSalespeople';

import { v4 as uuidv4 } from 'uuid';
import {
  Plus, Trash2, ChevronDown, ChevronUp, Eye, Send, Save,
  FileText, DollarSign, Paperclip,
  Package, ClipboardList, Sparkles, Check, Copy,
  AlertCircle, CheckCircle2, X, Loader2, Map, RefreshCw, Ruler,
} from 'lucide-react';
import { optionDiff, benefitFor, descriptionTail } from '../lib/optionCompare';
import AddressAutocomplete from '../components/AddressAutocomplete';
import { getQuote, getCustomers, getCustomer, saveCustomer, getMeasureSheet, getMeasureSheets, getJob, getActiveProductTypes, getSavedItems, getPricedItems, getQuoteTemplates, getQuoteSettings, getQuoteWording, DEFAULT_MARGIN_PERCENT, CONTROL_OPTIONS, RETURN_OPTIONS, MOTOR_SIDE_OPTIONS, FIXING_OPTIONS, HEADING_OPTIONS, HEM_OPTIONS, TRACK_COLOUR_OPTIONS, BASE_BAR_COLOUR_OPTIONS, BASE_BAR_TYPE_OPTIONS, CHAIN_COLOUR_OPTIONS, computeQuoteTotals, linePricing, DEPOSIT_TYPES, advanceJobStatus, createQuote, prepareQuoteRevision, saveQuote, addQuoteActivity, getMeasureSheetByJob, getMessagePresets, getTakeoffByJob, getCurtainRates, searchMatchAnywhere } from '../store/data';
import Card from '../components/Card';
import CollapsibleSection from '../components/CollapsibleSection';
import CurtainCostPanel from '../components/CurtainCostPanel';
import { isCurtainProduct, autoCostCurtainLine } from '../lib/curtainCalc';
import { roomDecisionStatus} from '../lib/quoteSections';
import { nextRoomLabel, splitRoomLabel, capitaliseRoom } from '../lib/roomNaming';
import { describeLine } from '../lib/describeLine';
import { curtainBlockers } from '../lib/curtainBlockers';

import {
  resolveAccessoryPresets, maxMotorisationAccessories, suggestMotorisationAccessories,
  BLINDS_PER_CHARGER, existingAccessories, isMotorisedCovering,
  materialiseMotorisationAccessories, withoutMaterialisedAccessories,
  isMaterialisedAccessory,
  MOTORISATION_PENDING, MOTORISATION_ADDED, MOTORISATION_DECLINED,
  autoAccessoriesLive,
} from '../lib/motorisationAccessories';

import CustomerQuotePage from './CustomerQuotePage';
import { deliverQuote } from '../lib/quoteDelivery';
import { captureQuotePlan, snapshotIsStale } from '../lib/quotePlanSnapshot';
import PricedItemPicker from '../components/PricedItemPicker';
import { quoteSelectedIds } from '../lib/quoteSelection';

// ─── Helpers ─────────────────────────────────────────────────────────────────

// The quote saved but the email didn't go. Distinct from a save failure so
// doSave's catch-all can let it past and the user gets the real reason rather
// than "could not save".
class SendFailed extends Error {
  constructor(message, quote) {
    super(message);
    this.name = 'SendFailed';
    this.quote = quote;
  }
}

const fmt = (n) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(Number(n) || 0);

/**
 * Does an item match what was typed, across the fields worth searching?
 *
 * The item library searched saved items by name alone and priced items by name
 * and code, so the same query found different things in the two sections of
 * one dropdown. `itemCode` is the SKU — the column is item_code, and 339 of
 * the 779 priced items carry one.
 */
const matchesItemSearch = (item, query, fields) =>
  searchMatchAnywhere(fields.map(f => item?.[f]), query);

// ─── Parts & Accessories quick-add ───────────────────────────────────────────
// Priced out of the item library, same as the accessories the quote derives
// for itself, so a remote added by hand here and one added by the rule can
// never carry different prices. Re-read per render rather than hoisted to a
// module constant: a price edited in Settings has to show up here without a
// reload.
const presetParts = (pricedItems) => {
  const p = resolveAccessoryPresets(pricedItems);
  return [p.wifiHub, p.charger, p.remote1, p.remote5, p.remote15];
};

const EMPTY_PART_ITEM = (preset = {}) => ({
  id: uuidv4(),
  type: 'Part',
  choiceGroupId: null,
  choiceRequired: false,
  location: '',
  productTypeId: '',
  productNameSnapshot: preset.name || '',
  description: preset.description || '',
  quantity: 1,
  widthMm: '', dropMm: '', fabricColour: '',
  control: '', returnSide: '', motorSide: '', fixing: '',
  heading: '', hem: '', trackColour: '', baseBarColour: '', trackBaseBarColour: '',
  baseBarType: '', chainColour: '', trackType: '',
  attachedLining: false,
  unitCostPrice: '', labourCost: '', marginPercent: DEFAULT_MARGIN_PERCENT,
  manualSellPrice: preset.price || '',
  discountPercent: '', discountAmount: '',
  supplier: 'Acmeda',
  taxable: true,
  customerNotes: '', internalNotes: '',
  sortOrder: 0,
  measureSheetLineItemId: null,
});

const EMPTY_LINE_ITEM = () => ({
  id: uuidv4(),
  type: 'Required',
  choiceGroupId: null,
  choiceRequired: false,
  location: '',
  productTypeId: '',
  productNameSnapshot: '',
  pricedItemId: null,
  description: '',
  quantity: 1,
  widthMm: '',
  dropMm: '',
  fabricColour: '',
  control: '',
  returnSide: '',
  motorSide: '',
  fixing: '',
  heading: '',
  hem: '',
  trackColour: '',
  baseBarColour: '',
  trackBaseBarColour: '',
  baseBarType: '',
  chainColour: '',
  trackType: '',
  attachedLining: false,
  // Curtain calculator inputs (see components/CurtainCostPanel)
  curtainFabricPricePerM: '',
  curtainFabricWidthMm: '',
  curtainLiningPricePerM: '',
  curtainExtraCost: '',
  curtainFittingEnabled: true,
  unitCostPrice: '',
  labourCost: '',
  marginPercent: DEFAULT_MARGIN_PERCENT,
  manualSellPrice: '',
  discountPercent: '',
  discountAmount: '',
  pricePerSqm: null,
  supplier: '',
  taxable: true,
  customerNotes: '',
  internalNotes: '',
  sortOrder: 0,
  measureSheetLineItemId: null,
});

/**
 * buildSalesDescription — generates a concise, client-facing product description.
 * Shows fabric + product name only. All other specs (fixing, control, heading etc.)
 * are displayed separately in the specs section — no duplication.
 */
function buildSalesDescription(item) {
  const product = (item.productNameSnapshot || item.productType || '').trim();
  const fabric  = (item.fabricColour || '').trim();

  if (!product && !fabric) return '';

  // Combine fabric colour + product name naturally
  const desc = fabric && product ? `${fabric} ${product}` : product || fabric;

  // Capitalise first letter
  return desc.charAt(0).toUpperCase() + desc.slice(1) + '.';
}

// Backwards-compat wrapper used when importing from measure sheets
function genClientDesc(msLi) {
  return buildSalesDescription(msLi);
}

// msItemToQuoteLine: converts a measure sheet line item to a quote line item
//
// Curtains arrive pre-costed by the calculator (src/lib/curtainCalc.js). This
// path and QuoteFromJob's share autoCostCurtainLine so the two can't drift.
function msItemToQuoteLine(msLi, sortOrder, rates, pricedItems) {
  const costed = autoCostCurtainLine(
    { ...msLi, productNameSnapshot: msLi.productNameSnapshot || msLi.productType },
    rates || getCurtainRates(),
    pricedItems || getPricedItems(),
  );
  const curtainCost = costed && !costed.blocked
    ? {
        unitCostPrice:          costed.unitCostPrice,
        labourCost:             costed.labourCost,
        curtainFabricPricePerM: costed.curtainFabricPricePerM,
        // Where that $/m came from, written down with it. Without this the
        // calculator can only see "a price is on the line" and reports it as
        // hand-typed — crediting the user with a number the app chose.
        curtainFabricPriceSource: costed.fabricPriceSource,
      }
    // Materials couldn't be priced, but the making and fitting don't depend on
    // the fabric's price — so they come across and only the material cost is
    // left to type.
    : costed?.labourPriced
      ? { labourCost: costed.labourCost }
      : {};

  return {
    ...EMPTY_LINE_ITEM(),
    openingId:msLi.id,
    ...openingQuoteSnapshot(msLi),
    measureSheetLineItemId: msLi.id,
    // What the line is on the quote, decided in the room rather than
    // reconstructed from memory later. A line with alternatives is a "choose
    // one" block; an extra they asked about is an optional; everything else is
    // part of the job.
    type: msLi.choiceGroupId ? 'Multiple Choice'
        : msLi.isOptional    ? 'Optional'
        :                      'Required',
    choiceGroupId: msLi.choiceGroupId || null,
    pricedItemId: msLi.pricedItemId || null,
    location: msLi.location || '',
    productTypeId: msLi.productTypeId || '',
    productNameSnapshot: msLi.productNameSnapshot || msLi.productType || '',
    description: `${msLi.operationAlternative?msLi.operationAlternative+' — ':''}${genClientDesc(msLi)}`,
    quantity: msLi.quantity || 1,
    widthMm: msLi.widthMm || msLi.width || '',
    dropMm: msLi.dropMm || msLi.drop || '',
    fabricColour: msLi.fabricColour || '',
    control: msLi.control || '',
    returnSide: msLi.returnSide || msLi.controlSide || '',
    motorSide: msLi.motorSide || '',
    fixing: msLi.fixing || msLi.mountType || '',
    heading: msLi.heading || '',
    hem: msLi.hem || '',
    trackColour:       msLi.trackColour || '',
    baseBarColour:     msLi.baseBarColour || '',
    trackBaseBarColour: msLi.trackBaseBarColour || '',
    baseBarType:       msLi.baseBarType || '',
    chainColour: msLi.chainColour || '',
    // The calculator needs the track and lining, which this converter used to
    // drop — without them the panel opened with no track and couldn't price it.
    trackType:          msLi.trackType || '',
    attachedLining:     !!msLi.attachedLining,
    liningFabricColour: msLi.liningFabricColour || '',
    ...curtainCost,
    internalNotes: msLi.notes || '',
    sortOrder,
  };
}

function SpecSelect({ label, value, onChange, options }) {
  const id=useId();
  const hasOther = options.includes('Other');
  const nonOther = options.filter(o => o !== 'Other');
  // Show the text input when "Other" is the sentinel OR when the value isn't in the preset list
  const showInput = hasOther && Boolean(value) && (value === 'Other' || !nonOther.includes(value));
  const selectVal  = showInput ? 'Other' : (value || '');
  // The text box shows empty when sentinel is set, otherwise shows the typed value
  const inputVal   = value === 'Other' ? '' : (showInput ? value : '');

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
      <select
        id={id}
        value={selectVal}
        onChange={e => onChange(e.target.value === 'Other' ? 'Other' : e.target.value)}
        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"
      >
        <option value="">—</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
      {showInput && (
        <input
          autoFocus
          aria-label={`Custom ${label}`}
          value={inputVal}
          onChange={e => onChange(e.target.value)}
          placeholder="Type custom value…"
          className="mt-1.5 w-full px-2.5 py-1.5 rounded-lg border border-amber-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
      )}
    </div>
  );
}

/**
 * A text field that commits when you leave it, not on every keystroke.
 *
 * Location and choice-group decide which room section and which "choose one"
 * block a line belongs to. Regrouping per keystroke would tear the card out of
 * the DOM mid-word and take the caret with it, so those two fields hold their
 * own value while focused and hand it over on blur or Enter.
 */
function DeferredInput({ label, value, onCommit, placeholder, className }) {
  const id=useId();
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (value || '');
  const commit = () => { if (draft !== null) { onCommit(draft); setDraft(null); } };
  return (
    <div>
      {label && <label htmlFor={id} className="block text-xs font-medium text-slate-500 mb-1">{label}</label>}
      <input
        id={id}
        value={shown}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); e.currentTarget.blur(); } }}
        placeholder={placeholder}
        className={className || 'w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400'}
      />
    </div>
  );
}

function FieldInput({ label, value, onChange, placeholder, type = 'text', prefix }) {
  const id=useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
      <div className="relative">
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">{prefix}</span>}
        <input
          id={id}
          type={type}
          value={value ?? ''}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full ${prefix ? 'pl-7' : 'px-3'} pr-3 py-1.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400`}
        />
      </div>
    </div>
  );
}

// ─── Section wrapper ─────────────────────────────────────────────────────────

/**
 * Attach the job's plan takeoff so the customer can see WHERE each product
 * goes, not just a list of rooms and prices.
 *
 * The wording leans on "snapshot" throughout because that's the behaviour that
 * will surprise someone otherwise: change the takeoff later and this quote
 * keeps showing what was priced, until it's refreshed on purpose.
 */
const bulkPriceFields = {
  unitCostPrice: 'Material cost',
  labourCost: 'Labour cost',
  marginPercent: 'Margin',
  manualSellPrice: 'Fixed sell price',
};

function BulkPricing({ items, labelFor, onApply }) {
  const [search, setSearch] = useState('');
  const [field, setField] = useState('labourCost');
  const [value, setValue] = useState('');
  const [selected, setSelected] = useState(new Set());
  const valid = value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 &&
    (field !== 'marginPercent' || Number(value) < 100);
  const rows = items.map(item => ({
    item,
    label: [item.location, labelFor(item)].filter(Boolean).join(' · '),
    after: valid && selected.has(item.id) ? quoteLineFieldChange(item, field, value) : null,
  }));
  const matches = rows.filter(row => row.label.toLowerCase().includes(search.trim().toLowerCase()));
  const count = rows.filter(row => selected.has(row.item.id)).length;
  const selectItems = (items, checked) => setSelected(previous => {
    const next = new Set(previous);
    for (const {item} of items) {
      if (checked) next.add(item.id);
      else next.delete(item.id);
    }
    return next;
  });

  return <div className="space-y-4 text-sm">
    <div className="grid grid-cols-2 gap-3">
      <label className="space-y-1"><span>Change</span>
        <select className="quote-field" value={field} onChange={event => { setField(event.target.value); setValue(''); }}>
          {Object.entries(bulkPriceFields).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="space-y-1"><span>{field === 'marginPercent' ? 'New margin (%)' : 'New amount per item ($)'}</span>
        <input className="quote-field" type="number" min="0" max={field === 'marginPercent' ? 99.99 : undefined}
          step="0.01" value={value} onChange={event => setValue(event.target.value)} />
      </label>
    </div>
    <label className="block space-y-1"><span>Find items by location or product</span>
      <input className="quote-field" type="search" value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="editor-tool-button" disabled={!matches.length}
        onClick={() => selectItems(matches, true)}>Select shown ({matches.length})</button>
      <button type="button" className="editor-tool-button" disabled={!count}
        onClick={() => setSelected(new Set())}>Clear selection</button>
      <span role="status">{count} selected</span>
    </div>
    <ul className="divide-y divide-slate-100">
      {rows.filter(row => row.label.toLowerCase().includes(search.trim().toLowerCase()) || selected.has(row.item.id)).map(row => (
        <li key={row.item.id}><label className="flex items-center justify-between gap-2 py-2">
          <span className="flex items-center gap-2">
            <input type="checkbox" checked={selected.has(row.item.id)}
              onChange={event => selectItems([row], event.target.checked)} />
            {row.label || 'Priced item'}
          </span>
          <span className="shrink-0 tabular-nums">{fmt(linePricing(row.item).finalSell)}
            {row.after && <> → {fmt(linePricing(row.after).finalSell)}</>}
          </span>
        </label></li>
      ))}
    </ul>
    <p className="text-xs text-slate-500">Prices shown per item excl. GST. Apply adds the changes to the draft for review.</p>
    <button type="button" className="editor-tool-button editor-tool-primary" disabled={!valid || !count}
      onClick={() => onApply(selected, field, value)}>Apply to {count} {count === 1 ? 'item' : 'items'}</button>
  </div>;
}

function PlanAttachment({ takeoff, snapshot, busy, onAttach, onDetach, onToggleSizes, onRenamePage, onEditMark }) {
  const stale = snapshotIsStale(snapshot, takeoff);

  if (!takeoff?.filePath && !snapshot) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-4 py-3 flex items-start gap-2.5">
        <Map size={15} className="text-slate-300 mt-0.5 flex-shrink-0" />
        <p className="text-xs text-slate-400">
          No plan takeoff on this job yet. Mark one up on the job&rsquo;s plan and you can attach it here, so the
          customer sees which window is getting what alongside the price.
        </p>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="rounded-xl border border-slate-200 px-4 py-3">
        <div className="flex items-start gap-2.5">
          <Map size={15} className="text-amber-500 mt-0.5 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-800">Attach the plan takeoff</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Adds the marked-up plan and window schedule to the customer&rsquo;s quote page — each covering drawn
              where it goes, colour-coded by product.
            </p>
          </div>
          <button
            type="button" onClick={onAttach} disabled={busy}
            className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Map size={13} />} Attach
          </button>
        </div>
      </div>
    );
  }

  const measured = snapshot.schedule.filter(e => e.measured).length;
  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 flex items-start gap-2.5 bg-slate-50/70">
        <Map size={15} className="text-amber-500 mt-0.5 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-800">
            Plan attached · {snapshot.schedule.length} opening{snapshot.schedule.length === 1 ? '' : 's'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {snapshot.pages.length} page{snapshot.pages.length === 1 ? '' : 's'} ·
            {' '}captured {new Date(snapshot.capturedAt).toLocaleDateString('en-AU')}
            {snapshot.fileName ? ` from ${snapshot.fileName}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button" onClick={onAttach} disabled={busy}
            title="Re-capture from the current takeoff"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-white disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
          <button
            type="button" onClick={onDetach} disabled={busy}
            title="Remove the plan from this quote"
            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-white disabled:opacity-50"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* The takeoff has moved on since this was captured. Saying so is the
          whole reason the snapshot carries a revision. */}
      {stale && (
        <div className="px-4 py-2 bg-amber-50 border-t border-amber-100 text-xs text-amber-800 flex items-center gap-1.5">
          <AlertCircle size={13} className="flex-shrink-0" />
          The takeoff has changed since this was captured — refresh to show the customer the latest.
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-xs text-slate-500 flex items-center gap-1.5">
          <Ruler size={12} className={measured === snapshot.schedule.length ? 'text-green-600' : 'text-amber-500'} />
          {measured} of {snapshot.schedule.length} measured on site
        </span>
        <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer ml-auto">
          <input
            type="checkbox" checked={snapshot.showSizes !== false}
            onChange={e => onToggleSizes(e.target.checked)}
            className="accent-amber-500"
          />
          Show sizes to the customer
        </label>
      </div>

      {takeoff?.id === snapshot.takeoffId && onEditMark && <label className="block border-t border-slate-100 px-4 py-3">
        <span className="mb-1 block text-xs font-medium text-slate-600">Edit a mark in takeoff</span>
        <select className="quote-field" value="" onChange={event => {
          const entry = snapshot.schedule[Number(event.target.value)];
          if (event.target.value && entry) onEditMark(entry);
        }}>
          <option value="">Choose a marked opening…</option>
          {snapshot.schedule.map((entry,index) => entry.geometry && <option key={index} value={index}>{entry.label}</option>)}
        </select>
      </label>}
      <div className="grid gap-3 border-t border-slate-100 px-4 py-3">
        {snapshot.pages.map(page => (
          <label key={page.path} className="flex items-center gap-3">
            {page.url && <img src={page.url} alt="" className="h-14 w-20 shrink-0 rounded border border-slate-200 object-contain" />}
            <span className="min-w-0 flex-1">
              <span className="mb-1 block text-xs font-medium text-slate-600">Page {page.pageNumber} name</span>
              <input type="text" value={page.label || ''} placeholder={`Page ${page.pageNumber}`}
                maxLength={80} onChange={event => onRenamePage(page.pageNumber, event.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

// Local state, not remembered: a quote is built top to bottom in one sitting,
// and a section you folded away last time is one you would have to go looking
// for on the next quote.
function Section({ title, icon: Icon, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <CollapsibleSection
      icon={Icon}
      title={title}
      open={open}
      onToggle={() => setOpen(o => !o)}
      bodyClass="px-5 pb-5 pt-4"
    >
      {children}
    </CollapsibleSection>
  );
}

/**
 * Cost, margin and the numbers that fall out of them.
 *
 * Shared by ordinary lines and parts. A part is bought and resold exactly like
 * a blind is, so quoting it at a flat sell price left it out of every margin
 * figure the business actually runs on.
 */
function ItemCostInput({ item, set, field, label, unit, placeholder }) {
  const needsCost=field==='marginPercent'&&!hasQuoteLineCosts(item);
  return <label>
    <span className="quote-item-label">{label}{unit === '%' ? ' %' : ' / each'}</span>
    <span className="quote-cost-input">
      {unit === '$' && <span aria-hidden="true">$</span>}
      <input aria-label={unit === '%' ? 'Margin %' : label} type="number" step="0.01" placeholder={placeholder} disabled={needsCost} title={needsCost?'Enter a material or labour cost first.':undefined}
        value={item[field] ?? ''} onChange={e => set(field, e.target.value)} />
      {unit === '%' && <span aria-hidden="true">%</span>}
    </span>
    {needsCost&&<span className="text-[10px] text-slate-500">Add a cost first</span>}
  </label>;
}

function ItemDiscount({ item, set }) {
  const [unit,setUnit]=useState(item.discountAmount ? '$' : '%');
  const field=unit==='%'?'discountPercent':'discountAmount';
  const other=unit==='%'?'discountAmount':'discountPercent';
  return <label className="block max-w-xs"><span className="quote-item-label">Discount / each</span><span className="flex gap-2">
    <input aria-label="Item discount" className="quote-field" type="number" step="0.01" placeholder="0" value={item[field] ?? ''} onChange={e=>{set(field,e.target.value);set(other,'');}}/>
    <select aria-label="Discount unit" className="quote-field" style={{width:72}} value={unit} onChange={e=>{const next=e.target.value;setUnit(next);set(next==='%'?'discountPercent':'discountAmount',item[field] ?? '');set(next==='%'?'discountAmount':'discountPercent','');}}><option value="%">%</option><option value="$">$</option></select>
  </span></label>;
}

function SupplierCostFields({ item, set }) {
  const [list,setList]=useState(String(item.supplierMaterialCost?.list ?? ''));
  const [discount,setDiscount]=useState(String(item.supplierMaterialCost?.discount ?? ''));
  const valid=list.trim()!=='' && Number.isFinite(Number(list)) && Number(list)>=0 &&
    discount.trim()!=='' && Number.isFinite(Number(discount)) && Number(discount)>=0 && Number(discount)<=100;
  return <fieldset className="mt-4 space-y-3 rounded-lg border border-slate-200 p-3">
    <legend className="px-1 text-sm font-medium">Supplier material cost</legend>
    <div className="grid grid-cols-2 gap-3">
      <FieldInput label="Supplier list cost / each" type="number" value={list} onChange={setList}/>
      <FieldInput label="Supplier discount %" type="number" value={discount} onChange={setDiscount}/>
    </div>
    {valid && <p className="text-xs">Net material cost {fmt(Math.round(Number(list)*(100-Number(discount)))/100)} per item</p>}
    <button type="button" className="editor-tool-button" disabled={!valid}
      onClick={()=>set('supplierMaterialCost',{list,discount})}>Use net material cost</button>
  </fieldset>;
}

function ItemCostBreakdown({ item, pricing }) {
  const quantity=Number(item.quantity)||1;
  const material=Number(item.unitCostPrice)||0, labour=Number(item.labourCost)||0;
  const labourContribution=pricing.totalCost>0?pricing.calcSell*labour/pricing.totalCost:0;
  const calculatedMode=(item.manualSellPrice==='' || item.manualSellPrice==null) && !Number(item.pricePerSqm);
  return <div className="grid grid-cols-2 gap-3 text-sm" aria-label="Cost breakdown">
    <div>Net material cost / each<strong className="block">{fmt(material)}</strong>
      {item.supplierMaterialCost && <span className="text-xs text-slate-500">{fmt(item.supplierMaterialCost.list)} less {item.supplierMaterialCost.discount}% supplier discount</span>}</div>
    <div>Labour cost / each<strong className="block">{fmt(labour)}</strong>
      {calculatedMode && labour>0 && <span className="text-xs text-slate-500">{fmt(labourContribution)} of the calculated unit price before customer discounts</span>}</div>
    <div>Total cost<strong className="block">{fmt(pricing.totalCost*quantity)}</strong></div>
    <div>Gross profit<strong className="block">{fmt(pricing.grossProfit*quantity)} · {pricing.gpPercent.toFixed(1)}%</strong></div>
    <div>Calculated price / each<strong className="block">{fmt(pricing.calcSell)}</strong></div>
    <div>Final price / each<strong className="block">{fmt(pricing.finalSell)}</strong></div>
  </div>;
}

// ─── RecipientsField ──────────────────────────────────────────────────────────

/**
 * Who this quote will be emailed to, and the one place to add a second person.
 *
 * The second contact is stored on the CUSTOMER, not the quote — a partner or
 * an office manager is a fact about the customer, and storing it per quote
 * would mean re-typing them on the next one and leaving follow-ups going to
 * one of the two. But the customer record is not where anyone is standing
 * when they remember, so the control lives here and writes through.
 *
 * Saving is immediate and separate from the quote's own save, for the same
 * reason: it is a change to the customer, and leaving it to ride along with
 * the quote would mean a cancelled quote edit silently discarded it. The toast
 * says which record was touched so that is never a surprise.
 */
function RecipientsField({ customer, onSaved, onError }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const startEdit = () => { setDraft({email:customer.email || '',secondaryEmail:customer.secondaryEmail || '',secondaryName:customer.secondaryName || '',secondaryRole:customer.secondaryRole || '',secondaryPhone:customer.secondaryPhone || ''}); setOpen(true); };
  const save = async () => {
    setSaving(true);
    try {
      const emails = customerEmailFields(draft);
      saveCustomer({...getCustomer(customer.id),...draft,...emails});
      const result = await syncNow([{table:'customers',record:getCustomer(customer.id)}]);
      if (result.errors.length) throw new Error('Saved on this device; cloud sync needs attention. ' + result.errors.join('; '));
      window.dispatchEvent(new CustomEvent('lusso:data-changed'));
      setOpen(false);
      onSaved?.('Email addresses saved to the customer.');
    } catch (error) { onError?.(error.message || 'Could not save email addresses.'); }
    finally { setSaving(false); }
  };
  return <div className="space-y-2">
    <p className="text-xs font-medium text-slate-500">Quote goes to</p>
    {open ? <div className="rounded-xl border border-amber-200 p-3 space-y-3">
      <CustomerEmailsEditor value={draft} onChange={patch=>setDraft(value=>({...value,...patch}))} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[['secondaryName','Second contact name'],['secondaryRole','Relationship'],['secondaryPhone','Second contact phone']].map(([key,label]) =>
          <label key={key} className="block space-y-1"><span className="text-xs text-slate-500">{label}</span>
            <input value={draft[key]} onChange={event=>setDraft(value=>({...value,[key]:event.target.value}))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label>)}
      </div>
      <div className="flex gap-3"><button type="button" disabled={saving} onClick={save} className="quote-primary">{saving?'Saving…':'Save email addresses'}</button>
      <button type="button" disabled={saving} onClick={()=>setOpen(false)} className="quote-secondary">Cancel</button></div>
    </div> : <>
      <p className="text-sm break-words">To: {customer.email || 'No email on file'}</p>
      {customer.secondaryEmail && <p className="text-sm break-words">Cc: {customer.secondaryEmail}</p>}
      <button type="button" onClick={startEdit} className="text-xs font-medium text-amber-700 hover:underline">Edit email addresses / Add email</button>
    </>}
  </div>;
}

/**
 * What the customer's copy of this "choose one" will actually say.
 *
 * The customer's page does not print these option names as they are typed. It
 * lifts the words the options share into a heading and leaves each card
 * holding only the word that decides it, then adds a line saying what that
 * word gets you. All of it is derived at render time, which means nobody
 * chooses it and — without this panel — nobody writing the quote can see it.
 *
 * Two things it exists to make visible. One, how the names will be split, so
 * a rename that wrecks the split is caught here and not by a customer. Two,
 * when a wording falls outside the benefit list and that line silently does
 * not appear.
 *
 * Same functions the customer page calls, so this cannot drift from it.
 */
function CustomerReadsPanel({ items }) {
  const labels = (items || []).map(li => li.displayName || li.productNameSnapshot || '');
  const diff = optionDiff(labels);

  if (!diff) {
    return (
      <p className="pt-2 mt-1 border-t border-purple-100 text-[11px] leading-relaxed text-slate-400">
        These names have too little in common to share a heading, so the customer sees each one in full —
        which is the safe fallback, not a fault.
      </p>
    );
  }

  const sharedDesc = descriptionTail(
    optionDiff((items || []).map(li => li.description || ''))?.shared || '',
    diff.shared,
  );

  return (
    <div className="pt-2 mt-1 border-t border-purple-100">
      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        <Eye size={11} /> The customer reads
      </p>
      <p className="text-xs font-medium text-slate-700">{diff.shared}</p>
      {sharedDesc && <p className="text-[11px] leading-relaxed text-slate-500">{sharedDesc}</p>}
      <div className="mt-1.5 space-y-1">
        {diff.mids.map((mid, i) => {
          const benefit = benefitFor(mid);
          return (
            <div key={i} className="text-[11px] leading-relaxed">
              <span className="font-medium text-slate-700">{mid}</span>
              {benefit
                ? <span className="text-slate-500"> — {benefit}</span>
                : <span className="text-amber-600"> — no benefit line matches this wording</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── MotorisationPanel ────────────────────────────────────────────────────────

/**
 * The remotes and chargers this quote could carry, offered rather than taken.
 *
 * The rule can work out the handsets a job needs better than a person does at
 * 9pm, which is why it exists — but it was adding them on its own, and two
 * things were wrong with that. A quote whose total includes $500 of
 * accessories nobody agreed to is a quote that gets corrected by the customer.
 * And a derived line cannot be edited: the 15-Channel is right for most rooms
 * and wrong for some, and there was no way to say so, because the next render
 * recomputed it.
 *
 * So the panel asks. Accepting MATERIALISES the lines — they become ordinary
 * Part lines in the list above, with the same price field, quantity, notes and
 * remove button as every other line, and they stay however they are left. The
 * rule then stands aside for this quote, so nothing reappears or is quietly
 * repriced underneath an edit.
 *
 * Four states, and the quote remembers which:
 *   • pending  — asked, unanswered. Nothing is on the quote. Totals, the
 *                customer's page and acceptance all read it as absent.
 *   • added    — accepted. Real lines; this panel is just the receipt and the
 *                way back to a fresh suggestion.
 *   • declined — left off on purpose.
 *   • absent   — a quote from before the gate. It still derives, exactly as it
 *                did, so no quote already sent moves; the offer here is to
 *                convert those derived lines into editable ones, which changes
 *                nothing about the total.
 */
function MotorisationPanel({ lineItems, selectedIds, pricedItems, approval, onAdd, onDecline, onReset }) {
  // Today's prices out of the item library, not the quote's saved snapshot:
  // this is the staff view of what accepting will write, so it has to show the
  // Settings price as it stands right now.
  const presets = resolveAccessoryPresets(pricedItems);
  const chosen = suggestMotorisationAccessories(lineItems, selectedIds, presets);
  const max    = maxMotorisationAccessories(lineItems, presets);
  const anyMotor = (lineItems || []).some(isMotorisedCovering);
  const onQuote  = (lineItems || []).filter(isMaterialisedAccessory);
  const isAdded    = approval === MOTORISATION_ADDED;
  const isDeclined = approval === MOTORISATION_DECLINED;
  const isLegacy   = autoAccessoriesLive(approval);

  // Already accepted: the lines are in the list above, so this is a receipt and
  // an escape hatch, not a price list. Shown even with no motors left on the
  // quote — somebody has to be able to see the handsets they are still being
  // charged for after deleting the blinds.
  if (isAdded && onQuote.length) {
    const total = onQuote.reduce((sum, li) => sum + Number(li.manualSellPrice || 0) * (Number(li.quantity) || 1), 0);
    return (
      <div className="pt-2 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-1.5">
          <Check size={12} className="text-emerald-600" /> Motorisation accessories — on the quote
        </p>
        <p className="text-[11px] leading-relaxed text-slate-500">
          {onQuote.length === 1 ? '1 line' : `${onQuote.length} lines`} ({fmt(total)}) added from the
          motorisation rule. They are ordinary lines now — edit the price, swap a 15-channel for a
          1-channel, or remove one, in the list above. Nothing re-adds them.
        </p>
        {anyMotor && (
          <button
            type="button"
            onClick={onReset}
            className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-amber-600"
          >
            <RefreshCw size={11} /> Clear them and suggest again from the motors as they stand
          </button>
        )}
      </div>
    );
  }

  // Nothing motorised anywhere on the quote: the rule has nothing to say.
  if (!anyMotor) return null;

  // Declined, and still nothing motorised changed about that decision. Said
  // plainly rather than silently, so the next person to open the quote knows
  // the handsets are missing on purpose.
  if (isDeclined) {
    return (
      <div className="pt-2 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-1.5">
          <Sparkles size={12} /> Motorisation accessories
        </p>
        <p className="text-[11px] leading-relaxed text-slate-400">
          Left off this quote on purpose — no remotes and no chargers, for{' '}
          {max.length ? `the ${max.length} the rule would otherwise suggest` : 'these motors'}.
        </p>
        <button
          type="button"
          onClick={onReset}
          className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-amber-600"
        >
          <RefreshCw size={11} /> Look at the suggestion again
        </button>
      </div>
    );
  }

  // Motors on the quote but nothing to suggest. Silence here reads as a bug, so
  // say which of the two reasons it is — both are the rule deliberately
  // standing aside, and both are things the person looking can act on.
  if (!max.length) {
    const { hasRemote, hasCharger } = existingAccessories(lineItems);
    const unlocated = !(lineItems || []).some(li => isMotorisedCovering(li) && String(li.location || '').trim());
    const why = unlocated
      ? 'the motorised lines have no room on them, and the rule counts one remote per room. Give them a location and it will.'
      : `this quote already lists ${[hasRemote && 'a remote', hasCharger && 'a charger'].filter(Boolean).join(' and ')} as a line of its own, so nothing is suggested on top.`;
    return (
      <div className="pt-2 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-1.5">
          <Sparkles size={12} /> Motorisation accessories
        </p>
        <p className="text-[11px] leading-relaxed text-slate-400">
          Not suggesting remotes or chargers: {why}
        </p>
      </div>
    );
  }

  // The offer. Against the customer's current selections where they have made
  // any, otherwise the maximum case — and it says which it is, because the two
  // numbers are different and the person deciding is about to quote one of them.
  const showing = chosen.length ? chosen : max;
  const isMaxCase = !chosen.length;
  const total = showing.reduce((sum, li) => sum + Number(li.manualSellPrice || 0) * (Number(li.quantity) || 1), 0);

  return (
    <div className="pt-2 border-t border-slate-100">
      <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-2">
        <Sparkles size={12} /> Motorisation accessories —{' '}
        {isLegacy ? 'added automatically' : 'suggested, not added yet'}
      </p>
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5 space-y-1.5">
        {showing.map(li => (
          <div key={li.id} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-slate-700 min-w-0">
              <span className="font-medium">{li.quantity} ×</span> {li.productNameSnapshot}
              <span className="text-slate-400">
                {' — '}{li.autoKind === 'charger'
                  ? `one per ${BLINDS_PER_CHARGER} battery blinds`
                  : li.location}
              </span>
            </span>
            <span className="font-medium text-slate-600 whitespace-nowrap">
              {fmt(Number(li.manualSellPrice || 0) * (Number(li.quantity) || 1))}
            </span>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 pt-1.5 border-t border-indigo-100 text-xs">
          <span className="text-slate-500">
            {isMaxCase
              ? 'If the customer takes every motorised option'
              : 'For the options currently selected'}
          </span>
          <span className="font-semibold text-slate-700">{fmt(total)}</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onAdd(isMaxCase ? max : chosen)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600 transition-colors"
        >
          <Plus size={13} /> Add {showing.length === 1 ? 'this line' : `these ${showing.length} lines`} to the quote
        </button>
        {!isLegacy && (
          <button
            type="button"
            onClick={onDecline}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-xs font-medium hover:border-slate-300 hover:text-slate-700 transition-colors"
          >
            <X size={13} /> Don&rsquo;t add them
          </button>
        )}
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
        One remote per room with a motor in it (15-channel unless the room has a single blind),
        and one charger per {BLINDS_PER_CHARGER} battery blinds for the whole job.{' '}
        {isLegacy
          ? <>This quote predates the ask &mdash; the accessories above are already in its total and on the
              customer&rsquo;s page, following their choices as they tick. Adding them makes them real lines you
              can edit and remove, which does not change the total.</>
          : <>Nothing is on the quote until you add it: the total, the customer&rsquo;s page and acceptance all
              read this quote as having no accessories. Added, they become ordinary lines you can edit,
              reprice or remove &mdash; and they stop following the customer&rsquo;s choices, so add them once
              the motors are settled.</>}
      </p>
    </div>
  );
}

// ─── LineItemCard ─────────────────────────────────────────────────────────────

function LineItemCard({ item, lineItems, productTypes, wording, onChange, onOptionChange, onRemove, onDuplicate, canRemove, isExpanded, onToggle, inBlock, measureSheetId, navigate, onSaveToLibrary }) {
  const [costToolsOpen, setCostToolsOpen] = useState(false);
  const reducedMotion=useReducedMotion();
  const [detailsAnimating,setDetailsAnimating]=useState(false);

  const set = (field, value) => onChange(item.id, field, value);

  // Curtains are costed by the calculator rather than a flat price, so the
  // panel is offered whenever the line is one.
  const productType = productTypes.find(p => p.id === item.productTypeId);
  const isCurtain = isCurtainProduct(item.productNameSnapshot || productType?.name || '');

  // Why this curtain can't be costed, if it is one and it can't. Computed here
  // so the collapsed row can say so without anyone opening the pricing panel —
  // a blank cost that explains itself is the whole point.
  const costed = isCurtain ? autoCostCurtainLine(item, getCurtainRates(), getPricedItems()) : null;
  const blockers = costed?.blocked ? curtainBlockers(costed.warnings, { measureSheetId }) : [];

  const pricing = linePricing(item);
  // Compact pricing remains editable; the drawer explains the calculation.
  const { lineTotal, discountTotal } = pricing;

  const isPart=item.type==='Part';
  const knownProduct=/curtain|blind|shutter|awning/i.test(item.productNameSnapshot || productType?.name || '');
  const motorised=/motor|automat|battery|240\s*v/i.test([item.control,item.trackType,item.operationRequest,item.motorPower,item.productNameSnapshot].join(' '));
  const specFields=[
    ['Control','control',CONTROL_OPTIONS],['Return','returnSide',RETURN_OPTIONS],
    ['Motor Side','motorSide',MOTOR_SIDE_OPTIONS],['Fixing','fixing',FIXING_OPTIONS],
    ['Heading','heading',HEADING_OPTIONS,'curtain'],['Hem','hem',HEM_OPTIONS,'curtain'],
    ['Track Colour','trackColour',TRACK_COLOUR_OPTIONS],
    ['Bottom Rail Colour','baseBarColour',BASE_BAR_COLOUR_OPTIONS,'blind'],
    ['Bottom Rail Type','baseBarType',BASE_BAR_TYPE_OPTIONS,'blind'],
    ['Chain Colour','chainColour',CHAIN_COLOUR_OPTIONS,'blind'],
  ].filter(([,field,,kind])=>{
    if(item[field] || !knownProduct)return true;
    if(field==='motorSide')return motorised;
    if(field==='chainColour' && motorised)return false;
    return !kind || (kind==='curtain'?isCurtain:!isCurtain);
  });

  return (
    <div data-quote-item={item.id} className={`quote-item lusso-editor-line${isExpanded ? ' quote-item-expanded' : ''}`} role="group" aria-label={`Price item: ${describeLine(item, productTypes, wording) || 'New item'}`}>
      <div className="quote-item-header">
        <span className="lusso-row-icon"><DollarSign size={16} aria-hidden="true" /></span>
        <div className="quote-item-identity">
          <span className="quote-item-heading">{describeLine(item, productTypes, wording) || 'New price item'}</span>
        </div>
        <div className="quote-item-header-total">
          <span className="quote-item-label">Total excl. GST</span>
          <strong>{fmt(lineTotal)}</strong>
          {discountTotal > 0 && <span className="quote-item-label">−{fmt(discountTotal)} discount</span>}
        </div>
        <div className="quote-item-actions">
          <button type="button" className="quote-icon" aria-label="Duplicate this item" onClick={() => onDuplicate(item.id)}><Copy size={14}/></button>
          {canRemove && <button type="button" className="quote-icon" aria-label="Delete price item" onClick={() => onRemove(item.id)}><Trash2 size={14}/></button>}
        </div>
      </div>
      <div className="quote-item-main">
        <div className="quote-item-copy">{isExpanded?<>
          <input aria-label="Item name" className="quote-item-title" placeholder="Name this item, or choose from the library…" value={item.customName ?? describeLine(item, productTypes, wording)} onChange={e => set('customName', e.target.value)}/>
          <textarea aria-label="Item description" className="quote-item-description" rows={2} placeholder="Description the customer sees…" value={item.description || ''} onChange={e => set('description', e.target.value)}/>
        </>:<p className="quote-item-description-summary">{item.description || 'No customer description yet.'}</p>}</div>
        <div className="quote-item-pricing">
          <div className="quote-item-costs" role="group" aria-label="Internal item costing">
            <ItemCostInput item={item} set={set} field="unitCostPrice" label="Material cost" unit="$" placeholder="0.00"/>
            <ItemCostInput item={item} set={set} field="labourCost" label="Labour cost" unit="$" placeholder="0.00"/>
          </div>
          <div className="quote-item-selling">
            <label><span className="quote-item-label">Quantity</span><input aria-label="Item quantity" className="quote-field" type="number" min="1" step="1" value={item.quantity} onChange={e => set('quantity', e.target.value)}/></label>
            <ItemCostInput item={item} set={set} field="marginPercent" label="Margin" unit="%" placeholder={String(DEFAULT_MARGIN_PERCENT)}/>
            <label><span className="quote-item-label">Price / each</span><input aria-label="Item unit price" className="quote-field" type="number" step="0.01" placeholder={pricing.preDiscountSell.toFixed(2)} value={item.manualSellPrice ?? ''} onChange={e => set('manualSellPrice', e.target.value)}/></label>
          </div>
        </div>
      </div>
      <div className="quote-item-tools">
        <button type="button" aria-expanded={isExpanded} onClick={onToggle} className="inline-flex items-center gap-1">{isExpanded ? <ChevronUp size={13}/> : <ChevronDown size={13}/>} {isExpanded ? 'Close item details' : 'Edit item'}</button>
        <EditorActionMenu label="Item actions" className="editor-item-menu">
          {!isCurtain && !item.pricePerSqm && <button type="button" onClick={()=>setCostToolsOpen(true)}>Cost breakdown</button>}
          <button type="button" onClick={()=>onSaveToLibrary(item)}>Save to Price Library</button>
          {item.customName && (item.pricedItemId || item.productTypeId) && <button type="button" onClick={()=>set('customName',null)}>Use product name</button>}
        </EditorActionMenu>
        {(isCurtain || item.pricePerSqm) && <button type="button" onClick={()=>setCostToolsOpen(true)}>{isCurtain?'Curtain calculator':'Area pricing'}</button>}
        {item.type !== 'Required' && !inBlock && <span className="text-slate-500">{item.type}</span>}
      </div>
      {item.operationRequest==='Manual' && isMotorisedCovering(item) && <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-800">Manual operation selected. Review the motor wording in the item name or description and check accessories.</p>}
      {blockers.length > 0 && <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800"><span className="font-medium">{costed?.labourPriced ? 'Material pricing needs attention: ' : 'Pricing needs attention: '}</span>{blockers.map(b => b.what + (b.detail ? ` ${b.detail}` : '')).join(' · ')}{blockers.filter(b => b.href).map(b => <button key={b.code} type="button" onClick={() => navigate(b.href)} className="ml-2 underline">{b.fixLabel}</button>)}</div>}
      <AnimatePresence initial={false}>
      {isExpanded && <motion.div key="item-details" initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} transition={{duration:reducedMotion?0:.22,ease:[.22,1,.36,1]}} inert={!isExpanded || undefined} onAnimationStart={()=>setDetailsAnimating(true)} onAnimationComplete={()=>setDetailsAnimating(false)} style={{overflow:detailsAnimating?'hidden':'visible'}}>
      <div className="quote-item-details space-y-4">
        <label className="block max-w-md"><span className="quote-item-label">Quote option</span>
          <select aria-label="Quote option" className="quote-field" value={quoteOptionValue(lineItems,item)} onChange={e=>onOptionChange(item.id,e.target.value)}>
            <option value="Required">Required</option>
            <option value="Optional">Optional</option>
            {item.type === 'Multiple Choice' && quoteOptionValue(lineItems,item) === 'unlinked' && <option value="unlinked" disabled>Alternative to… choose an item below</option>}
            {item.type !== 'Part' && <optgroup label="Alternative to…">
              {lineItems.filter(other=>other.id!==item.id && other.type!=='Part').map(other=><option key={other.id} value={`alternative:${other.id}`}>
                Alternative to: {describeLine(other,productTypes,wording) || 'Unnamed item'}{other.location ? ` — ${other.location}` : ''} · Item {lineItems.indexOf(other)+1}
              </option>)}
              {lineItems.filter(other=>other.id!==item.id && other.type!=='Part').length===0 && <option disabled>Add another item to offer an alternative</option>}
            </optgroup>}
            <option value="Part">Part</option>
          </select>
        </label>
        {isPart ? <FieldInput label="Part / Accessory Name" value={item.productNameSnapshot} onChange={v=>set('productNameSnapshot',v)} placeholder="e.g. Acmeda Automate WiFi Hub"/> : <>
        {/* Row 1: Location + Product */}
        <div className="grid grid-cols-2 gap-3">
          <DeferredInput label="Location / Room" value={item.location}
            onCommit={v => set('location', capitaliseRoom(v))}
            placeholder="e.g. Master Bedroom — or Bed 2 A, Bed 2 B" />
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Product</label>
            <PricedItemPicker
              value={item.productNameSnapshot}
              productTypes={productTypes}
              onSelect={pricedItem => {
                if (!pricedItem) {
                  set('pricedItemId', null);
                  set('productNameSnapshot', '');
                  set('productTypeId', '');
                  return;
                }
                set('customName', null);
                set('description', pricedItem.description || '');
                // Match product type by category
                const pt = productTypes.find(p =>
                  p.name.toLowerCase() === (pricedItem.category || '').toLowerCase()
                );
                set('pricedItemId',         pricedItem.id);
                set('productNameSnapshot',  pricedItem.itemName);
                set('productTypeId',        pt?.id || '');
                // Pre-fill pricing from library item
                if (pricedItem.costPrice != null)     set('unitCostPrice',  pricedItem.costPrice);
                if (pricedItem.labourCost != null)    set('labourCost',     pricedItem.labourCost);
                if (pricedItem.marginPercent != null) set('marginPercent',  pricedItem.marginPercent);
                if (pricedItem.supplier)      set('supplier',       pricedItem.supplier);
                // For size-based pricing: store $/m² rate and clear fixed sell price
                // so the quote builder can auto-calculate from width × drop
                if (pricedItem.pricePerSqm) {
                  set('pricePerSqm',    pricedItem.pricePerSqm);
                  set('manualSellPrice', ''); // will be calculated from $/m² × area
                } else if (pricedItem.sellPrice != null) {
                  set('pricePerSqm',    null);
                  set('manualSellPrice', pricedItem.sellPrice);
                }
              }}
              onSelectType={pt => {
                if (!pt) {
                  set('productTypeId', '');
                  set('productNameSnapshot', '');
                  set('pricedItemId', null);
                  return;
                }
                set('customName', null);
                set('productTypeId',       pt.id);
                set('productNameSnapshot', pt.name);
                set('pricedItemId',        null);
              }}
            />
          </div>
        </div>

        {/* Row 2: Qty + Width + Drop + Fabric */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <FieldInput label="Width (mm)" value={item.widthMm} onChange={v => set('widthMm', v)} type="number" placeholder="1800" />
          <FieldInput label="Drop (mm)" value={item.dropMm} onChange={v => set('dropMm', v)} type="number" placeholder="2400" />
          <FieldInput label="Fabric / Colour" value={item.fabricColour} onChange={v => set('fabricColour', v)} placeholder="Arctic White" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-label="Product specifications">
          <SpecSelect label="Operation requested" value={item.operationRequest} onChange={v=>set('operationRequest',v)} options={['Manual','Automated']}/>
          {specFields.map(([label,field,options])=><SpecSelect key={field} label={label} value={item[field]} onChange={v=>set(field,v)} options={options}/>)}
        </div>
        </>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FieldInput label="Supplier (internal)" value={item.supplier} onChange={v=>set('supplier',v)} placeholder="e.g. FHA"/>
          <ItemDiscount item={item} set={set}/>
        </div>
        {isPart && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.taxable!==false} onChange={e=>set('taxable',e.target.checked)}/>GST applicable</label>}
        <details className="quote-item-notes"><summary>Notes{item.customerNotes || item.internalNotes ? ' · added' : ''}</summary><div className="pt-3">
        {/* Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Customer Notes</label>
            <textarea
              value={item.customerNotes}
              onChange={e => set('customerNotes', e.target.value)}
              placeholder="Visible to customer on the quote…"
              rows={2}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Internal Notes 🔒</label>
            <textarea
              value={item.internalNotes}
              onChange={e => set('internalNotes', e.target.value)}
              placeholder="Internal only — not shown to customer…"
              rows={2}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none bg-yellow-50"
            />
          </div>
        </div>

        </div></details>
        {/* Existing choice policies remain editable; grouping is automatic. */}
        {item.type === 'Multiple Choice' && (
          <div className="space-y-2">
            {/* Set on any line in the group to make the whole group compulsory.
                Without it a customer can accept a quote having answered none of
                the alternatives, and the order goes to production with the
                decision still missing. */}
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={item.choiceRequired || false}
                onChange={e => set('choiceRequired', e.target.checked)}
                className="mt-0.5 accent-purple-500"
              />
              <div>
                <p className="text-xs font-medium text-slate-700">Customer must choose one from this group</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Blocks acceptance until they pick, and hides the &ldquo;prefer none of these&rdquo; opt-out.</p>
              </div>
            </label>
            {/* Which option is ticked when the customer first opens the quote.
                A choice group with no default opens with nothing chosen and a
                total that is missing the window entirely — so the customer
                reads a figure that was never the price of the job. Setting the
                standard option here means the quote opens at a real number and
                the alternative reads as the upgrade it is. */}
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={item.preselected || false}
                onChange={e => set('preselected', e.target.checked)}
                className="mt-0.5 accent-purple-500"
              />
              <div>
                <p className="text-xs font-medium text-slate-700">Tick this one by default</p>
                <p className="text-[11px] text-slate-400 mt-0.5">The customer opens the quote with this option chosen, and can switch.</p>
              </div>
            </label>
          </div>
        )}
      </div></motion.div>}
      </AnimatePresence>
      <EditorDrawer open={costToolsOpen} title="Cost breakdown & calculators" onClose={()=>setCostToolsOpen(false)}>
        <ItemCostBreakdown item={item} pricing={pricing}/>
        <SupplierCostFields item={item} set={set}/>
            {isCurtain && <CurtainCostPanel item={item} set={set} />}

            {/* $/m² calculator — shown when item has a per-sqm rate and dimensions are set */}
            {item.pricePerSqm && item.widthMm && item.dropMm && (() => {
              const w = Number(item.widthMm);
              const d = Number(item.dropMm);
              const sqm = w * d / 1_000_000;
              const calc = Math.round(sqm * Number(item.pricePerSqm) * 100) / 100;
              return (
                <div className="flex items-center gap-2 bg-violet-50 border border-violet-200 rounded-lg px-3 py-2 text-xs">
                  <span className="text-violet-500">$/m² price:</span>
                  <span className="font-bold text-violet-800">{fmt(calc)}</span>
                  <span className="text-violet-400 hidden sm:inline">
                    ({w}mm × {d}mm = {sqm.toFixed(3)}m² × ${item.pricePerSqm}/m²)
                  </span>
                  <button
                    type="button"
                    onClick={() => set('manualSellPrice', String(calc))}
                    className="ml-auto flex-shrink-0 bg-violet-500 hover:bg-violet-400 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors"
                  >
                    Use this price
                  </button>
                </div>
              );
            })()}
      </EditorDrawer>
    </div>
  );
}

/**
 * The customer's quote, full screen, with the send control past the end of it.
 *
 * Keep the delivery confirmation separate from the editor and preview. The
 * sticky shortcut moves focus to the delivery section without sending.
 */
function SendPreviewOverlay({ quote, recipient, ccContact, saving, salesperson, onSend, onClose, onPublished, openDelivery }) {
  const [deliveryOpen, setDeliveryOpen] = useState(openDelivery);
  const deliveryHeading = useRef(null);
  const canSend = !isTestQuote(quote) && quote.status === 'Draft' && !quote.sentAt && !quote.deletedAt;

  // Esc closes — the overlay covers the whole editor, so there has to be a way
  // out that isn't hunting for the button.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !deliveryOpen && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, deliveryOpen, saving]);


  // The quote uses translucent panels. Give the preview its own opaque
  // wallpaper, above the editor, rather than compositing over the draft.
  return createPortal(
    <div className="quote-send-preview fixed inset-0 z-[60]" style={{ backgroundColor: 'var(--lq-under, #f3f4f6)', backgroundImage: 'var(--lq-backdrop, none)' }} role="dialog" aria-modal="true" aria-label="Customer preview">
      {deliveryOpen && <QuoteSendDialog quote={quote} customer={getCustomer(quote.customerId)}
        salesperson={salesperson} busy={saving} onConfirm={onSend} onPublished={onPublished} onClose={() => openDelivery ? onClose() : setDeliveryOpen(false)} />}
      <div className="absolute inset-0 overflow-y-auto overscroll-contain">
        {/* Staff bar — the only chrome over the customer's view */}
        <div data-quote-sticky-offset className="quote-preview-staff-bar mail-workspace-header sticky top-0 z-20 flex items-center gap-2 px-3 py-2 text-xs">
          <Eye size={14} className="flex-shrink-0 opacity-70" />
          <span className="flex-1 min-w-0 truncate">
            {isTestQuote(quote) ? 'Customer preview · Test draft' : 'Customer preview'}
          </span>
          {canSend && <button type="button" className="mail-header-button"
            onClick={() => { deliveryHeading.current?.focus({ preventScroll: true }); deliveryHeading.current?.scrollIntoView({ block: 'start' }); }}>
            <Send size={14} aria-hidden="true"/> Delivery options
          </button>}
          <button type="button" onClick={onClose} aria-label="Close preview"
            className="flex-shrink-0 flex items-center gap-1.5 rounded-full border border-white/25 px-3 min-h-[32px] font-semibold hover:bg-white/10 transition-colors"
            title="Close preview (Esc)">
            <X size={13} />
            Close
          </button>
        </div>

        <CustomerQuotePage
          previewQuote={quote}
          footer={canSend ? (
            <div className="bg-slate-900 px-5 py-10">
              <div className="mx-auto w-full max-w-[880px]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-400">
                  End of the customer&rsquo;s view
                </p>
                <h2 ref={deliveryHeading} tabIndex={-1} className="quote-preview-delivery-heading mt-3 text-2xl font-light tracking-tight text-white">
                  Send this quote?
                </h2>
                <p className="mt-2.5 max-w-[52ch] text-sm leading-relaxed text-slate-300">
                  {recipient
                    ? <>Everything above goes to <span className="text-white">{recipient}</span>{ccContact
                        ? <>, copied to <span className="text-white">{ccContact.name || ccContact.email}</span>{ccContact.name ? <> ({ccContact.email})</> : null}</>
                        : null}, as a link they can open, choose their options on, and accept.</>
                    : <>This customer has no email address on file, so there is nowhere to send it. Add one on the customer record first.</>}
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDeliveryOpen(true)}
                    disabled={saving || !recipient}
                    className="flex items-center gap-2 rounded-full bg-white px-7 py-3 text-sm font-semibold text-slate-900 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                    {saving ? 'Sending…' : 'Send to customer'}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="rounded-full border border-white/25 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-40"
                  >
                    Back to editing
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        />
      </div>
    </div>,
    document.body
  );
}

// ─── Main QuoteBuilder ────────────────────────────────────────────────────────

export default function QuoteBuilder({embedded=false,onReview,returnItem,attachmentFocus,onAttachmentFocused,versionPicker,menuActions,versionNotice}) {
  useDataRefresh();
  const { user } = useAuth();
  const { id }      = useProjectParams();
  const navigate    = useProjectNavigate();
  const [params]    = useProjectSearchParams();
  const isEdit      = Boolean(id && id !== 'new');

  // Single front door: a quote is always created INSIDE a project (pre-filled
  // with the customer + measurements). If someone reaches the bare /quotes/new
  // with no project/customer context, send them to start a project instead of
  // re-entering the customer here — that double-entry is exactly what we removed.
  const nakedNewQuote = !isEdit && !params.get('jobId') && !params.get('customerId') && !params.get('measureSheetId');
  useEffect(() => {
    if (nakedNewQuote) navigate('/jobs/new', { replace: true });
  }, [nakedNewQuote, navigate]);

  const settings      = getQuoteSettings();
  const productTypes  = getActiveProductTypes();
  // Read once per render rather than per line — describeLine is called for
  // every row's header, and this is a localStorage parse.
  const wording = getQuoteWording();
  const customers     = getCustomers();
  // Active salespeople from Supabase — pending/suspended users never appear here
  const { salespeople: staff } = useActiveSalespeople();
  const savedItems    = getSavedItems();
  const pricedItems   = getPricedItems().filter(p => p.isActive !== false);
  const templates     = getQuoteTemplates();

  // Initialise form state
  const initForm = () => {
    if (isEdit) {
      const q = getQuote(id);
      return q || null;
    }
    // Pre-fill from query params
    const jobId = params.get('jobId');
    const measureSheetId = params.get('measureSheetId');
    const customerId = params.get('customerId');
    const job = jobId ? getJob(jobId) : null;
    const ms  = measureSheetId ? getMeasureSheet(measureSheetId) : null;
    const cust = customerId ? getCustomer(customerId) : (job ? getCustomer(job.customerId) : null);

    // Import line items from measure sheet using msItemToQuoteLine for proper desc + tracking
    let lineItems = [];
    if (ms?.lineItems?.length) {
      const curtainRates = getCurtainRates();
      const fabricLib   = getPricedItems();
      lineItems = ms.lineItems.flatMap(expandOperationAlternatives).map((li, i) => msItemToQuoteLine(li, i, curtainRates, fabricLib));
    }

    const expiry = new Date();
    expiry.setDate(expiry.getDate() + settings.defaultExpiryDays);

    return {
      id: uuidv4(),
      quoteNumber: '', // assigned on save
      version: 1,
      status: 'Draft',
      title: job ? `${cust?.name || ''} – Window Treatment` : '',
      customerId: cust?.id || customerId || '',
      jobId: job?.id || jobId || '',
      measureSheetId: ms?.id || measureSheetId || '',
      siteAddress: job?.siteAddress || cust?.address || '',
      introMessage: settings.defaultIntro || getMessagePresets().quoteIntroMessage,
      termsAndConditions: settings.defaultTerms || getMessagePresets().quoteTerms,
      internalNotes: job?.internalNotes || '',
      salesperson: job?.assignedStaff || '',
      expiryDate: expiry.toISOString().split('T')[0],
      followUpDate: '',
      depositType: settings.defaultDepositType,
      depositValue: settings.defaultDepositValue,
      includesGST: settings.includesGST,
      gstRate: settings.defaultGSTRate,
      sentAt: null, viewedAt: null, acceptedAt: null, declinedAt: null,
      acceptedBy: null,
      lineItems,
      // The remotes and chargers the motors imply are suggested, not added:
      // see MotorisationPanel. Only new quotes start here — an existing one
      // has no such field and keeps deriving them, so nothing already sent or
      // accepted changes value underneath it.
      motorisationApproval: MOTORISATION_PENDING,
      // Attached on purpose from the Quote Details section — never inherited,
      // because a snapshot belongs to the quote that was priced against it.
      planSnapshot: null,
      // Reading material for the customer, same reasoning: a brochure is
      // attached to the quote it was chosen for, not inherited from the last.
      documents: [],
      activity: [],
      comments: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  };

  const [form,setForm,workspaceDraft]=useWorkspaceQuoteForm(initForm,isEdit?getQuote(id):null);
  const saveInFlight=useRef(null),savedIdentity=useRef(null);
  const draggedContent=useRef(null),attachmentInput=useRef(null),attachmentTarget=useRef(null);
  const [uploadingAttachment,setUploadingAttachment]=useState(false);
  useEffect(() => {
    if (form?.jobId && form.status === 'Draft' && !isTestQuote(form)) {
      advanceJobStatus(form.jobId, 'Quote Required', form.salesperson || 'Staff');
    }
  }, [form]);

  const [saving, setSaving]     = useState(false);
  // Set by doSave when the mail service accepted the request but didn't confirm
  // the send — read by handleSaveAndSend so the toast doesn't over-promise.
  const sendResultRef      = useRef(false);
  const [savedForm, setSavedForm] = useState(() => JSON.stringify(isEdit ? getQuote(id) : null));
  const [overviewTab, setOverviewTab] = useState('Customer');
  const [quotePanel,setQuotePanel]=useState(null);
  const pendingJump=useRef(null);
  const [libraryLine, setLibraryLine] = useState(null);
  const projectSite=getJob(form?.jobId)?.siteAddress || getCustomer(form?.customerId)?.address || '';
  const previousSite=useRef(projectSite);
  useEffect(()=>{const old=previousSite.current;previousSite.current=projectSite;if(embedded && projectSite!==old)setForm(value=>value && (!value.siteAddress || value.siteAddress===old)?{...value,siteAddress:projectSite}:value);},[projectSite,embedded,setForm]);
  const [errors, setErrors]     = useState({});
  // The quote snapshot being previewed before sending. Null when the overlay
  // is closed — sending is only reachable from inside it.
  const [sendPreview, setSendPreview] = useState(null);
  const [showSavedItems, setShowSavedItems] = useState(false);
  const [itemLibSearch, setItemLibSearch]   = useState('');
  const [customerSearch, setCustomerSearch] = useState('');

  // New state
  const [toast, setToast]           = useState(null);
  const [msSelection, setMsSelection] = useState(new Set());
  const [showMsImport, setShowMsImport] = useState(false);
  const [planBusy, setPlanBusy]     = useState(false);
  const quoteWorkPending = saving || uploadingAttachment || planBusy;

  // Collapsed line items — start all collapsed on edit, start the first item
  // expanded on a brand-new quote (so the user sees the form immediately).
  const [expandedItems, setExpandedItems] = useState(() => {
    if(returnItem?.expanded)return new Set([returnItem.id]);
    const initial = initForm();
    if (!initial) return new Set();
    // New quote with 1 empty item → expand it. Edit → all collapsed.
    if (!isEdit && initial.lineItems.length === 1) {
      return new Set([initial.lineItems[0].id]);
    }
    return new Set();
  });

  const toggleItem  = (itemId) => setExpandedItems(prev => {
    const next = new Set(prev);
    next.has(itemId) ? next.delete(itemId) : next.add(itemId);
    return next;
  });
  const expandItem = itemId=>{pendingJump.current={attribute:'data-quote-item',id:itemId};setQuotePanel(null);setExpandedItems(prev=>new Set([...prev,itemId]));};

  const editorRef = useRef(null);
  const saveButtonRef = useRef(null);
  const attachmentButtonRef = useRef(null);
  const initiallyOpeningAttachment=useRef(Boolean(attachmentFocus));
  useEffect(()=>{
    if(!attachmentFocus || quoteWorkPending)return;
    const frame=requestAnimationFrame(()=>{
      const button=attachmentButtonRef.current;
      if(!button || button.matches(':disabled'))return;
      button.focus();
      onAttachmentFocused?.();
    });
    return ()=>cancelAnimationFrame(frame);
  },[attachmentFocus,quoteWorkPending,onAttachmentFocused]);
  useEffect(()=>{
    if(!returnItem?.id || initiallyOpeningAttachment.current)return;
    const frame=requestAnimationFrame(()=>scrollToEditorItem(editorRef.current,'data-quote-item',returnItem.id,'auto'));
    return ()=>cancelAnimationFrame(frame);
  },[returnItem]);
  useQuoteSaveShortcut(editorRef, saveButtonRef, Boolean(form) && !nakedNewQuote && !sendPreview && !libraryLine);

  useEffect(()=>{if(pendingJump.current){const {attribute,id}=pendingJump.current;pendingJump.current=null;requestAnimationFrame(()=>scrollToEditorItem(editorRef.current,attribute,id));}},[expandedItems]);
  // Redirecting a bare /quotes/new to the project flow — render nothing.
  if (nakedNewQuote) return null;

  if (!form) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-500">Quote not found.</p>
      </div>
    );
  }

  // Toast helper
  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const set = (field, value) => setForm(f => ({ ...f, [field]: value }));

  // ── Plan takeoff attachment ───────────────────────────────────────────────
  // Rendered to images and stored with the quote rather than linked live: the
  // customer page is anonymous (it can't read the private plan bucket), and a
  // quote should keep showing the plan it was priced against.
  const jobTakeoff = form.jobId ? getTakeoffByJob(form.jobId) : null;

  const attachPlan = async () => {
    if (!jobTakeoff) return;
    setPlanBusy(true);
    try {
      const previous = form.planSnapshot;
      const snapshot = await captureQuotePlan(jobTakeoff, form.id, {
        showSizes: form.planSnapshot?.showSizes ?? true,
        capturedBy: form.salesperson || '',
      });
      const labels = new Map(previous?.takeoffId === snapshot.takeoffId
        ? previous.pages.map(page => [page.pageNumber, page.label])
        : []);
      snapshot.pages = snapshot.pages.map(page => {
        const label = labels.get(page.pageNumber);
        return label ? { ...page, label } : page;
      });
      // Saved customer quotes and other revisions can still reference the previous images.
      set('planSnapshot', snapshot);
      showToast('success', `Plan attached — ${snapshot.pages.length} page${snapshot.pages.length === 1 ? '' : 's'}, ${snapshot.schedule.length} openings.`);
    } catch (e) {
      console.error('[quote] attach plan', e);
      showToast('error', e?.message || 'Could not attach the plan.');
    } finally {
      setPlanBusy(false);
    }
  };

  const detachPlan = () => {
    // Detach this draft; existing customer links keep their saved images.
    set('planSnapshot', null);
    showToast('info', 'Plan removed from the draft. Save to keep this change.');
  };

  // Keyed by id, not index: the list is grouped by room for display, so its
  // on-screen order no longer matches the array and an index taken from the
  // rendering would edit or delete a different line entirely.
  const setLineItem = (itemId, field, value) => {
    setForm(f => updateAlternativeField(f,itemId,field,value,quoteLineFieldChange));
  };
  const setQuoteOption = (itemId,value) => {
    const groupId=`linked-alternatives-${uuidv4()}`;
    setForm(f => changeQuoteOption(f,itemId,value,groupId));
  };

  // Cost every curtain line at once — the answer for a quote that already
  // exists (built before the calculator, or whose measurements have changed).
  // Lines the calculator can't fully price are counted and named rather than
  // part-costed, so nothing is silently under-quoted.
  const costAllCurtains = () => {
    const rates = getCurtainRates();
    const pricedItemsForFabric = getPricedItems();
    let costed = 0;
    let labourOnly = 0;
    const blocked = [];

    // Computed OUTSIDE the setForm updater: a functional updater can be invoked
    // later (and twice under StrictMode), so counting inside it would double-
    // count and leave the toast reading the tallies before they were filled.
    const nextLineItems = form.lineItems.map(li => {
      const result = autoCostCurtainLine(li, rates, pricedItemsForFabric);
      if (!result) return li;                       // not a curtain
      if (result.blocked) {
        blocked.push(li.location || li.description || 'Unnamed line');
        // Still blocked — the material cost is the one that can't be worked
        // out. The making and fitting can, off the width, drop and heading, so
        // they go on rather than being lost with the half that couldn't.
        if (result.labourPriced) {
          labourOnly++;
          return { ...li, labourCost: result.labourCost };
        }
        return li;
      }
      costed++;
      return {
        ...li,
        unitCostPrice:          result.unitCostPrice,
        labourCost:             result.labourCost,
        curtainFabricPricePerM: li.curtainFabricPricePerM || result.curtainFabricPricePerM,
        // Only the app's own figure carries the app's provenance; a $/m
        // already on the line keeps whatever note it came with.
        curtainFabricPriceSource: li.curtainFabricPricePerM
          ? (li.curtainFabricPriceSource || 'manual')
          : result.fabricPriceSource,
      };
    });

    setForm(f => ({ ...f, lineItems: nextLineItems }));

    if (costed === 0 && blocked.length === 0) {
      showToast('info', 'No curtain lines with a width and drop to cost.');
    } else if (blocked.length) {
      const labourNote = labourOnly
        ? `. ${labourOnly === blocked.length ? (labourOnly === 1 ? 'It has' : 'They have') : `${labourOnly} of them have`} their labour costed — only the material cost is left to type.`
        : '';
      showToast('info', `Costed ${costed} curtain${costed === 1 ? '' : 's'}. ${blocked.length} need${blocked.length === 1 ? 's' : ''} a heading or track first: ${blocked.slice(0, 3).join(', ')}${blocked.length > 3 ? '…' : ''}${labourNote}`);
    } else {
      showToast('success', `Costed ${costed} curtain line${costed === 1 ? '' : 's'} from their measurements.`);
    }
  };

  const addPartItem = (preset = {}) => {
    const newItem = EMPTY_PART_ITEM(preset);
    newItem.sortOrder = form.lineItems.length;
    setForm(f => ({ ...f, lineItems: [...f.lineItems, newItem] }));
    expandItem(newItem.id);
  };

  // ─── Motorisation accessories: answering the ask ───────────────────────────
  //
  // All three handlers clear any previously added accessories first. Without
  // that, accepting a second time (after the motors changed, say) would leave
  // the first set's handsets sitting on the quote underneath the new ones —
  // billing the same customer twice for the same remote, which is the exact
  // failure the whole rule exists to prevent.

  /** Yes: put them on as real, editable lines and retire the rule here. */
  const addMotorisationAccessories = (lines = []) => {
    if (!lines.length) return;
    setForm(f => {
      const base = withoutMaterialisedAccessories(f.lineItems || []);
      return {
        ...f,
        lineItems: [...base, ...materialiseMotorisationAccessories(lines, base.length)],
        motorisationApproval: MOTORISATION_ADDED,
      };
    });
    showToast('success', `${lines.length} accessory line${lines.length === 1 ? '' : 's'} added — edit or remove them like any other line.`);
  };

  /** No: nothing on the quote, and recorded so it reads as a decision. */
  const declineMotorisationAccessories = () => {
    setForm(f => ({
      ...f,
      lineItems: withoutMaterialisedAccessories(f.lineItems || []),
      motorisationApproval: MOTORISATION_DECLINED,
    }));
    showToast('info', 'Left off — no remotes or chargers on this quote.');
  };

  /** Ask again, against the motors as they stand now. */
  const resetMotorisationAccessories = () => {
    setForm(f => ({
      ...f,
      lineItems: withoutMaterialisedAccessories(f.lineItems || []),
      motorisationApproval: MOTORISATION_PENDING,
    }));
  };

  const addLineItem = () => {
    const newItem = EMPTY_LINE_ITEM();
    newItem.sortOrder = form.lineItems.length;
    setForm(f => ({ ...f, lineItems: [...f.lineItems, newItem] }));
    expandItem(newItem.id); // auto-expand the new item so it's ready to fill in
  };

  /**
   * Duplicate a line, in place, as the next window in its room.
   *
   * A plain copy would land under the SAME letter as its original — which the
   * quote reads as two treatments on one window, not two windows. So a normal
   * line takes the next free letter in its room ("Bed 2 A" → "Bed 2 B"), which
   * is what duplicating a window actually means. Alternatives and parts keep
   * their location: another option for window B is still window B.
   */
  const duplicateLineItem = (itemId) => {
    const copyId=uuidv4();
    expandItem(copyId);
    setForm(f => {
      const idx = f.lineItems.findIndex(li => li.id === itemId);
      if (idx < 0) return f;
      const src = f.lineItems[idx];
      const copy = { ...src, id: copyId };
      if (copy.type === 'Multiple Choice') copy.preselected = false;
      // The copy is a new window, not the one that was measured — keeping the
      // link would have two quote lines claiming the same measure-sheet item.
      copy.measureSheetLineItemId = null;
      copy.sourceMeasureSheetItemId = null;
      copy.openingId = null;

      // Only re-letter where the room already uses letters. Lettering a room
      // that does not would rename every line in it — including the "choose
      // one" options and the optional extras, which are not windows and must
      // not take window letters. Left bare, the copy simply shows as the next
      // item in the room, which is already correct.
      const { letter } = splitRoomLabel(src.location || '');
      if (letter && src.type !== 'Multiple Choice' && src.type !== 'Part') {
        const { room } = splitRoomLabel(src.location || '');
        if (room) {
          const existing = f.lineItems.map(li => ({ id: li.id, label: li.location || '' }));
          const { label, renames } = nextRoomLabel(room, existing);
          copy.location = label;
          // nextRoomLabel may need to retro-letter a bare first window: the
          // moment a room has two, neither is "the" one any more.
          if (renames.length) {
            // A plain object, not a Map: lucide-react's `Map` icon is imported
            // into this module and shadows the global, so `new Map()` here
            // constructs a React component and throws.
            const byId = Object.fromEntries(renames.map(r => [r.id, r.to]));
            f = { ...f, lineItems: f.lineItems.map(li => byId[li.id] ? { ...li, location: byId[li.id] } : li) };
          }
        }
      }

      const items = [...f.lineItems];
      items.splice(idx + 1, 0, copy);
      // Renumber so the copy sorts immediately after its original rather than
      // inheriting a duplicate sortOrder and landing wherever ties fall.
      return { ...f, lineItems: items.map((li, i) => ({ ...li, sortOrder: i })) };
    });
  };

  const removeLineItem = (itemId) => {
    setForm(f => removeQuoteAlternative(f,itemId));
  };

  const addSavedItem = (si) => {
    const newItem = {
      ...EMPTY_LINE_ITEM(),
      productTypeId: si.productTypeId || '',
      productNameSnapshot: si.productNameSnapshot || '',
      description: si.description || '',
      unitCostPrice: si.unitCostPrice !== undefined ? si.unitCostPrice : '',
      labourCost: si.labourCost || '',
      marginPercent: si.marginPercent !== undefined ? si.marginPercent : DEFAULT_MARGIN_PERCENT,
      manualSellPrice: si.manualSellPrice !== undefined ? si.manualSellPrice : '',
      customerNotes: si.notes || '',
      sortOrder: form.lineItems.length,
    };
    setForm(f => ({ ...f, lineItems: [...f.lineItems, newItem] }));
    expandItem(newItem.id);
    setShowSavedItems(false);
  };

  const addPricedItem = (pi) => {
    const sell = pi.sellPrice ?? '';
    const newItem = {
      ...EMPTY_LINE_ITEM(),
      productNameSnapshot: pi.itemName || '',
      description:         pi.description || '',
      unitCostPrice:       pi.costPrice ?? '',
      labourCost:          pi.labourCost ?? '',
      marginPercent:       pi.marginPercent ?? DEFAULT_MARGIN_PERCENT,
      pricePerSqm:         pi.pricePerSqm || null,
      manualSellPrice:     sell,
      supplier:            pi.supplier || '',
      taxable:             pi.gstApplicable !== false,
      pricedItemId:        pi.id,
      pricedItemSnapshot:  { itemName: pi.itemName, itemCode: pi.itemCode, costPrice: pi.costPrice, sellPrice: pi.sellPrice, marginPercent: pi.marginPercent },
      sortOrder:           form.lineItems.length,
    };
    setForm(f => ({ ...f, lineItems: [...f.lineItems, newItem] }));
    expandItem(newItem.id);
    setShowSavedItems(false);
    setItemLibSearch('');
  };

  const applyTemplate = (tpl) => {
    setForm(f => ({
      ...f,
      introMessage: tpl.introMessage || f.introMessage,
      termsAndConditions: tpl.termsAndConditions || f.termsAndConditions,
      depositType: tpl.depositType || f.depositType,
      depositValue: tpl.depositValue || f.depositValue,
    }));
    setQuotePanel(null);
  };

  const validate = (input=form) => {
    const form=input;
    const e = {};
    if (!form.customerId) e.customerId = 'Customer is required';
    if (!form.title.trim()) e.title = 'Quote title is required';
    if (form.lineItems.some(item => !describeLine(item, productTypes, wording) || (item.customName != null && !item.customName.trim()))) e.items = 'Name every price item or select a product.';
    if (form.lineItems.some(item => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)) e.quantity = 'Each price item needs a quantity greater than zero.';
    if (form.lineItems.some(item => item.manualSellPrice !== '' && item.manualSellPrice != null && !Number.isFinite(Number(item.manualSellPrice)))) e.price = 'Enter a valid number for each item price.';
    setErrors(e);
    if(e.customerId)setQuotePanel('details');
    return Object.keys(e).length === 0;
  };

  // ─── Measure Sheet Import logic ───────────────────────────────────────────

  // Collect all relevant measure sheets: by job > by explicit MS id > by customer
  const linkedMsAll = (() => {
    if (form.jobId) {
      const ms = getMeasureSheetByJob(form.jobId);
      return ms ? [ms] : [];
    }
    if (form.measureSheetId) {
      const ms = getMeasureSheet(form.measureSheetId);
      return ms ? [ms] : [];
    }
    if (form.customerId) {
      return getMeasureSheets()
        .filter(ms => ms.customerId === form.customerId)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return [];
  })();

  /**
   * Which measure sheet a quote line came from.
   *
   * The link back has to name a specific sheet — "open the measure sheet" that
   * opens the wrong one is worse than no link. Matched by the line's own
   * source id, falling back to the single linked sheet when there is only one.
   */
  const sheetIdForLine = (li) => {
    const srcId = li?.measureSheetLineItemId || li?.sourceMeasureSheetItemId;
    if (srcId) {
      const owner = linkedMsAll.find(ms => (ms.lineItems || []).some(x => x.id === srcId));
      if (owner) return owner.id;
    }
    return linkedMsAll.length === 1 ? linkedMsAll[0].id : null;
  };

  const msItems = linkedMsAll.flatMap(ms =>
    (ms.lineItems || []).map(li => ({ ...li, _msDate: ms.measureDate }))
  );

  // IDs of MS items already added to the quote
  const addedMsIds = new Set(
    form.lineItems
      .filter(li => li.measureSheetLineItemId)
      .map(li => li.measureSheetLineItemId)
  );

  const addSelectedFromMs = () => {
    if (msSelection.size === 0) return;
    const curtainRates = getCurtainRates();
    const fabricLib   = getPricedItems();
    const newLines = [];
    msItems.forEach(msLi => {
      if (!msSelection.has(msLi.id)) return;
      newLines.push(msItemToQuoteLine(msLi, form.lineItems.length + newLines.length, curtainRates, fabricLib));
    });
    setForm(f => ({ ...f, lineItems: [...f.lineItems, ...newLines] }));
    setMsSelection(new Set());
    if(newLines.length)expandItem(newLines[0].id);
  };

  const toggleMsItem = (id) => {
    setMsSelection(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAllMs = () => setMsSelection(new Set(msItems.map(i => i.id)));
  const deselectAllMs = () => setMsSelection(new Set());

  // ─── Core save function ───────────────────────────────────────────────────

  // doSave: saves the quote (create or update), optionally sends it.
  // Returns the saved quote object on success, null on failure.
  // Does NOT navigate — callers decide what to do after.
  const doSave = async (andSend = false,input=form,delivery) => {
    if (saveInFlight.current) return saveInFlight.current;
    if (!validate(input)) return null;
    const operation = async () => {
    const form=input;
    setSaving(true);
    try {
      let q;
      let existingQuote = getQuote(savedIdentity.current || form.id);
      if ((isEdit || savedIdentity.current) && !existingQuote) throw new Error('This quote could not be found. Reload before saving; your edits are kept on this device.');
      if(existingQuote?.deletedAt)throw new Error('This quote was removed. Your edits are kept on this device.');
      let reconciled = existingQuote ? workspaceDraft.prepareSave(existingQuote,form) : form;
      if(existingQuote && existingQuote.status!=='Draft') {
        const overrides=quoteRevisionOverrides(reconciled,uuidv4);
        const working=await prepareQuoteRevision(existingQuote.id,overrides);
        const expected=overrides.lineItems.map(line=>line.id);
        if(working.lineItems.length!==expected.length || working.lineItems.some((line,index)=>line.id!==expected[index]))throw new Error('A working draft already exists for this quote. Your edits are preserved on this device; open the working draft before replacing it.');
        reconciled={...working,...quoteEditSnapshot(reconciled),...overrides,id:working.id,quoteNumber:working.quoteNumber,revisionInfo:working.revisionInfo,status:'Draft',planSnapshot:working.planSnapshot};
        existingQuote=working;
      }
      // Stamp the customer-facing name onto every line before it is stored.
      // The public quote page has no product-type list to compose one from —
      // a customer's browser has no localStorage copy — so the name is
      // snapshotted here alongside productNameSnapshot, for the same reason.
      const saveForm = { ...reconciled, ...(existingQuote?{id:existingQuote.id,quoteNumber:existingQuote.quoteNumber,revisionInfo:existingQuote.revisionInfo}:{}), lineItems: reconciled.lineItems.map(li => ({
        ...li, displayName: describeLine(li, productTypes, wording),
      })) };
      if (saveForm.planSnapshot) saveForm.planSnapshot = retainQuotePlanLinks(saveForm.planSnapshot, saveForm.lineItems, existingQuote);
      if (existingQuote) {
        const now = new Date().toISOString();
        saveQuote({ ...saveForm, updatedAt: now });
        addQuoteActivity(existingQuote.id, 'edited', 'Quote updated', form.salesperson || 'Admin');
        q = getQuote(existingQuote.id);
      } else {
        const created = createQuote({ ...saveForm, status: 'Draft' });
        q = getQuote(created.id);
      }
      if (q) savedIdentity.current = q.id;
      if (q) {
        const entries = [];
        if (!existingQuote && !form.jobId && q.jobId) entries.push({ table: 'jobs', record: getJob(q.jobId) });
        entries.push({ table: 'quotes', record: q });
        const result = await syncNow(entries, { sequential: true });
        if (result.errors.length) throw new Error(result.errors.join('; '));
        // Online confirmation may assign a different number than the device's
        // provisional counter. Preview and email must use the confirmed identity.
        q=getQuote(q.id);
        workspaceDraft.markSaved(q); setForm(q); setSavedForm(JSON.stringify(q));
      }
      if (andSend && q) {
        // Email first, mark Sent second — deliverQuote enforces that order, so
        // a quote is never left showing "Sent" (and counting down to expiry)
        // when nothing reached the customer. A missing email address now stops
        // the send with a message instead of silently skipping it.
        try {
          const result = await deliverQuote(q, { user: form.salesperson || 'Admin', delivery });
          q = result.quote;
          sendResultRef.current = result;
        } catch (emailErr) {
          console.error('[QuoteBuilder] Quote send failed:', emailErr);
          setSaving(false);
          // Rethrown past the outer catch below so handleSaveAndSend can show
          // the real reason. The quote itself is saved — only the send failed.
          throw new SendFailed(emailErr.message, q);
        }
      }
      setSaving(false);
      return q;
    } catch (err) {
      if (err instanceof SendFailed) throw err;   // not a save failure — let it through
      console.error('Quote save error:', err);
      setErrors(previous=>({...previous,save:err.message || 'The quote could not be saved. Please try again.'}));
      setSaving(false);
      return null;
    }
    };
    saveInFlight.current=operation();
    try { return await saveInFlight.current; } finally { saveInFlight.current=null; }
  };

  // isDraft: true when creating a new quote or editing a Draft-status quote
  const isDraft = !isEdit || form.status === 'Draft';

  const handleSaveDraft = async () => {
    const q = await doSave(false);
    if (q) {
      showToast('success', isDraft ? 'Draft saved successfully.' : 'Quote updated successfully.');
      if (!isEdit || q.id!==id) navigate(`/quotes/${q.id}/edit`,{replace:true});
    } else {
      showToast('error', 'Could not save. See the message above for the reason.');
    }
  };

  const reviewDraft = async () => {
    const bottom = editorRef.current?.querySelector('.quote-toolbar')?.getBoundingClientRect().bottom || 0;
    const items = [...(editorRef.current?.querySelectorAll('[data-quote-item]') || [])];
    const item = items.find(node => node.getBoundingClientRect().top >= bottom-8)
      || items.find(node => node.getBoundingClientRect().bottom > bottom);
    const id = item?.dataset.quoteItem;
    const quote = workspaceDraft.conflict || errors.save || JSON.stringify(form) !== savedForm
      ? await doSave(false) : getQuote(form.id);
    if (quote) onReview(quote.id,id ? {id,expanded:expandedItems.has(id)} : null);
  };

  const handleSaveAndSend = async delivery => {
    let q = null;
    sendResultRef.current = false;
    try {
      q = await doSave(true, form, delivery);
    } catch (err) {
      // The quote is saved and still a Draft — nothing went to the customer,
      // so say that plainly rather than implying it might have.
      showToast('error', `Quote saved as a draft — not sent. ${err.message}`);
      setSendPreview(null);
      const savedId = err.quote?.id || form.id;
      if (savedId) setTimeout(() => navigate(`/quotes/${savedId}`), 1400);
      return;
    }
    if (q) {
      const result = sendResultRef.current;
      const warning = result?.unconfirmed || (result?.sms && result.sms.status !== 'submitted');
      showToast(warning ? 'error' : 'success', result ? quoteDeliveryNotice(result, quoteReference(q)) : 'Quote saved.');
      setSendPreview(null);
      if (warning) {
        navigate(`/quotes/${q.id}`, { state: { quoteDeliveryWarning: quoteDeliveryNotice(result, quoteReference(q)) } });
      } else {
        setTimeout(() => navigate(`/quotes/${q.id}`), 900);
      }
    } else {
      showToast('error', 'Could not save or send. Please fix errors and try again.');
    }
  };

  // Both toolbar actions open the saved quote. Send starts at confirmation;
  // Preview keeps the customer view available without opening confirmation.
  const openSendPreview = async (openDelivery = false) => {
    const savedQuote = await doSave(false);
    if (!savedQuote) {
      showToast('error', 'Could not save the quote. Preview has not opened. Please try again.');
      return;
    }
    // Preview exactly the saved version, including its snapshotted prices.
    // An unanswered suggestion is a quote going out with no handsets on it.
    // That is a legitimate choice — plenty of jobs are quoted without them —
    // but it should not be made by not noticing, so it is said out loud here,
    // where the preview underneath is about to show their absence.
    if (!isTestQuote(savedQuote) && form.motorisationApproval === MOTORISATION_PENDING) {
      const pending = maxMotorisationAccessories(form.lineItems, resolveAccessoryPresets(pricedItems));
      if (pending.length) {
        showToast('info', `Sending without ${pending.length} suggested accessory line${pending.length === 1 ? '' : 's'} — add them below the line items if they belong on this quote.`);
      }
    }
    if (openDelivery && (isTestQuote(savedQuote) || savedQuote.status !== 'Draft' || savedQuote.sentAt || savedQuote.deletedAt)) {
      showToast('error', 'Only an unsent draft can be sent from the editor.');
      return;
    }
    setSendPreview({ quote: {...savedQuote, contactEmail:user?.email || savedQuote.contactEmail}, openDelivery });
  };

  const contentRows = quoteContentRows(form);
  const attachTo=key=>{attachmentTarget.current=key;attachmentInput.current?.click();};
  const uploadContentAttachments=async files=>{
    const target=attachmentTarget.current;setUploadingAttachment(true);const added=[];
    for(const file of Array.from(files || [])){try{added.push(await uploadQuoteDoc(form.id,file));}catch(error){showToast('error',error.message);}}
    if(added.length){
      setForm(value=>({...value,...addQuoteAttachments(value,added,target)}));
      if(added.length===files.length)showToast('success','Attached to the draft. Save to keep it.');
    }
    setUploadingAttachment(false);if(attachmentInput.current)attachmentInput.current.value='';
  };
  const renderSupplement=row=>{
    const field=row.kind==='text'?'textItems':'documents';
    return <QuoteSupplementEditor row={row} onPatch={(key,value)=>set(field,(form[field] || []).map(item=>item.id===row.item.id?{...item,[key]:value}:item))} onRemove={()=>set(field,(form[field] || []).filter(item=>item.id!==row.item.id))}/>;
  };
  const wrapContent=(row,index,children)=><QuoteContentDragItem key={row.key} row={row} index={index} count={contentRows.length} onAttach={()=>attachTo(row.key)} onDragStart={key=>{draggedContent.current=key;}} onMove={direction=>setForm(value=>({...value,...moveQuoteContent(value,row.key,direction)}))}>{children}</QuoteContentDragItem>;

  const totals = computeQuoteTotals(
    form.lineItems, form.depositType, form.depositValue, form.gstRate, form.includesGST,
    // Forecast defaults before acceptance; exact saved choices afterwards.
    quoteSelectedIds(form),
    form.discountType, form.discountValue,
    // Live library prices, matching MotorisationPanel — saving snapshots
    // these onto the quote, so what is shown here is what gets stored.
    resolveAccessoryPresets(pricedItems),
    // And the ask: a suggestion nobody has accepted is worth $0 here, exactly
    // as it is worth $0 on the customer's quote.
    form.motorisationApproval
  );

  function addTextItem(){
    const item={id:uuidv4(),heading:'',body:''};pendingJump.current={attribute:'data-quote-content',id:`text:${item.id}`};setExpandedItems(value=>new Set(value));
    setForm(value=>{const next={...value,textItems:[...(value.textItems || []),item]};return {...next,...reorderQuoteContent(next,[...quoteContentRows(value).map(row=>row.key),`text:${item.id}`])};});
  }
  function jumpToQuoteItem(key){
    const row=contentRows.find(row=>row.key===key);if(!row)return;
    scrollToEditorItem(editorRef.current,row.kind==='price'?'data-quote-item':'data-quote-content',row.kind==='price'?row.entry.items[0].id:key);
  }
  const filteredCustomers = customers.filter(c =>
    searchMatchAnywhere([c.name, c.email, c.secondaryEmail, c.phone], customerSearch));

  const selectedCustomer = customers.find(c => c.id === form.customerId);
  const titlePrefix = [selectedCustomer?.name + ' — ',selectedCustomer?.name + ' – ',selectedCustomer?.name + ' | '].find(prefix=>form.title?.startsWith(prefix));
  const headerTitle = titlePrefix?form.title.slice(titlePrefix.length):form.title;

  return (
    <div ref={editorRef} data-quote-sticky-scope className="quote-builder p-3 sm:p-6 max-w-6xl mx-auto">

      {/* Preview & send — the customer's view with the send control past its end */}
      {sendPreview && (
        <SendPreviewOverlay
          quote={sendPreview.quote}
          openDelivery={sendPreview.openDelivery}
          recipient={getCustomer(sendPreview.quote.customerId)?.email || ''}
          ccContact={(() => {
            const c = getCustomer(sendPreview.quote.customerId);
            return c?.secondaryEmail
              ? { email: c.secondaryEmail }
              : null;
          })()}
          saving={saving}
          salesperson={sendPreview.quote.salesperson}
          onSend={handleSaveAndSend}
          onPublished={published=>{
            setSendPreview(null);
            showToast('success','Existing quote link updated. No email or SMS sent.');
            navigate(`/quotes/${published.id}`,{replace:true});
          }}
          onClose={() => {
            setSendPreview(null);
            if ((!isEdit || form.id!==id) && getQuote(form.id)) navigate(`/quotes/${form.id}/edit`, { replace: true });
          }}
        />
      )}

      {/* Toast notification */}
      {toast && (
        <div className={`fixed top-4 right-4 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl text-sm font-medium transition-all ${
          toast.type === 'success' ? 'bg-green-500 text-white' : 'bg-red-500 text-white'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {toast.msg}
          <button onClick={() => setToast(null)} className="ml-2 opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {workspaceDraft.conflict && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 mb-4 text-sm space-y-3">
        <p><strong>Your unsaved edits are preserved.</strong> {workspaceDraft.details?'These fields also differ in the saved quote. Choose which values to keep.':'Press Save to check your edits against the current saved quote.'}</p>
        {workspaceDraft.details && <div className="max-h-72 overflow-y-auto space-y-2">{workspaceDraft.details.conflicts.map((change,index)=><div key={index} className="rounded-lg border border-amber-200 bg-white p-2 text-xs"><p className="font-semibold">{quoteConflictLabel(change,workspaceDraft.details.mine,workspaceDraft.details.current)}</p><p className="mt-1 whitespace-pre-wrap break-words">Your edit: {quoteConflictValue(change.mine)}</p><p className="mt-1 whitespace-pre-wrap break-words">Saved: {quoteConflictValue(change.saved)}</p></div>)}</div>}
        <div className="flex flex-wrap gap-3 items-center">
          {workspaceDraft.details && <><button type="button" disabled={saving} onClick={async()=>{const recovered=workspaceDraft.resolveConflict('mine');if(recovered){const q=await doSave(false,recovered);if(q){showToast('success','Your edits are saved.');if(q.id!==id)navigate(`/quotes/${q.id}/edit`,{replace:true});}}}} className="rounded-lg bg-amber-700 px-3 py-2 font-medium text-white disabled:opacity-50">Keep my changes and save</button><button type="button" disabled={saving} onClick={()=>workspaceDraft.resolveConflict('saved')} className="underline">Use saved values for these fields</button></>}
          <button type="button" onClick={workspaceDraft.download} className="underline">Download my edits</button>
        </div>
      </div>}
      {libraryLine && <QuoteLibraryDialog line={libraryLine} productTypes={productTypes} wording={wording} onClose={() => setLibraryLine(null)} onSaved={item => { setLibraryLine(null); showToast('success', `${item.itemName} added to the Price Library.`); }}/>}
      <div data-quote-sticky-offset className={`quote-toolbar editor-toolbar ${embedded ? 'project-view-toolbar' : ''}`} aria-label="Quote tools">
        <div className="quote-editor-heading"><div className="quote-editor-identity"><strong>{selectedCustomer?.name || 'New quote'}</strong>{versionPicker || <span>{quoteReference(form) || 'New draft'} · v{quoteVersion(form).revision}</span>}<span className="quote-editor-stage">{form.status || 'Draft'}</span></div><div className="editor-toolbar-status quote-toolbar-summary"><strong aria-label={`Quote total ${fmt(totals.total)}`}>{fmt(totals.total)}</strong><span role="status">{saving ? 'Saving changes…' : workspaceDraft.conflict ? 'Resolve conflicting edits' : errors.save ? 'Save failed' : JSON.stringify(form) === savedForm ? 'Saved' : 'Unsaved changes'}</span></div></div>
        {form.title && <button type="button" className="quote-editor-title" title="Edit quote title in Quote details" onClick={()=>{setOverviewTab('Customer');setQuotePanel('details');}}>{headerTitle}</button>}
        <div className="quote-editor-controls">
        {!isTestQuote(form) && form.status === 'Draft' && !form.sentAt && !form.deletedAt &&
          <button type="button" className="editor-tool-button" disabled={quoteWorkPending} onClick={() => openSendPreview(true)}><Send size={14} aria-hidden="true"/> Send</button>}
        <button type="button" className="editor-tool-button" disabled={quoteWorkPending} onClick={() => openSendPreview()}><Eye size={14} aria-hidden="true"/> Preview</button>
        <button ref={saveButtonRef} type="button" className="editor-tool-button" disabled={quoteWorkPending} onClick={handleSaveDraft} aria-keyshortcuts="Control+S Meta+S" title="Save quote (Ctrl+S / ⌘S)"><Save size={14} aria-hidden="true"/> Save</button>
        <EditorActionMenu label="Add item" icon={Plus}>
          <button type="button" onClick={addLineItem}>Priced item</button>
          <button type="button" onClick={()=>{setShowSavedItems(true);setItemLibSearch('');}}>From item library</button>
          <button type="button" onClick={()=>{setShowMsImport(true);setQuotePanel('measurements');}}>From measure sheet</button>
          <hr/>
          <button type="button" onClick={addTextItem}>Text item</button>
          <button type="button" onClick={()=>setQuotePanel('parts')}>Parts & accessories</button>
        </EditorActionMenu>
        <button ref={attachmentButtonRef} type="button" className="editor-tool-button" disabled={quoteWorkPending} title="Attach a customer-facing file to this quote" onClick={()=>attachTo(null)}>
          {uploadingAttachment?<Loader2 size={14} className="animate-spin"/>:<Paperclip size={14}/>} {uploadingAttachment?'Attaching…':'Attach file'}
        </button>
        <EditorActionMenu label="More actions">
          {menuActions}
          <button type="button" className="quote-secondary" onClick={()=>setQuotePanel('plan')}><Map size={14}/> Plan attachment</button>
          {onReview && <button type="button" className="quote-secondary" disabled={quoteWorkPending} onClick={reviewDraft}>Staff review</button>}
          <button type="button" onClick={()=>setQuotePanel('details')}>Quote details</button>
          {form.lineItems.length > 1 && <button type="button" onClick={()=>setQuotePanel('bulk-pricing')}>Bulk pricing</button>}
          <button type="button" onClick={()=>setQuotePanel('introduction')}>Introduction message</button>
          <button type="button" onClick={()=>setQuotePanel('templates')}>Use template</button>
          {form.lineItems.some(li=>isCurtainProduct(li.productNameSnapshot)) && <button type="button" onClick={costAllCurtains}>Cost curtains</button>}
          <hr/>
          <button type="button" onClick={()=>setExpandedItems(new Set(form.lineItems.map(item=>item.id)))}>Expand all item details</button>
          <button type="button" onClick={()=>setExpandedItems(new Set())}>Collapse all item details</button>
        </EditorActionMenu>
        <EditorItemJump label="Go to quote item" items={contentRows.map(row=>({id:row.key,label:row.kind==='price'?`${row.entry.items[0].location || row.room} · ${row.entry.items[0].customName || row.entry.items[0].productNameSnapshot || 'Priced item'}`:row.item.heading || row.item.name || (row.kind==='text'?'Text item':'Attachment')}))} onJump={jumpToQuoteItem}/>

        </div>
        {versionNotice && <p className="quote-editor-notice">{versionNotice}</p>}
      </div>
      <EditorDrawer open={quotePanel==='bulk-pricing'} title="Bulk pricing" onClose={()=>setQuotePanel(null)} className="quote-builder">
        <BulkPricing items={form.lineItems} labelFor={item => describeLine(item, productTypes, wording)}
          onApply={(ids, field, value) => {
            setForm(current => ({
              ...current,
              lineItems: current.lineItems.map(item => ids.has(item.id) ? quoteLineFieldChange(item, field, value) : item),
            }));
            setQuotePanel(null);
          }} />
      </EditorDrawer>
      <EditorDrawer open={quotePanel==='details'} title="Quote details" onClose={()=>setQuotePanel(null)} onSave={handleSaveDraft} saveDisabled={quoteWorkPending} className="quote-builder">
        <div className="quote-tabs" aria-label="Quote detail sections">{['Customer','Pricing','Terms','Activity'].map(tab=><button key={tab} type="button" aria-pressed={overviewTab===tab} onClick={()=>setOverviewTab(tab)}>{tab}</button>)}</div>
        <p className="mb-4 text-xs text-slate-500">{quoteReference(form) || 'New quote'} · v{quoteVersion(form).revision} · {form.status || 'Draft'}</p>
        {overviewTab==='Customer' && <div><label className="block text-xs text-slate-500 mb-4">Quote title<input aria-label="Quote title" className="quote-field mt-1" value={form.title} onChange={e=>set('title',e.target.value)} placeholder="Title of quote"/></label>        <div><p className="text-xs font-semibold mb-3">For</p><div className="quote-overview-card"><div className="space-y-4">
              {/* Customer search */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Customer *</label>
                {selectedCustomer ? (
                  <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-800 text-sm">{selectedCustomer.name}</p>
                      <p className="text-xs text-slate-400">{selectedCustomer.phone} · {selectedCustomer.email}</p>
                    </div>
                    {!embedded && <button type="button" onClick={() => { set('customerId', ''); setCustomerSearch(''); }}
                      className="text-xs text-slate-400 hover:text-red-500">Change</button>}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      value={customerSearch}
                      onChange={e => setCustomerSearch(e.target.value)}
                      placeholder="Search customers by name, phone, or email…"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    {customerSearch && (
                      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm max-h-48 overflow-y-auto">
                        {filteredCustomers.length === 0 ? (
                          <p className="text-xs text-slate-400 p-3 text-center">No customers found</p>
                        ) : filteredCustomers.slice(0, 8).map(c => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              set('customerId', c.id);
                              if (!form.siteAddress) set('siteAddress', c.address || '');
                              setCustomerSearch('');
                            }}
                            className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-amber-50 text-left border-b border-slate-50 last:border-b-0"
                          >
                            <div className="w-7 h-7 rounded-full bg-amber-100 text-amber-700 text-xs font-bold flex items-center justify-center flex-shrink-0">
                              {c.name[0]}
                            </div>
                            <div>
                              <p className="text-sm font-medium text-slate-800">{c.name}</p>
                              <p className="text-xs text-slate-400">{c.phone}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {errors.customerId && <p className="text-xs text-red-500">{errors.customerId}</p>}
                  </div>
                )}
              </div>

              {/* Who the quote email goes to. Here rather than only on the
                  customer record because this is where someone is standing
                  when they realise a second person needs a copy, and sending
                  them off to another page to add it is how it gets skipped. */}
              {selectedCustomer && (
                <RecipientsField
                  customer={selectedCustomer}
                  onSaved={msg => showToast('success', msg)}
                  onError={msg => showToast('error', msg)}
                />
              )}

              {/* Site address */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Site Address</label>
                <AddressAutocomplete
                  value={form.siteAddress}
                  onChange={v => set('siteAddress', v)}
                  placeholder="Start typing an address…"
                />
              </div>
            </div>
          <div className="mt-4"><label className="block text-xs text-slate-500 mb-1">From</label><select aria-label="From salesperson" className="quote-field" value={form.salesperson} onChange={e => set('salesperson', e.target.value)}><option value="">Select staff member…</option>{form.salesperson && !staff.some(person => person.fullName === form.salesperson) && <option value={form.salesperson}>{form.salesperson}</option>}{staff.map(person => <option key={person.id} value={person.fullName}>{person.fullName}</option>)}</select></div></div></div>          <label className="quote-overview-card block mt-4 text-xs text-slate-500">Private note<textarea aria-label="Private note" value={form.internalNotes || ''} onChange={e => set('internalNotes', e.target.value)} placeholder="Add a private note…" rows={2} className="quote-field mt-2"/></label></div>}
            {overviewTab === 'Pricing' && <div>              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1.5">Salesperson</label>
                  <select value={form.salesperson} onChange={e => set('salesperson', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white">
                    <option value="">Select staff member…</option>
                    {staff.map(s => <option key={s.id} value={s.fullName}>{s.fullName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1.5">Expiry Date</label>
                  <input type="date" value={form.expiryDate} onChange={e => set('expiryDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                </div>
              </div>

          {/* Section 5: Deposit & GST */}
          <Section title="Deposit & Pricing Settings" icon={DollarSign} defaultOpen>
            <div className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1.5">Deposit Type</label>
                  <select value={form.depositType} onChange={e => set('depositType', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white">
                    {DEPOSIT_TYPES.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                {form.depositType !== 'None' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">
                      {form.depositType === 'Percentage' ? 'Deposit %' : 'Deposit Amount ($)'}
                    </label>
                    <input
                      type="number"
                      value={form.depositValue}
                      onChange={e => set('depositValue', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1.5">GST Rate</label>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.includesGST}
                        onChange={e => set('includesGST', e.target.checked)}
                        className="accent-amber-500"
                      />
                      Include GST ({form.gstRate}%)
                    </label>
                  </div>
                </div>
              </div>
              {/* Quote-level discount */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1.5">Overall Discount</label>
                  <select value={form.discountType || 'None'} onChange={e => {
                    set('discountType', e.target.value);
                    // The label names a specific credit. Leaving it attached to
                    // a discount that is no longer that credit would print the
                    // wrong reason on the customer's quote.
                    if (e.target.value === 'None') set('discountLabel', '');
                  }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white">
                    {['None', 'Percentage', 'Fixed Amount'].map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                {form.discountType && form.discountType !== 'None' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">
                      {form.discountType === 'Percentage' ? 'Discount %' : 'Discount Amount ($)'}
                    </label>
                    <input
                      type="number"
                      value={form.discountValue || ''}
                      onChange={e => set('discountValue', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                )}
                {form.discountType && form.discountType !== 'None' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">Shown to customer as</label>
                    <input
                      type="text"
                      value={form.discountLabel || ''}
                      placeholder="Discount"
                      onChange={e => set('discountLabel', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                )}
              </div>
              <label className="block text-xs text-slate-500">How customers see prices
                <select aria-label="How customers see prices" className="quote-field mt-1" value={form.priceDisplay || 'all'} onChange={e => set('priceDisplay', e.target.value)}>
                  <option value="all">Prices, quantities and totals</option>
                  <option value="item-totals">Item totals only</option>
                  <option value="quote-total">Quote total only</option>
                </select>
              </label>
              {/* Size visibility */}
              <div className="pt-2 border-t border-slate-100">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.showSizesToClient || false}
                    onChange={e => set('showSizesToClient', e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <p className="text-sm font-medium text-slate-700">Show dimensions to client</p>
                    <p className="text-xs text-slate-400 mt-0.5">When enabled, width × drop measurements will be visible on the customer-facing quote. Off by default — keep sizes internal.</p>
                  </div>
                </label>
              </div>
            </div>
          </Section>

</div>}
            {overviewTab === 'Activity' && <div className="space-y-3">{form.activity?.length ? [...form.activity].reverse().map((entry, i) => <div key={entry.id || i} className="text-sm border-b border-slate-100 pb-2"><p>{entry.note || entry.type}</p><p className="text-xs text-slate-400 mt-1">{entry.user}{entry.createdAt ? ` · ${new Date(entry.createdAt).toLocaleString('en-AU')}` : ''}</p></div>) : <p className="text-sm text-slate-500">No recorded activity yet.</p>}</div>}
        {overviewTab==='Terms' && <div className="space-y-4">          <Section title="To place your order & payment" icon={DollarSign} defaultOpen>
            <div className="space-y-4 text-sm text-slate-600 whitespace-pre-wrap">
              {settings.orderTerms && <p>{settings.orderTerms}</p>}
              {settings.termsOfTrade && <p>{settings.termsOfTrade}</p>}
              {(settings.paymentDetails?.bsb || settings.paymentDetails?.accountNumber) && <div><h3 className="font-semibold text-slate-800 mb-2">Direct deposit</h3><p>{settings.paymentDetails.accountName}</p><p>BSB: {settings.paymentDetails.bsb}</p><p>Account: {settings.paymentDetails.accountNumber}</p></div>}
              {settings.paymentDetails?.creditCardNote && <div><h3 className="font-semibold text-slate-800 mb-2">Credit card payment</h3><p>{settings.paymentDetails.creditCardNote}</p>{Number(settings.paymentDetails.amexSurchargePercent) > 0 && <p>Amex attracts a {settings.paymentDetails.amexSurchargePercent}% surcharge.</p>}</div>}
              {settings.termsAttachmentUrl && <a href={settings.termsAttachmentUrl} target="_blank" rel="noreferrer" className="text-amber-700 underline">{settings.termsAttachmentLabel || 'Full Terms & Conditions'}</a>}
              <p className="text-xs text-slate-400">Shared wording and payment details come from Quote defaults in Settings.</p>
            </div>
          </Section>

          {/* Section 4: Terms & Conditions */}
          <Section title="Terms & Conditions" icon={FileText} defaultOpen>
            <div className="pt-4">
              <textarea
                value={form.termsAndConditions ?? ''}
                onChange={e => set('termsAndConditions', e.target.value)}
                rows={5}
                placeholder="Enter your terms and conditions…"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
              />
            </div>
          </Section>

</div>}
      </EditorDrawer>
      <EditorDrawer open={quotePanel==='introduction'} title="Introduction message" onClose={()=>setQuotePanel(null)} onSave={handleSaveDraft} saveDisabled={quoteWorkPending} className="quote-builder">        <div className="space-y-4 mb-6">              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Introduction Message (customer-facing)</label>
                <textarea
                  value={form.introMessage ?? ''}
                  onChange={e => set('introMessage', e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
                />
              </div>

</div></EditorDrawer>
      <EditorDrawer open={quotePanel==='plan'} title="Plan attachment" onClose={()=>setQuotePanel(null)} onSave={handleSaveDraft} saveDisabled={quoteWorkPending} className="quote-builder">              <PlanAttachment
                takeoff={jobTakeoff}
                snapshot={form.planSnapshot}
                busy={planBusy}
                onAttach={attachPlan}
                onDetach={detachPlan}
                onEditMark={embedded ? entry => {
                  const itemId = entry.key?.match(/^item:([^#]+)/)?.[1];
                  const path = new URLSearchParams({section:'measurements',view:'plan',page:String(entry.pageNumber),
                    opening:itemId || '',planReturnSection:'quote',mode:'edit',quote:form.id});
                  setQuotePanel(null);
                  navigate(`/jobs/${form.jobId}?${path}`);
                } : undefined}
                onToggleSizes={(v) => set('planSnapshot', { ...form.planSnapshot, showSizes: v })}
                onRenamePage={(pageNumber, label) => setForm(value => ({
                  ...value,
                  planSnapshot: { ...value.planSnapshot, pages: value.planSnapshot.pages.map(page =>
                    page.pageNumber === pageNumber ? { ...page, label } : page) },
                }))}
              /></EditorDrawer>
      <EditorDrawer open={quotePanel==='measurements'} title="Add from measure sheet" onClose={()=>setQuotePanel(null)} className="quote-builder">          {/* Measure Sheet Import Card */}
          <Card>
            {/* Header row */}
            <div className="px-5 py-4 flex items-center justify-between">
              <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                <ClipboardList size={15} className="text-slate-400" />
                From Measure Sheet
                <span className="text-xs font-normal text-slate-400 bg-slate-100 rounded-full px-2 py-0.5">
                  {msItems.length} item{msItems.length !== 1 ? 's' : ''}
                </span>
              </h2>

            </div>

            {showMsImport && (
              <div className="border-t border-slate-100 px-5 pb-5 pt-4">
                {linkedMsAll.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-sm">
                    No measure sheet found. Select a customer or link a job to see measure sheet items.
                  </div>
                ) : msItems.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-sm">
                    The linked measure sheet has no line items.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Top row: Select All / Deselect All + count badge */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={selectAllMs}
                          className="text-xs text-amber-600 hover:text-amber-700 font-medium"
                        >
                          Select All
                        </button>
                        <span className="text-slate-300 text-xs">|</span>
                        <button
                          type="button"
                          onClick={deselectAllMs}
                          className="text-xs text-slate-500 hover:text-slate-700 font-medium"
                        >
                          Deselect All
                        </button>
                      </div>
                      {msSelection.size > 0 && (
                        <span className="text-xs font-medium bg-amber-100 text-amber-700 rounded-full px-2 py-0.5">
                          {msSelection.size} selected
                        </span>
                      )}
                    </div>

                    {/* MS items list */}
                    <div className="space-y-2">
                      {msItems.map(msLi => {
                        const isSelected = msSelection.has(msLi.id);
                        const isAdded = addedMsIds.has(msLi.id);
                        const clientDesc = genClientDesc(msLi);
                        return (
                          <div
                            key={msLi.id}
                            className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-amber-50 border-amber-200'
                                : 'bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                            onClick={() => toggleMsItem(msLi.id)}
                          >
                            {/* Checkbox */}
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleMsItem(msLi.id)}
                              onClick={e => e.stopPropagation()}
                              className="mt-0.5 accent-amber-500 flex-shrink-0"
                            />

                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                {isAdded && (
                                  <span className="text-[10px] font-semibold bg-green-100 text-green-700 rounded-full px-2 py-0.5 border border-green-200">
                                    Added
                                  </span>
                                )}
                                {msLi.location && (
                                  <span className="text-xs text-slate-500">{msLi.location}</span>
                                )}
                                <span className="text-sm font-medium text-slate-800">
                                  {msLi.productNameSnapshot || msLi.productType || '—'}
                                </span>
                                {msLi.fabricColour && (
                                  <span className="text-xs text-slate-400 italic">{msLi.fabricColour}</span>
                                )}
                                {Number(msLi.quantity) > 1 && (
                                  <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full px-2 py-0.5">
                                    ×{msLi.quantity}
                                  </span>
                                )}
                                {(msLi.widthMm || msLi.width) && (msLi.dropMm || msLi.drop) && (
                                  <span className="text-[10px] font-medium bg-amber-100 text-amber-700 rounded-full px-2 py-0.5">
                                    {msLi.widthMm || msLi.width}×{msLi.dropMm || msLi.drop}mm
                                  </span>
                                )}
                              </div>
                              {clientDesc && (
                                <p className="text-xs text-slate-400">{clientDesc}</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Bottom action bar */}
                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                      <button
                        type="button"
                        onClick={addSelectedFromMs}
                        disabled={msSelection.size === 0}
                        className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors"
                      >
                        <Plus size={14} />
                        Add {msSelection.size > 0 ? msSelection.size : ''} Selected
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

</EditorDrawer>
      <EditorDrawer open={quotePanel==='parts'} title="Parts & accessories" onClose={()=>setQuotePanel(null)} className="quote-builder">              {/* Parts & Accessories quick-add */}
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-2">
                  <Package size={12} /> Parts &amp; Accessories — quick add
                </p>
                <div className="flex flex-wrap gap-2">
                  {presetParts(pricedItems).map(p => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => addPartItem(p)}
                      className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50 text-slate-600 transition-colors"
                    >
                      <Plus size={11} /> {p.name} <span className="text-slate-400">${p.price}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => addPartItem()}
                    className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-slate-400 hover:border-slate-500 hover:text-slate-600 transition-colors"
                  >
                    <Plus size={11} /> Custom part…
                  </button>
                </div>
              </div></EditorDrawer>
      <EditorDrawer open={quotePanel==='templates'} title="Quote templates" onClose={()=>setQuotePanel(null)} className="quote-builder"><div className="space-y-2">{templates.map(tpl=><button key={tpl.id} type="button" className="quote-secondary w-full" onClick={()=>applyTemplate(tpl)}><Sparkles size={13}/>{tpl.name}</button>)}{!templates.length && <p className="text-sm text-slate-500">No saved templates yet.</p>}</div></EditorDrawer>
                  <EditorDrawer open={showSavedItems} title="Item library" onClose={()=>setShowSavedItems(false)} className="quote-builder">
                    <div className="flex flex-col">
                      <div className="px-3 py-2 border-b border-slate-100">
                        <input
                          autoFocus
                          value={itemLibSearch}
                          onChange={e => setItemLibSearch(e.target.value)}
                          placeholder="Search by SKU or name…"
                          className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-400"
                        />
                      </div>
                      <div className="space-y-1">
                        {/* Saved items section */}
                        {savedItems.filter(si => matchesItemSearch(si, itemLibSearch, ['name', 'itemCode', 'sku'])).length > 0 && (
                          <>
                            <p className="text-xs font-semibold text-slate-400 px-3 py-1.5 bg-slate-50 sticky top-0">Saved Items</p>
                            {savedItems
                              .filter(si => matchesItemSearch(si, itemLibSearch, ['name', 'itemCode', 'sku']))
                              .map(si => (
                                <button key={si.id} type="button" onClick={() => addSavedItem(si)} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-amber-50 text-left border-b border-slate-50">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium text-slate-700 truncate">{si.name}</p>
                                    <p className="text-xs text-slate-400">Sell: {si.manualSellPrice ? `$${si.manualSellPrice}` : 'calc'} · Labour: ${si.labourCost || 0}</p>
                                  </div>
                                  <Plus size={13} className="text-amber-500 flex-shrink-0"/>
                                </button>
                              ))}
                          </>
                        )}
                        {/* Priced items library section */}
                        {pricedItems.filter(pi => matchesItemSearch(pi, itemLibSearch, ['itemName', 'itemCode', 'sku', 'category', 'supplier'])).length > 0 && (
                          <>
                            <p className="text-xs font-semibold text-slate-400 px-3 py-1.5 bg-slate-50 sticky top-0">Priced Items Library</p>
                            {pricedItems
                              .filter(pi => matchesItemSearch(pi, itemLibSearch, ['itemName', 'itemCode', 'sku', 'category', 'supplier']))
                              .map(pi => (
                                <button key={pi.id} type="button" onClick={() => addPricedItem(pi)} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-amber-50 text-left border-b border-slate-50">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium text-slate-700 truncate">{pi.itemName}</p>
                                    <p className="text-xs text-slate-400">
                                      {pi.itemCode && <span className="font-mono mr-1">{pi.itemCode}</span>}
                                      {pi.sellPrice > 0 ? `$${pi.sellPrice.toFixed(2)}` : pi.marginPercent ? `${pi.marginPercent.toFixed(0)}% margin` : 'no price'}
                                    </p>
                                  </div>
                                  <Plus size={13} className="text-amber-500 flex-shrink-0"/>
                                </button>
                              ))}
                          </>
                        )}
                        {itemLibSearch && savedItems.filter(si => si.name.toLowerCase().includes(itemLibSearch.toLowerCase())).length === 0 && pricedItems.filter(pi => pi.itemName.toLowerCase().includes(itemLibSearch.toLowerCase())).length === 0 && (
                          <p className="text-xs text-slate-400 px-3 py-4 text-center">No items match "{itemLibSearch}"</p>
                        )}
                      </div>
                    </div>
                  </EditorDrawer>
      {Object.keys(errors).length > 0 && <div role="alert" className="bg-red-50 border border-red-200 p-4 text-sm text-red-700">{Object.values(errors).map((error, i) => <p key={i}>{error}</p>)}</div>}
      <div className="quote-document">
        <div className="quote-content space-y-5">
          {/* Section 3: Line Items */}
          <Card>
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap gap-3 items-center justify-between">
              <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                <Package size={15} className="text-slate-400" />
                Quote items
                <span className="text-xs font-normal text-slate-400">({form.lineItems.length} item{form.lineItems.length !== 1 ? 's' : ''})</span>
              </h2>
            </div>

            <div className="quote-items-list p-4 space-y-4">
              {/* Said once at the top as well as on each line: on a long quote
                  the unpriceable curtain is below the fold, and a quote that
                  goes out with a $0 curtain on it is the failure this exists
                  to prevent. */}
              {(() => {
                const stuck = form.lineItems
                  .filter(li => isCurtainProduct(li.productNameSnapshot))
                  .map(li => ({ li, costed: autoCostCurtainLine(li, getCurtainRates(), getPricedItems()) }))
                  .filter(x => x.costed?.blocked);
                if (!stuck.length) return null;
                return (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                    <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-600" />
                    <div className="text-xs text-amber-900">
                      <p className="font-semibold">
                        {stuck.length} curtain{stuck.length === 1 ? '' : 's'}{' '}
                        {stuck.every(x => x.costed.labourPriced)
                          ? <>need{stuck.length === 1 ? 's' : ''} a material cost.</>
                          : <>can&rsquo;t be priced yet.</>}
                      </p>
                      <p className="mt-0.5 text-amber-800">
                        {stuck.map(x => x.li.location || x.li.productNameSnapshot || 'Unnamed line').join(', ')}
                        {' — '}each says what it needs on the line below.
                      </p>
                    </div>
                  </div>
                );
              })()}
              {contentRows.length === 0 ? (
                <div className="text-center py-8">
                  <Package size={28} className="mx-auto mb-2 text-slate-300" />
                  <p className="text-sm text-slate-400">No items yet. Add a line item or import from a saved item.</p>
                </div>
              ) : (
                <Reorder.Group data-quote-room-list as="div" axis="y" values={contentRows.map(row=>row.key)} onReorder={keys=>setForm(value=>({...value,...reorderQuoteContent(value,keys,draggedContent.current)}))} className="space-y-4">
                {contentRows.map((row,index)=>{
                  if(row.kind!=='price')return wrapContent(row,index,renderSupplement(row));
                  const {room,entry}=row,entries=[entry];
                  return wrapContent(row,index,(
                  <section key={room} data-quote-room-item={room} className="space-y-3">
                    {/* Room subheading — the same one the customer sees, and
                        it stays put while the room's items scroll under it.
                        An opaque fill because the theme's own surfaces are
                        ~50% transparent, and line items reading through a
                        stuck heading is worse than no heading at all.

                        Shaped like the cards it labels, for the same reason
                        the customer's copy is: a square band running out to
                        both edges reads as a seam across the page rather than
                        something floating over it. The rim and the radius are
                        what make it look deliberate, and they do the job the
                        rule under it used to do. */}
                    {row.showRoomHeading && <StickyQuoteRoomHeading room={room} top={4} layer={19}
                      style={{ backgroundColor: 'rgb(from var(--card) r g b / 1)' }}
                      className="sticky top-1 z-10 flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-[var(--border)] shadow-sm"
                    >
                      <h4 className="text-base font-semibold text-slate-800">{room}</h4>
                      {/* Same sentence the customer's room heading shows, from
                          the same function — the editor saying "2 items" while
                          their copy said "1 to choose" was a quiet way to not
                          know what you had sent. */}
                      {(() => {
                        // Through the customer's defaults, not the raw field:
                        // the editor never holds a customer's answers, so the
                        // honest subject here is what someone opening the quote
                        // right now would land on. A room reading "2 to choose"
                        // is one where no default was set and the customer
                        // arrives at an unanswered question.
                        const st = roomDecisionStatus(
                          row.roomEntries,
                          quoteSelectedIds(form),
                        );
                        return (
                          <span className={`text-[11px] ${st.open ? 'text-amber-600' : 'text-slate-400'}`}>
                            {st.text}
                          </span>
                        );
                      })()}
                    </StickyQuoteRoomHeading>}
                    {entries.map((entry) => (
                      <div key={entry.key} className="space-y-3"><div className="flex items-start gap-2.5">
                        {/* A / B / C — the window reference, read straight out
                            of the location the same way the customer page and
                            the purchase order read it. */}
                        {entry.ref && (
                          <span className="flex-shrink-0 w-6 h-6 mt-2 rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-600 flex items-center justify-center">
                            {entry.ref}
                          </span>
                        )}
                        <div className="flex-1 min-w-0 space-y-2.5">
                          {entries.length > 1 && <div className="flex justify-end gap-1">
                          </div>}
                          {entry.blocks.map(block => (
                            <div key={block.key} className="space-y-1.5">
                              {block.eyebrow && (
                                <div className="flex items-center gap-2">
                                  <span className={`block w-3.5 h-0.5 flex-shrink-0 ${block.kind === 'choice' ? 'bg-purple-400' : 'bg-amber-400'}`} />
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    {block.eyebrow}
                                    {block.kind === 'choice' && block.required && ' · required'}
                                  </span>
                                </div>
                              )}
                              <div className={block.kind === 'choice'
                                ? 'space-y-2 rounded-xl border border-purple-100 bg-purple-50/40 p-2.5'
                                : 'space-y-2'}>
                                {block.items.map(item => (
                                  <LineItemCard
                                    key={item.id}
                                    item={item}
                                    lineItems={form.lineItems}
                                    productTypes={productTypes}
                                    wording={wording}
                                    onChange={setLineItem}
                                    onOptionChange={setQuoteOption}
                                    onRemove={removeLineItem}
                                    onDuplicate={duplicateLineItem}
                                    onSaveToLibrary={setLibraryLine}
                                    measureSheetId={sheetIdForLine(item)}
                                    navigate={navigate}
                                    canRemove={form.lineItems.length > 0}
                                    isExpanded={expandedItems.has(item.id)}
                                    onToggle={() => toggleItem(item.id)}
                                    inBlock={!!block.eyebrow}
                                  />
                                ))}
                                {block.kind === 'choice' && block.items.length > 1 && (
                                  <CustomerReadsPanel items={block.items} />
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      </div>
                    ))}
                  </section>
                  ));
                })}
                </Reorder.Group>
              )}

              <input ref={attachmentInput} type="file" multiple accept={ACCEPT_ATTR} className="hidden" onChange={event=>uploadContentAttachments(event.target.files)}/>

              {/* Motorisation accessories — suggested, added only when asked */}
              <MotorisationPanel
                lineItems={form.lineItems}
                selectedIds={form.selectedLineItemIds || []}
                pricedItems={pricedItems}
                approval={form.motorisationApproval}
                onAdd={addMotorisationAccessories}
                onDecline={declineMotorisationAccessories}
                onReset={resetMotorisationAccessories}
              />


            </div>
          </Card>

          <Card className="p-5 mt-6 ml-auto max-w-md">
            <h2 className="font-semibold text-slate-800 text-sm mb-4">Quote Summary</h2>

            {/* Item type breakdown — only the types that count toward the total
                below (Required + Part), so the figures reconcile. Optional /
                Multiple-Choice add-ons aren't in the total and are shown in the
                line-item list instead. */}
            <div className="space-y-1.5 mb-4">
              {['Required', 'Part'].map(type => {
                const count = form.lineItems.filter(li => li.type === type).length;
                if (count === 0) return null;
                const typeTotal = form.lineItems
                  .filter(li => li.type === type)
                  .reduce((s, li) => {
                    const { lineTotal } = linePricing(li);
                    return s + lineTotal;
                  }, 0);
                return (
                  <div key={type} className="flex justify-between text-xs text-slate-500">
                    <span>{count}× {type}</span>
                    <span>{fmt(typeTotal)}</span>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-2">
              {totals.discount > 0 && (
                <div className="flex justify-between text-sm text-slate-500">
                  <span>Subtotal</span>
                  <span>{fmt(totals.grossSubtotal)}</span>
                </div>
              )}
              {totals.discount > 0 && (
                <div className="flex justify-between text-sm text-amber-700">
                  <span>Discount {form.discountType === 'Percentage' ? `(${form.discountValue}%)` : ''}</span>
                  <span>− {fmt(totals.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm text-slate-600">
                <span>Subtotal (excl. GST)</span>
                <span>{fmt(totals.subtotal)}</span>
              </div>
              {form.includesGST && (
                <div className="flex justify-between text-sm text-slate-600">
                  <span>GST ({form.gstRate}%)</span>
                  <span>{fmt(totals.gst)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                <span>Total</span>
                <span>{fmt(totals.total)}</span>
              </div>
              {/* Margin — internal only; never rendered on the customer's copy. */}
              {totals.margin !== null ? (
                <div className="flex justify-between text-sm font-medium text-emerald-700 mt-1 pt-2 border-t border-dashed border-slate-200">
                  <span className="flex items-center gap-1.5">Margin <span className="text-[10px] font-normal text-slate-400 uppercase tracking-wide">internal</span></span>
                  <span>{fmt(totals.margin)}{totals.marginPercent !== null ? ` · ${Math.round(totals.marginPercent)}%` : ''}</span>
                </div>
              ) : (
                <div className="flex justify-between text-xs text-slate-400 mt-1 pt-2 border-t border-dashed border-slate-200">
                  <span>Margin</span>
                  <span>no cost data</span>
                </div>
              )}
              {totals.deposit > 0 && (
                <div className="flex justify-between text-sm text-amber-700 font-semibold bg-amber-50 rounded-lg px-3 py-2 mt-1">
                  <span>Deposit ({form.depositType === 'Percentage' ? `${form.depositValue}%` : 'Fixed'})</span>
                  <span>{fmt(totals.deposit)}</span>
                </div>
              )}
            </div>

          </Card>

        </div>
      </div>
    </div>
  );
}
