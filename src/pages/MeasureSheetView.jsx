import PrintView from '../components/MeasureSheetPrint';
import { printMeasureSheet } from '../lib/printMeasureSheet';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { Edit3, User, Briefcase, ClipboardList, Phone, Mail, MapPin, Trash2, AlertTriangle, Printer, Plus, Link, Maximize2, X, Copy, FileDown, StickyNote, History, Ruler } from 'lucide-react';
import useFullscreenPane from '../hooks/useFullscreenPane';
import { getMeasureSheet, getCustomer, getJob, getJobs, getQuotes, deleteMeasureSheet, saveMeasureSheet, duplicateMeasureSheet, createJobFromMeasureSheet, getPurchaseOrdersBySheet, getTakeoffByJob } from '../store/data';
import { exportMeasureSheetToBuz, isRollerBlindItem } from '../lib/buzExport';
import { toast } from '../components/ToastContainer';
import Card from '../components/Card';
import CollapsibleSection from '../components/CollapsibleSection';
import useCollapsedSections from '../hooks/useCollapsedSections';
import NotesFeed from '../components/NotesFeed';
import LinePhotos from '../components/LinePhotos';
import StatusBadge from '../components/StatusBadge';
import PoHistoryList from '../components/PoHistoryList';
import { isCurtainLine } from '../lib/poDocument';

// Date + time, matching the app's 'd MMM yyyy' convention plus a 12h clock.
const fmtDateTime = (dateStr) => {
  try { return format(parseISO(dateStr), 'd MMM yyyy, h:mm a'); } catch { return ''; }
};

export default function MeasureSheetView() {
  const collapse = useCollapsedSections('measuresheet');
  useDataRefresh();
  const { id } = useParams();
  const navigate = useNavigate();
  const [showDelete,   setShowDelete]   = useState(false);
  const [linkJobId,    setLinkJobId]    = useState('');
  const [showJobPanel, setShowJobPanel] = useState(false);
  const [tableFull,    setTableFull]    = useState(false);
  // Real fullscreen: 100dvh, safe-area insets, page behind it locked.
  useFullscreenPane(tableFull);
  const sheet    = getMeasureSheet(id);
  const customer = sheet ? getCustomer(sheet.customerId) : null;
  const job      = sheet?.jobId ? getJob(sheet.jobId) : null; // read directly
  const takeoff = sheet?.jobId ? getTakeoffByJob(sheet.jobId) : null;
  const quotes   = getQuotes();
  const isLinked = quotes.some(q => q.measureSheetId === id) || Boolean(sheet?.jobId);
  const purchaseOrders = getPurchaseOrdersBySheet(id);

  const customerJobs = sheet?.customerId
    ? getJobs().filter(j => j.customerId === sheet.customerId && j.id !== sheet.jobId)
    : [];

  const handleCreateJob = () => {
    if (!sheet || !customer) return;
    const newJob = createJobFromMeasureSheet(sheet, customer);
    saveMeasureSheet({ ...sheet, jobId: newJob.id, status: 'Submitted' });
    setShowJobPanel(false);
    window.dispatchEvent(new CustomEvent('lusso:data-changed'));
  };

  const handleLinkJob = () => {
    if (!linkJobId || !sheet) return;
    saveMeasureSheet({ ...sheet, jobId: linkJobId, status: 'Submitted' });
    setLinkJobId('');
    setShowJobPanel(false);
    window.dispatchEvent(new CustomEvent('lusso:data-changed'));
  };

  const handlePrint = () => printMeasureSheet(document.querySelector('.print-only'));

  const handleDelete = () => {
    deleteMeasureSheet(id);
    navigate('/measure-sheets');
  };

  // Arriving with ?print=1 means the Print action was chosen from the job page,
  // where this page's print markup does not exist. Fire once the sheet has
  // loaded, then strip the param so a refresh or a back-button return does not
  // throw the print dialog up again.
  useEffect(() => {
    if (!sheet) return;
    if (new URLSearchParams(window.location.search).get('print') !== '1') return;
    const t = setTimeout(() => {
      handlePrint();
      navigate(`/measure-sheets/${id}`, { replace: true });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  const handleDuplicate = () => {
    const dupe = duplicateMeasureSheet(id);
    if (!dupe) return;
    toast('Measure sheet duplicated — opening the copy to edit.');
    navigate(`/measure-sheets/${dupe.id}/edit`);
  };

  const handleBuzExport = () => {
    try {
      // Every unresolved fabric leaves a blank INVENTORY CODE, and BUZ rejects
      // the whole order over a single blank — so exportMeasureSheetToBuz throws
      // rather than handing back a file that cannot import. Nothing to warn
      // about here: either every line has a code, or there is no file.
      const { count } = exportMeasureSheetToBuz(sheet, job);
      toast(`Exported ${count} roller blind${count === 1 ? '' : 's'} to BUZ.`);
    } catch (err) {
      toast(err.message || 'Could not export to BUZ.', 'error');
    }
  };

  const hasRollerBlinds = (sheet?.lineItems || []).some(isRollerBlindItem);

  if (!sheet) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-500">Measure sheet not found.</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">

      {/* Print-only installer document — hidden on screen, shown on print */}
      <PrintView sheet={sheet} customer={customer} job={job} />

      {/* Screen-only content — hidden on print */}
      <div className="screen-only">

      {/* Back */}

      {/* Header */}
      <Card className="p-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-xl font-bold text-slate-900">{customer?.name || 'Measure Sheet'}</h1>
              <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${sheet.status === 'Submitted' ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
                {sheet.status}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
              {customer?.phone && <span className="flex items-center gap-1.5"><Phone size={12} />{customer.phone}</span>}
              {customer?.email && <span className="flex items-center gap-1.5"><Mail size={12} />{customer.email}</span>}
              {sheet.siteAddress && <span className="flex items-center gap-1.5"><MapPin size={12} />{sheet.siteAddress}</span>}
            </div>
            <div className="flex flex-wrap gap-3 mt-3 text-xs text-slate-400">
              {sheet.measurer && <span>👤 {sheet.measurer}</span>}
              {sheet.measureDate && <span>📅 {format(parseISO(sheet.measureDate), 'd MMM yyyy')}</span>}
              {(sheet.createdAt || sheet.updatedAt) && <span>Created {fmtDateTime(sheet.createdAt || sheet.updatedAt)}</span>}
              {(sheet.updatedAt || sheet.createdAt) && <span>· Last edited {fmtDateTime(sheet.updatedAt || sheet.createdAt)}</span>}
            </div>
          </div>
          <div className="flex gap-2 flex-shrink-0 flex-wrap">
            {job && (
              <button onClick={() => navigate(`/jobs/${job.id}`)}
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
                <Briefcase size={13} /> View Job
              </button>
            )}
            {takeoff?.filePath && <button onClick={()=>navigate(`/jobs/${sheet.jobId}/takeoff`)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50"><Ruler size={13} /> View / edit takeoff</button>}
            {sheet.jobId && <button onClick={()=>navigate(`/measure-sheets/${id}/openings`)} className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white">Openings & specs</button>}
            <button onClick={() => navigate(`/measure-sheets/${id}/edit`)}
              className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
              <Edit3 size={13} /> Edit
            </button>
            {sheet.lineItems?.some(isCurtainLine) && (
              <button onClick={() => navigate(`/measure-sheets/${id}/purchase-order`)}
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 no-print">
                <ClipboardList size={13} /> Generate Purchase Order
              </button>
            )}
            {hasRollerBlinds && (
              <button onClick={handleBuzExport} title="Download roller blinds as a BUZ import file"
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 no-print">
                <FileDown size={13} /> Export to BUZ
              </button>
            )}
            <button onClick={handlePrint}
              className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors no-print">
              <Printer size={13} /> Print
            </button>
            <button onClick={handleDuplicate}
              className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors no-print">
              <Copy size={13} /> Duplicate
            </button>
            <button onClick={() => setShowDelete(true)}
              className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 transition-colors no-print">
              <Trash2 size={13} /> Delete
            </button>
          </div>
        </div>
      </Card>

      {/* ── No job linked — create or link ───────────────────────────────── */}
      {!job && (
        <Card className="p-4">
          {!showJobPanel ? (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center flex-shrink-0">
                <Briefcase size={16} className="text-amber-500" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800">No job linked</p>
                <p className="text-xs text-slate-400 mt-0.5">Create a new job or link to an existing one</p>
              </div>
              <button
                onClick={() => setShowJobPanel(true)}
                className="flex items-center gap-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-white px-3 py-2 rounded-lg transition-colors flex-shrink-0"
              >
                <Plus size={13} /> Link Job
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-800">Link to a Job</p>
                <button onClick={() => setShowJobPanel(false)} className="text-xs text-slate-400 hover:text-slate-600">Cancel</button>
              </div>

              {/* Create new job */}
              <button
                onClick={handleCreateJob}
                className="w-full flex items-center gap-3 px-4 py-3 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl text-left transition-colors"
              >
                <div className="w-8 h-8 rounded-lg bg-amber-200 flex items-center justify-center flex-shrink-0">
                  <Plus size={14} className="text-amber-700" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-amber-800">Create new job from this sheet</p>
                  <p className="text-xs text-amber-600">Creates a job in "Measured" status and links it here</p>
                </div>
              </button>

              {/* Link to existing job */}
              {customerJobs.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500">— or link to an existing job —</p>
                  <div className="flex gap-2">
                    <select
                      value={linkJobId}
                      onChange={e => setLinkJobId(e.target.value)}
                      className="flex-1 border border-slate-200 rounded-lg text-sm px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      <option value="">Select a job…</option>
                      {customerJobs.map(j => (
                        <option key={j.id} value={j.id}>{j.jobNumber} ({j.status})</option>
                      ))}
                    </select>
                    <button
                      onClick={handleLinkJob}
                      disabled={!linkJobId}
                      className="flex items-center gap-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white px-4 py-2 rounded-lg transition-colors flex-shrink-0"
                    >
                      <Link size={12} /> Link
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Line items — full width so every column is visible */}
        <Card className="lg:col-span-3 min-w-0 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
              <ClipboardList size={15} /> Product / Opening Details ({sheet.lineItems.length} item{sheet.lineItems.length !== 1 ? 's' : ''})
            </h2>
            <button
              onClick={() => setTableFull(true)}
              className="flex-shrink-0 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1.5 transition-colors"
              title="Fullscreen — best viewed in landscape"
            >
              <Maximize2 size={13} /> Fullscreen
            </button>
          </div>
          <MeasureItemsTable items={sheet.lineItems} sheetId={sheet.id} />
        </Card>

        {/* Purchase orders placed off this sheet */}
        {purchaseOrders.length > 0 && (
          <CollapsibleSection
          className=""
          bodyClass=""
          id="purchaseorders" collapse={collapse} icon={History} title="Purchase Orders" count={purchaseOrders.length} hint="What was ordered, and exactly what the supplier was sent."
        >
            <PoHistoryList orders={purchaseOrders} />
          </CollapsibleSection>
        )}

        {/* Customer */}
        <CollapsibleSection
          className=""
          bodyClass=""
          id="customer" collapse={collapse} icon={User} title="Customer"
        >
          <div className="p-5 space-y-2 text-sm">
            <p className="font-semibold text-slate-800">{customer?.name}</p>
            {customer?.phone && <p className="text-slate-500 flex items-center gap-1.5"><Phone size={12} />{customer.phone}</p>}
            {customer?.email && <p className="text-slate-500 flex items-center gap-1.5"><Mail size={12} />{customer.email}</p>}
            {(sheet.siteAddress || customer?.address) && (
              <p className="text-slate-500 flex items-center gap-1.5"><MapPin size={12} />{sheet.siteAddress || customer.address}</p>
            )}
            {customer?.preferredContact && (
              <p className="text-xs text-slate-400 mt-1">Preferred: {customer.preferredContact}</p>
            )}
          </div>
        </CollapsibleSection>

        {/* Job */}
        <CollapsibleSection
          className=""
          bodyClass=""
          id="job" collapse={collapse} icon={Briefcase} title="Job"
        >
          <div className="p-5 space-y-2 text-sm">
            {job ? (
              <>
                <p className="text-slate-500 text-xs">{job.jobNumber}</p>
                <StatusBadge status={job.status} />
                <button onClick={() => navigate(`/jobs/${job.id}`)} className="text-xs text-amber-600 hover:underline">View job →</button>
              </>
            ) : (
              <p className="text-slate-400 text-xs">Not linked to a job yet.</p>
            )}
          </div>
        </CollapsibleSection>

        {/* Site notes */}
        {(sheet.accessInstructions || sheet.parkingNotes || sheet.siteConditionNotes) && (
          <CollapsibleSection
          className=""
          bodyClass=""
          id="sitenotes" collapse={collapse} icon={MapPin} title="Site Notes"
        >
            <div className="p-5 space-y-3 text-sm">
              {sheet.accessInstructions && (
                <div><dt className="text-xs text-slate-400 mb-1">Access</dt><dd className="text-slate-700">{sheet.accessInstructions}</dd></div>
              )}
              {sheet.parkingNotes && (
                <div><dt className="text-xs text-slate-400 mb-1">Parking</dt><dd className="text-slate-700">{sheet.parkingNotes}</dd></div>
              )}
              {sheet.siteConditionNotes && (
                <div><dt className="text-xs text-slate-400 mb-1">Site Condition</dt><dd className="text-slate-700">{sheet.siteConditionNotes}</dd></div>
              )}
            </div>
          </CollapsibleSection>
        )}

        {/* Notes captured on this sheet — what was written on site, readable
            (and addable) back in the office without opening the job. */}
        <div className="no-print">
          <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2 mb-3 px-1">
            <StickyNote size={15} /> Notes & to-dos
          </h2>
          <NotesFeed
            measureSheetId={sheet.id}
            jobId={sheet.jobId || null}
            customerId={sheet.customerId || null}
            heading="On this sheet"
          />
        </div>

        {/* Internal notes */}
        {sheet.internalNotes && (
          <CollapsibleSection
          className=""
          bodyClass=""
          id="internalnotes" collapse={collapse} title="Internal Notes"
        >
            <div className="p-5">
              <p className="text-sm text-slate-600 whitespace-pre-wrap">{sheet.internalNotes}</p>
            </div>
          </CollapsibleSection>
        )}
      </div>

      </div>{/* end screen-only */}

      {/* Fullscreen schedule — best in landscape; fills the viewport for wide sheets */}
      {tableFull && (
        <div className="fullscreen-pane fixed inset-0 z-50 bg-white flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 flex-shrink-0">
            <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2 min-w-0">
              <ClipboardList size={15} className="flex-shrink-0" />
              <span className="truncate">Product / Opening Details ({sheet.lineItems.length} item{sheet.lineItems.length !== 1 ? 's' : ''})</span>
            </h2>
            <button
              onClick={() => setTableFull(false)}
              className="flex-shrink-0 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-lg px-3 py-1.5 transition-colors"
            >
              <X size={15} /> Done
            </button>
          </div>
          {/* The table owns the scrolling — nesting its horizontal scroller
              inside a second `overflow-auto` here is what used to make a
              sideways swipe land in the wrong box and killed sticky columns. */}
          <MeasureItemsTable items={sheet.lineItems} sheetId={sheet.id} fill />
        </div>
      )}

      {/* Delete confirmation modal */}
      {showDelete && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Trash2 size={18} className="text-red-500" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Delete this measure sheet?</h3>
                <p className="text-sm text-slate-500 mt-1">
                  Are you sure you want to delete this measure sheet? This action cannot be undone.
                </p>
                {isLinked && (
                  <div className="mt-3 flex items-start gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2">
                    <AlertTriangle size={14} className="text-yellow-600 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-yellow-700">
                      This measure sheet is linked to quotes, jobs, or installations. Deleting may affect historical records.
                    </p>
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-3 pt-1">
              <button onClick={() => setShowDelete(false)}
                className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl transition-colors">
                Cancel
              </button>
              <button onClick={handleDelete}
                className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors">
                Delete Measure Sheet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Full measure-sheet schedule. Every field is its own column (spec columns
// only appear when at least one item has a value), so all data is visible
// without expanding rows.
//
// Wide sheets scroll sideways, so the header row and the `#` + Location columns
// are sticky: reading a drop out of the far-right column is useless if you've
// lost which room and which column you're looking at. That needs ONE scroll
// container owning both axes (`.ms-scroll`) — nesting a horizontal scroller
// inside a vertical one makes sticky impossible and the swipe unpredictable.
// `fill` = take the height we're given (fullscreen pane) rather than cap it.
function MeasureItemsTable({ items = [], sheetId = null, fill = false }) {
  if (!items.length) {
    return <p className="px-5 py-8 text-center text-sm text-slate-400">No items on this sheet.</p>;
  }

  // Always-present base columns.
  const baseCols = [
    { header: '#',        align: 'text-left',   tone: 'text-slate-400',            cell: (it, i) => i + 1 },
    { header: 'Location', align: 'text-left',   tone: 'font-medium text-slate-800', cell: it => it.location },
    { header: 'Product',  align: 'text-left',   tone: 'text-slate-600',            cell: it => it.productNameSnapshot || it.productType },
    { header: 'W',        align: 'text-right',  tone: 'text-slate-600', mono: true, cell: it => it.widthMm || it.width },
    { header: 'D',        align: 'text-right',  tone: 'text-slate-600', mono: true, cell: it => it.dropMm || it.drop },
    { header: 'Qty',      align: 'text-center', tone: 'text-slate-600',            cell: it => it.quantity || 1 },
  ];

  // Spec columns — included only when some item populates them.
  const specCols = [
    { header: 'Fabric',             cell: it => it.fabricColour },
    { header: 'Control',            cell: it => it.control },
    { header: 'Return',             cell: it => it.returnSide || it.controlSide },
    { header: 'Motor Side',         cell: it => it.motorSide },
    { header: 'Fixing',             cell: it => it.fixing || it.mountType },
    { header: 'Heading',            cell: it => it.heading },
    { header: 'Hem',                cell: it => it.hem },
    { header: 'Track Colour',       cell: it => it.trackColour || it.trackBaseBarColour },
    { header: 'Bottom Rail Colour', cell: it => it.baseBarColour },
    { header: 'Operation Type',     cell: it => it.trackType },
    { header: 'Bottom Rail Type',   cell: it => it.baseBarType },
    { header: 'Chain Colour',       cell: it => it.chainColour },
    { header: 'Lining',             cell: it => it.attachedLining ? (it.liningFabricColour ? `Yes — ${it.liningFabricColour}` : 'Yes') : null },
    { header: 'Notes', wrap: true,  cell: it => [it.notes || it.installationNotes, it.additionalNotes].filter(Boolean).join(' · ') },
    // Screen only: signed image URLs are short-lived and a printed sheet full of
    // photos is nobody's friend at the workroom printer.
    { header: 'Photos', cell: it => (it.photoPaths?.length
        ? <div className="no-print"><LinePhotos sheetId={sheetId} item={it} label={null} /></div>
        : null) },
  ].map(c => ({ align: 'text-left', tone: 'text-slate-600', ...c }))
   .filter(c => items.some(it => { const v = c.cell(it); return v != null && v !== ''; }));

  const cols = [...baseCols, ...specCols];

  // Columns 0 and 1 are `#` and Location — the pinned pair. NUM_W has to be a
  // width the `#` column can ACTUALLY render at: Location is pinned at
  // `left: NUM_W`, so if padding forces the row-number cell wider than that,
  // Location parks on top of it and eats the line number. Hence the narrow
  // padding override on column 0 below.
  const NUM_W = 36;
  const LOC_W = 140;
  const pinStyle = (ci) =>
    ci === 0 ? { left: 0, width: NUM_W, minWidth: NUM_W }
    : ci === 1 ? { left: NUM_W, width: LOC_W, minWidth: LOC_W }
    : undefined;

  return (
    <div className={`ms-scroll ${fill ? 'flex-1 min-h-0' : 'max-h-[70vh]'} print:overflow-visible print:max-h-none`}>
      <table className="lusso-table-rows border-separate border-spacing-0 min-w-full text-xs">
        <thead>
          <tr>
            {cols.map((c, ci) => (
              <th key={ci} style={pinStyle(ci)}
                className={`sticky top-0 bg-slate-50 border-b border-slate-200 ${
                  ci === 0 ? 'px-1 text-center' : 'px-3'
                } py-2.5 font-medium text-slate-500 whitespace-nowrap ${c.align} ${
                  ci < 2 ? 'sticky z-30 overflow-hidden text-ellipsis' : 'z-20'
                } ${ci === 1 ? 'ms-pin-edge' : ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <tr key={item.id || i} className="group">
              {cols.map((c, ci) => {
                const v = c.cell(item, i);
                const display = (v === null || v === undefined || v === '') ? '—' : v;
                // Pinned cells have to be opaque or the row slides visibly
                // underneath them as you scroll sideways.
                const pinned = ci < 2;
                return (
                  <td
                    key={ci}
                    style={pinStyle(ci)}
                    className={`relative ${ci === 0 ? 'px-1 text-center' : 'px-3'} py-2.5 align-top border-b border-slate-100 ${c.align} ${c.tone} ${
                      c.mono ? 'font-mono' : ''
                    } ${c.wrap ? 'whitespace-pre-wrap min-w-[180px] max-w-[280px]' : 'whitespace-nowrap'} ${
                      // A long room name must stop at the pinned edge, not run
                      // out over the columns scrolling underneath it.
                      pinned ? 'sticky z-10 bg-white overflow-hidden text-ellipsis' : 'group-hover:bg-slate-50'
                    } ${ci === 1 ? 'ms-pin-edge' : ''}`}
                  >
                    {display}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
