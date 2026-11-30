import { MEASUREMENT_SOURCES, measureSheetSource } from '../lib/measureSheetSource';

export default function MeasurementSourceControl({ sheet, pending, onChange, onConfirmAll }) {
  const source=measureSheetSource(sheet);
  const inferredPlan=measureSheetSource({lineItems:sheet.lineItems})==='plan';
  const canConfirm=pending.some(line=>line.measureSource!=='site' && Number(line.widthMm)>0 && Number(line.dropMm)>0);
  return <div>
    <label className="block text-xs font-medium text-slate-600">
      Measurement source
      <select data-measure-source value={source} onChange={event=>onChange(event.target.value || null)}
        className="mt-1.5 block min-h-10 w-full rounded-lg bg-white border border-slate-200 px-2.5 text-sm font-medium">
        <option value="" disabled={inferredPlan}>Not recorded</option>
        {Object.entries(MEASUREMENT_SOURCES).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    {source==='customer' && <p className="mt-1 text-xs text-slate-600">Confirm customer sizes before releasing an order.</p>}
    {canConfirm && <button type="button" onClick={onConfirmAll} className="editor-tool-button mt-2">Confirm all site measured</button>}
  </div>;
}
