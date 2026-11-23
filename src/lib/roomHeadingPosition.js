export function roomHeadingPosition({anchorTop,endBottom,top,height,left,width}) {
  if(anchorTop>=top || endBottom<=top)return null;
  return {top:Math.min(top,endBottom-height),left,width};
}
