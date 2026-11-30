import { CheckCircle2, Ruler, AlertTriangle, RotateCcw } from 'lucide-react';
import {hasUncheckedPlanSize} from '../lib/measureSheetSource';
import { isPlanEstimate, lineVariance } from '../store/data';

/**
 * The plan-estimate → check-measured control.
 *
 * A dimension scaled off a drawing is an estimate. Custom-made blinds cut to an
 * estimate are scrap, so every takeoff-derived line carries this state until
 * someone has stood in the room with a tape. The badge is the visible half of
 * that; `orderGate` in the store is the half that actually blocks an order.
 */
export default function CheckMeasureControl({ item, onConfirm, onRevert, sheetSource, compact = false }) {
  if (item?.source !== 'takeoff' && item?.measureSource !== 'plan' && !(sheetSource==='plan' && (Number(item?.widthMm)>0 || Number(item?.dropMm)>0))) return null;
  const pending = isPlanEstimate(item) || hasUncheckedPlanSize(item,sheetSource);
  const variance = lineVariance(item);

  if (pending) {
    return (
      <button
        type="button"
        onClick={onConfirm}
        disabled={!(Number(item.widthMm)>0 && Number(item.dropMm)>0)}
        title="Confirm these dimensions were measured on site"
        className={`inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 text-amber-700 font-medium hover:bg-amber-100 transition-colors ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'
        }`}
      >
        <Ruler size={compact ? 10 : 12} />
        {compact ? 'Plan estimate' : 'Plan estimate — confirm'}
      </button>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1 ${compact ? 'text-[10px]' : 'text-xs'}`}>
      <span className={`inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 text-green-700 font-medium ${
        compact ? 'px-1.5 py-0.5' : 'px-2 py-1'
      }`}>
        <CheckCircle2 size={compact ? 10 : 12} /> {compact ? 'Measured' : 'Check measured'}
      </span>
      {variance?.significant && (
        <span
          className="inline-flex items-center gap-1 text-amber-600"
          title={`Plan said ${item.planWidthMm || '—'} × ${item.planDropMm || '—'} mm`}
        >
          <AlertTriangle size={compact ? 10 : 12} />
          {variance.percent.toFixed(0)}% off plan
        </span>
      )}
      {onRevert && (
        <button
          type="button"
          onClick={onRevert}
          title="Undo — back to the plan estimate"
          className="text-slate-300 hover:text-slate-500"
        >
          <RotateCcw size={compact ? 10 : 12} />
        </button>
      )}
    </span>
  );
}
