import {useEffect,useRef} from 'react';
import {Ellipsis} from 'lucide-react';
import '../styles/editor-tools.css';
import '../styles/quote-actions.css';

export function RecordToolbar({heading,meta,actions,children}) {
  return <header className="record-toolbar">
    <div className="record-toolbar-main">
      <div className="record-toolbar-identity">
        {heading}
        {meta && <div className="record-toolbar-meta">{meta}</div>}
      </div>
      {actions && <div className="record-command-actions no-print" role="group" aria-label="Record actions">{actions}</div>}
    </div>
    {children}
  </header>;
}

export function RecordMore({children}) {
  const menu=useRef(null);
  useEffect(()=>{
    const outside=event=>{if(menu.current?.open && !menu.current.contains(event.target))menu.current.open=false;};
    const escape=event=>{
      if(event.key==='Escape' && menu.current?.open){
        event.stopPropagation();
        menu.current.open=false;
        menu.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[]);
  return <details ref={menu} className="editor-action-menu record-more" onToggle={event=>{
    const details=event.currentTarget;
    if(details.open)details.dataset.align=details.getBoundingClientRect().right<246?'start':'end';
  }}>
    <summary className="editor-tool-button"><Ellipsis size={16} aria-hidden="true"/> More</summary>
    <div className="editor-action-list" onClick={event=>{
      if(event.target.closest('button,a')){
        menu.current.open=false;
        menu.current.querySelector('summary')?.focus();
      }
    }}>{children}</div>
  </details>;
}
