import { v4 as uuidv4 } from 'uuid';
import { openingQuoteSnapshot } from './openingWorkflow';
import { autoCostCurtainLine } from './curtainCalc';
import { DEFAULT_MARGIN_PERCENT } from '../store/data';

// Convert a measure-sheet line item → snapshot quote line item
export function msLineToQuoteLine(msLi, idx, rates, pricedItems, { costCurtains = true } = {}) {
  const parts = [];
  if (msLi.fabricColour && msLi.fabricColour !== 'N/A') parts.push(msLi.fabricColour);
  const prod = msLi.productNameSnapshot || msLi.productType || '';
  if (prod) parts.push(prod.toLowerCase());
  const suffs = [];
  if (msLi.heading && msLi.heading !== 'N/A') suffs.push(`${msLi.heading} heading`);
  if (msLi.fixing && msLi.fixing !== 'N/A') suffs.push(`${msLi.fixing} fix`);
  let desc = parts.join(' ');
  if (suffs.length) desc = desc ? `${desc} with ${suffs.join(', ')}` : suffs.join(', ');
  if (desc) desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  if (msLi.operationAlternative) desc = `${msLi.operationAlternative} — ${desc}`;

  // Curtains are costed from their measurements by the calculator that replaced
  // the Excel workbook; everything else comes across with cost blank to price by
  // hand. Shared with QuoteBuilder's import so the two can't drift.
  const costed = costCurtains && autoCostCurtainLine(
    { ...msLi, productNameSnapshot: msLi.productNameSnapshot || msLi.productType },
    rates, pricedItems,
  );
  const curtainCost = costed && !costed.blocked
    ? {
        unitCostPrice:          costed.unitCostPrice,
        labourCost:             costed.labourCost,
        curtainFabricPricePerM: costed.curtainFabricPricePerM,
        curtainFabricPriceSource: costed.fabricPriceSource,   // see resolveLineFabricPrice
      }
    // Materials couldn't be priced, but making and fitting don't depend on the
    // fabric's price — so they come across and only the material cost is left
    // to type.
    : {
        unitCostPrice: '',
        labourCost: costed?.labourPriced ? costed.labourCost : '',
        curtainFabricPricePerM: '',
      };

  return {
    id: uuidv4(),
    openingId: msLi.id,
    ...openingQuoteSnapshot(msLi),
    sourceMeasureSheetItemId: msLi.id,        // snapshot link back to source
    // What the line is on the quote, decided in the room rather than
    // reconstructed from memory later. A line with alternatives is a "choose
    // one" block; an extra they asked about is an optional; everything else is
    // part of the job.
    type: msLi.choiceGroupId ? 'Multiple Choice'
        : msLi.isOptional    ? 'Optional'
        :                      'Required',
    choiceGroupId: msLi.choiceGroupId || null,
    location: msLi.location || '',
    productTypeId: msLi.productTypeId || '',
    productNameSnapshot: msLi.productNameSnapshot || msLi.productType || '',
    description: desc,
    quantity: msLi.quantity || 1,
    widthMm: msLi.widthMm || '',
    dropMm: msLi.dropMm || '',
    fabricColour: msLi.fabricColour || '',
    control: msLi.control || '',
    returnSide: msLi.returnSide || '',
    motorSide: msLi.motorSide || '',
    fixing: msLi.fixing || '',
    heading: msLi.heading || '',
    hem: msLi.hem || '',
    trackBaseBarColour: msLi.trackBaseBarColour || '',
    baseBarType: msLi.baseBarType || '',
    chainColour: msLi.chainColour || '',
    trackType: msLi.trackType || '',
    attachedLining: !!msLi.attachedLining,
    curtainFittingEnabled: true,
    ...curtainCost,
    marginPercent: DEFAULT_MARGIN_PERCENT,
    manualSellPrice: '',
    taxable: true,
    customerNotes: '',
    internalNotes: msLi.notes || '',
    sortOrder: idx,
  };
}

