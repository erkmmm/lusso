export function scrollToEditorItem(root,attribute,id,behavior) {
  const element=[...(root?.querySelectorAll(`[${attribute}]`) || [])].find(node=>node.getAttribute(attribute)===id);
  element?.scrollIntoView({block:'start',behavior:behavior ?? (window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth')});
}
