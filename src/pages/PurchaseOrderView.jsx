import {RecordToolbar,RecordMore} from '../components/RecordToolbar';
import { useOwnBackControl } from '../contexts/BackNavigationContext';
import {useProjectWorkspace,useProjectNavigate} from '../contexts/ProjectWorkspaceContext';
import {useProjectParams} from '../contexts/ProjectWorkspaceContext';
/**
 * A purchase order as it went out.
 *
 * This reads the stored snapshot and nothing else — not the measure sheet it
 * came from. That is the whole point: the sheet keeps changing, and the answer
 * to "what was on the PO we sent?" must not change with it.
 */
import { useState } from 'react';
import {Link} from 'react-router-dom';
import { useGoBack } from '../lib/navTrail';
import { format, parseISO } from 'date-fns';
import {
  FileText, Printer, Download, Pencil, Trash2, ArrowLeft, Loader,
} from 'lucide-react';
import { getPurchaseOrder, deletePurchaseOrder, getCustomer, getJob, getMeasureSheet } from '../store/data';
import { orderStatusLabel, downloadPoPdf, exportPoXlsx, printPoNode } from '../lib/poDocument';
import { toast } from '../components/ToastContainer';
import Card from '../components/Card';
import PoPreview from '../components/PoPreview';

const when = (iso) => {
  if (!iso) return '';
  try { return format(parseISO(iso), 'd MMM yyyy, h:mma'); } catch { return ''; }
};

export default function PurchaseOrderView({ active = true }) {
  const { id } = useProjectParams();
  const navigate = useProjectNavigate();
  const legacyGoBack=useGoBack('/purchase-orders');
  const workspace=useProjectWorkspace();
  const goBack=()=>workspace?navigate(`/jobs/${workspace.jobId}?section=delivery&order=`):legacyGoBack();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const po = getPurchaseOrder(id);
  useOwnBackControl(active ? 'all' : null);
  if (!po) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <p className="mt-6 text-slate-500">Purchase order not found.</p>
        <Link to="/measure-sheets" className="text-sm font-medium text-amber-600 hover:underline">Back to measure sheets</Link>
      </div>
    );
  }

  // A draft has never been issued, so it has no `snapshot` yet — show the work
  // in progress rather than an empty document.
  const snap = po.snapshot || po.draftSnapshot || {};
  const job = po.jobId ? getJob(po.jobId) : null;
  const customer = po.customerId ? getCustomer(po.customerId) : null;
  // The sheet can be gone (deleted, or never synced to this device) — the PO
  // still reads fine, it just can't be re-opened for editing.
  const sheet = po.measureSheetId ? getMeasureSheet(po.measureSheetId) : null;

  const handleDownload = async () => {
    setBusy(true);
    try { await downloadPoPdf(snap); }
    catch (e) { console.error('[PO] PDF download failed', e); toast('Could not generate the PDF.', 'error'); }
    finally { setBusy(false); }
  };

  const handleDelete = () => {
    deletePurchaseOrder(po.id);
    toast(`${po.poNumber || 'Purchase order'} removed from the history.`, 'info');
    navigate(sheet ? `/measure-sheets/${po.measureSheetId}` : '/measure-sheets');
  };

  const isDraft = po.status === 'draft';

  return (
    <div className="p-3 sm:p-5 w-full space-y-4">
      <button type="button" onClick={goBack} className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 no-print">
        <ArrowLeft size={14}/> {workspace ? 'Back to supplier orders' : 'Back'}
      </button>
      <RecordToolbar
        heading={<h1 className="record-toolbar-heading"><FileText size={17} aria-hidden="true"/>{po.poNumber || 'Purchase order'}</h1>}
        meta={<>
          <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 font-semibold">{orderStatusLabel[po.status] || 'Issued'}{(po.revision || 1)>1 && ` · rev ${po.revision}`}</span>
          <span>{[snap.customerName || po.customerName,po.jobNumber].filter(Boolean).join(' · ')}</span>
          {po.sentAt && <span>Sent {when(po.sentAt)}</span>}
          {isDraft && (po.updatedAt || po.createdAt) && <span>Saved {when(po.updatedAt || po.createdAt)}</span>}
        </>}
        actions={<>
          {sheet && <button type="button" onClick={()=>navigate(`/measure-sheets/${po.measureSheetId}/purchase-order?po=${po.id}`)} className="editor-tool-button editor-tool-primary"><Pencil size={15}/> {isDraft?'Edit draft':'Edit & re-issue'}</button>}
          <button type="button" onClick={handleDownload} disabled={busy} className="editor-tool-button">{busy?<Loader size={15} className="animate-spin"/>:<Download size={15}/>} PDF</button>
          <button type="button" onClick={()=>printPoNode('po-history-print')} className="editor-tool-button"><Printer size={15}/> Print</button>
          <RecordMore>
            <button type="button" onClick={()=>exportPoXlsx(snap)}><Download size={15}/> Export XLSX</button>
            {job && <button type="button" onClick={()=>navigate(`/jobs/${job.id}`)}>View project</button>}
            {sheet && <button type="button" onClick={()=>navigate(`/measure-sheets/${po.measureSheetId}`)}>View measure sheet</button>}
            {customer && <button type="button" onClick={()=>navigate(`/customers/${customer.id}`)}>View customer</button>}
            <button type="button" className="record-danger" onClick={()=>setConfirmDelete(true)}><Trash2 size={15}/> Remove from history</button>
          </RecordMore>
        </>}
      >
        <details className="mt-1.5 text-xs text-slate-500 no-print">
          <summary className="cursor-pointer w-fit">Order details</summary>
          <div className="flex flex-wrap gap-x-4 gap-y-2 mt-2">
            {po.recipient && <span className="break-all">Recipient: {po.recipient}</span>}
            {po.createdAt && <span>Created {when(po.createdAt)}{po.createdBy ? ` by ${po.createdBy}` : ''}</span>}
            {!isDraft && po.updatedAt && po.updatedAt!==po.createdAt && <span>Last updated {when(po.updatedAt)}</span>}
            {(po.itemCount ?? snap.rows?.length) != null && <span>{po.itemCount ?? snap.rows.length} curtain line(s)</span>}
          </div>
          <p className="mt-1">{isDraft?'This draft has not been issued.':'This is the copy as issued. Changes to the measure sheet do not change this copy.'}</p>
        </details>
      </RecordToolbar>

      {/* The document that went out */}
      <Card>
        <PoPreview snapshot={snap} id="po-history-print" />
      </Card>

      {/* The covering email, as sent */}
      {(po.message || po.subject) && (
        <Card>
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-800 text-sm">{isDraft?'Draft supplier message':'Message sent with it'}</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {[po.recipient && `To ${po.recipient}`, po.subject].filter(Boolean).join(' · ')}
            </p>
          </div>
          <p className="p-5 text-sm text-slate-600 whitespace-pre-wrap">{po.message}</p>
        </Card>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirmDelete(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="p-5">
              <h3 className="font-semibold text-slate-800">Remove {po.poNumber || 'this order'} from the history?</h3>
              <p className="text-sm text-slate-600 mt-2">
                The supplier still has whatever was sent — this only removes our record of it.
              </p>
            </div>
            <div className="flex gap-2 px-5 pb-5">
              <button onClick={handleDelete}
                className="flex-1 text-sm font-semibold px-4 py-2.5 rounded-lg bg-red-500 hover:bg-red-400 text-white">Remove</button>
              <button onClick={() => setConfirmDelete(false)}
                className="flex-1 text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
