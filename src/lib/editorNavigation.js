export function scrollToEditorItem(root,attribute,id) {
  const element=[...(root?.querySelectorAll(`[${attribute}]`) || [])].find(node=>node.getAttribute(attribute)===id);
  element?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
