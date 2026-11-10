import {AnimatePresence,motion,useReducedMotion,useIsPresent} from 'motion/react';
import {useEffect,useId,useRef} from 'react';
import {ChevronDown,X} from 'lucide-react';
import '../styles/editor-tools.css';

// One labelled entry point for occasional actions. Ordinary buttons retain
// native keyboard behaviour; Escape and clicking outside dismiss the list.
export function EditorActionMenu({label='Actions',icon:Icon,children,className=''}) {
  const ref=useRef(null);
  function placeMenu(){
    const root=ref.current;if(!root?.open)return;
    const menu=root.querySelector('.editor-action-list');
    menu.style.transform='';menu.style.top='calc(100% + 6px)';menu.style.bottom='auto';
    const trigger=root.getBoundingClientRect(),rect=menu.getBoundingClientRect();
    const shift=Math.max(12,Math.min(rect.left,window.innerWidth-rect.width-12))-rect.left;
    menu.style.transform=`translateX(${shift}px)`;
    const below=window.innerHeight-trigger.bottom-16,above=trigger.top-16;
    if(below<Math.min(rect.height,180) && above>below){menu.style.top='auto';menu.style.bottom='calc(100% + 6px)';}
    menu.style.maxHeight=`${Math.max(120,Math.min(520,below<180 && above>below?above:below))}px`;
  }
  useEffect(()=>{
    const dismiss=event=>{if(!ref.current?.open)return;if(event.type==='keydown'){if(event.key!=='Escape')return;event.preventDefault();ref.current.open=false;ref.current.querySelector('summary')?.focus();}else if(!ref.current.contains(event.target))ref.current.open=false;};
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('keydown',dismiss);
    return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',dismiss);};
  },[]);
  return <details ref={ref} onToggle={placeMenu} className={`editor-action-menu ${className}`}>
    <summary className="editor-tool-button">{Icon && <Icon size={15}/>}<span>{label}</span><ChevronDown size={13}/></summary>
    <div className="editor-action-list" aria-label={label} onClick={event=>{if(event.target.closest('button') && !event.defaultPrevented)ref.current.open=false;}}>{children}</div>
  </details>;
}

export function EditorItemJump({items,onJump,label='Go to opening'}) {
  const id=useId();
  return <label className="editor-item-jump" htmlFor={id}><span className="sr-only">{label}</span><select id={id} aria-label={label} value="" onChange={event=>{if(event.target.value)onJump(event.target.value);}}><option value="">{label} ({items.length})</option>{items.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>;
}

// The form still belongs to its editor. Opening a tool never takes you away
// from your place in the quote or measure sheet, or creates a second draft.
// Native modal dialogs use the top layer without a portal, retaining disabled
// fieldset protection while supplier pricing owns an embedded quote.
export function EditorDrawer({open,...props}) {
  return <AnimatePresence>{open && <EditorDrawerContent key="drawer" {...props}/>}</AnimatePresence>;
}

function EditorDrawerContent({title,onClose,onSave,saveDisabled=false,closeLabel='Done',children,className=''}) {
  const reducedMotion=useReducedMotion(),present=useIsPresent();
  const ref=useRef(null),titleId=useId();
  useEffect(()=>{
    const active=document.activeElement,trigger=active?.closest('details:not([open])')?.querySelector('summary') || active,dialog=ref.current;
    dialog.showModal();
    return()=>{dialog.close();if(trigger?.isConnected)trigger.focus({preventScroll:true});};
  },[]);
  return <motion.dialog data-exiting={!present || undefined} initial={{x:reducedMotion?0:'100%',opacity:reducedMotion?1:0}} animate={{x:0,opacity:1}} exit={{x:reducedMotion?0:'100%',opacity:reducedMotion?1:0}} transition={{duration:reducedMotion?0:.22,ease:[.22,1,.36,1]}} ref={ref} aria-labelledby={titleId} className={`editor-drawer ${className}`} onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>{if(onSave && (event.metaKey||event.ctrlKey) && event.key.toLowerCase()==='s'){event.preventDefault();if(saveDisabled||event.repeat||event.currentTarget.closest('fieldset:disabled'))return;document.activeElement?.blur();requestAnimationFrame(onSave);}}}>
    <div className="editor-drawer-heading"><h2 id={titleId}>{title}</h2><button type="button" aria-label={`Close ${title}`} onClick={onClose}><X size={20}/></button></div>
    <div className="editor-drawer-content">{children}</div>
    <div className="editor-drawer-footer">{onSave && <button type="button" className="editor-tool-button" onClick={onSave} disabled={saveDisabled}>Save now</button>}<button type="button" className="editor-tool-button editor-tool-primary" onClick={onClose}>{closeLabel}</button></div>
  </motion.dialog>;
}

