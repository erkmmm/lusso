// PostgreSQL and JavaScript can express the same instant with different text.
// Keep sub-millisecond digits so genuinely different server versions stay distinct.
export function sameQuoteVersion(first,second){
 if(first===second)return true;
 if(first==null || second==null)return first==null && second==null;
 const left=Date.parse(first),right=Date.parse(second);
 if(!Number.isFinite(left)||!Number.isFinite(right)||left!==right)return false;
 const remainder=value=>(String(value).match(/\.(\d+)(?:Z|[+-]\d{2}:?\d{2})$/i)?.[1] || '').slice(3).replace(/0+$/,'');
 return remainder(first)===remainder(second);
}
