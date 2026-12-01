import {useEffect} from 'react';

/** Dismiss a calendar popover without swallowing the click that dismissed it. */
export function useCalendarDismiss(open,root,trigger,onDismiss) {
  useEffect(()=>{
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) onDismiss(); };
    const escape = event => {
      if (event.key !== 'Escape' || !root.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      onDismiss();
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[open,root,trigger,onDismiss]);
}
