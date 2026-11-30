import { Ruler } from 'lucide-react';
import { MEASUREMENT_SOURCES, measureSheetSource } from '../lib/measureSheetSource';
import { orderGate } from '../store/data';

export default function MeasurementSourceControl({ sheet, onChange, onConfirmAll }) {
  const source=measureSheetSource(sheet);
  const inferredPlan=measureSheetSource({lineItems:sheet.lineItems})==='plan';
  const pending=orderGate(sheet.lineItems,sheet);
  const check=pending.count>0;
  const canConfirm=pending.pending.some(line=>line.measureSource!=='site' && Number(line.widthMm)>0 && Number(line.dropMm)>0);
  return <section aria-label="Measurement source" className={`rounded-xl border px-3 py-2.5 sm:px-4 ${check?'border-amber-200 bg-amber-50':'border-slate-200 bg-white'}`}>
    <div className="flex flex-wrap gap-2.5 items-center">
      <label className="flex flex-wrap gap-2 items-center min-w-0 text-sm font-semibold">
        <Ruler size={16} aria-hidden="true" className={check?'text-amber-700':'text-slate-500'}/>
        <span>Measurement source</span>
        <select value={source} onChange={event=>onChange(event.target.value || null)}
          className="min-h-10 max-w-full rounded-lg bg-white border border-slate-200 px-2.5 text-sm font-medium">
          <option value="" disabled={inferredPlan}>Not recorded</option>
          {Object.entries(MEASUREMENT_SOURCES).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {canConfirm && onConfirmAll && <button type="button" onClick={onConfirmAll} className="editor-tool-button">Confirm all site measured</button>}
    </div>
    {check ? <p className="mt-2 text-xs text-amber-800">
      <strong>{pending.count} {pending.count===1?'opening needs':'openings need'} checking before ordering.</strong>{' '}
      {pending.labels.slice(0,4).join(', ')}{pending.count>4?` and ${pending.count-4} more`:''}.
    </p> : source==='customer' ? <p className="mt-2 text-xs text-slate-600">Sizes were supplied by the customer. Confirm them before releasing an order.</p>
      : source==='plan' ? <p className="mt-2 text-xs text-slate-600">Plan origin is retained when openings are check-measured.</p> : null}
  </section>;
}
