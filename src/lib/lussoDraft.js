import {msLineToQuoteLine} from './quoteFromMeasure';
import {expandOperationAlternatives} from './openingWorkflow';
import {isCurtainProduct, autoCostCurtainLine} from './curtainCalc';
import {measureSheetSource,hasUncheckedPlanSize} from './measureSheetSource';
import {quoteSupplier} from './lussoGptQuote';

export function draftFromMeasure(sheet,{rates,library,inHouseCurtains=false,rollerLabour=''}) {
  const source = measureSheetSource(sheet);
  const openings = (sheet?.lineItems || []).filter(l=>l.id && !l.takeoffRemoved && (l.location || l.productNameSnapshot || l.productType || l.productTypeId || l.widthMm || l.dropMm));
  const lines = openings.flatMap(expandOperationAlternatives).map((opening, index) => {
    const name = opening.productNameSnapshot || opening.productType || '';
    // Never use in-house rates as the cost of an FHA (or another supplier's) curtain.
    const useCalculator = inHouseCurtains && isCurtainProduct(name) && !opening.supplier
      && !opening.scopePlaceholder && !Object.keys(opening.pendingPlanChanges || {}).length && !opening.planRevisionReview;
    const calculated = useCalculator && autoCostCurtainLine({...opening,productNameSnapshot:name},rates,library);
    const pricedByLusso = Boolean(calculated && !calculated.blocked && calculated.unitCostPrice > 0 && calculated.labourCost > 0
      && calculated.fabricPrice?.source !== 'default'
      && (!calculated.fabricPrice?.match || calculated.fabricPrice.match === 'exact'));
    const line = msLineToQuoteLine(opening,index,rates,library,{costCurtains:pricedByLusso});
    if(pricedByLusso) line.supplier='Lusso (in-house)';
    else if(opening.supplier) line.supplier=opening.supplier;
    if(quoteSupplier(line)==='BUZ · Skins2Go' && String(rollerLabour).trim() && Number.isFinite(Number(rollerLabour)) && Number(rollerLabour)>=0) {
      line.labourCost=Number(rollerLabour);
    }
    const sourceFields=['rollDirection','mesh','controlSide','baseBarColour','trackColour','fabricRange','fabricCode','fabricSku'];
    sourceFields.forEach(k=>{if(opening[k]!=null && opening[k]!=='')line[k]=opening[k];});
    line.lussoGpt={sheetId:sheet.id,sheetRevision:sheet.updatedAt || '',source};
    return line;
  });
  const provisional = openings.some(opening=>hasUncheckedPlanSize(opening,source) || opening.measureSource==='plan');
  return {lines,source,provisional,rollerSupplyOnly: String(rollerLabour).trim() !== '' && Number(rollerLabour) === 0 && lines.some(l=>quoteSupplier(l)==='BUZ · Skins2Go')};
}
