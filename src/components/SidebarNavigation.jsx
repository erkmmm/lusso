import {useEffect,useRef,useState} from 'react';
import {NavLink,useLocation} from 'react-router-dom';
import {ListChecks,Inbox,Briefcase,CalendarDays,Users,LayoutDashboard,Gauge,History,Tags,FileText,Sparkles,Globe,Star,FileStack,Send,Users2,HardHat,Upload,Settings2,ChevronDown} from 'lucide-react';
import {visibleSidebarSections,sectionIsActive,sidebarGroupKey} from '../lib/sidebarNavigation';
import '../styles/sidebar-navigation.css';

const icons={ListChecks,Inbox,Briefcase,CalendarDays,Users,LayoutDashboard,Gauge,History,Tags,FileText,Sparkles,Globe,Star,FileStack,Send,Users2,HardHat,Upload,Settings2};
function NavigationGroup({section,pathname,userId,children}) {
  const active=sectionIsActive(section,pathname), ref=useRef(null);
  const key=sidebarGroupKey(userId,section.id);
  const [initialOpen]=useState(()=>{
    try{return active || localStorage.getItem(key)==='1';}catch{return active;}
  });
  // Native details owns disclosure state. Reveal a destination reached through
  // search, a deep link or browser history without resetting other groups.
  useEffect(()=>{if(active && ref.current)ref.current.open=true;},[active,pathname]);
  return <details ref={ref} open={initialOpen} className={`sidebar-nav-group ${active?'sidebar-nav-group-active':''}`}
    onToggle={event=>{try{localStorage.setItem(key,event.currentTarget.open?'1':'0');}catch{/* private mode */}}}>
    <summary className="sidebar-group-heading"><span>{section.label}</span><ChevronDown size={13} aria-hidden="true"/></summary>
    <div className="space-y-0.5 pt-1">{children}</div>
  </details>;
}
export default function SidebarNavigation({rail=false,isAM=false,userId,counts={},pendingTarget,onNavigate}) {
  const {pathname}=useLocation();
  return <nav aria-label="Main navigation" className={`sidebar-navigation flex-1 min-h-0 pb-4 overflow-y-auto ${rail?'px-2 space-y-2':'px-3 space-y-2'}`}>
    {visibleSidebarSections(isAM).map(section=>{
      const links=section.items.map(({to,label,icon,exact,countKey})=>{
        const Icon=icons[icon], count=countKey?counts[countKey]:null;
        return <NavLink key={to} to={to} end={exact} onClick={event=>onNavigate?.(event,to,label)}
          data-route-pending={pendingTarget?.to===to || undefined} title={rail?label:undefined}
          aria-label={rail?`${label}${count>0?`, ${count} ${countKey==='inboxUnread'?'unread':'today'}`:''}`:undefined}
          className={({isActive})=>`sidebar-destination flex items-center rounded-lg text-sm transition-colors relative ${rail?'justify-center w-10 h-10 mx-auto':'gap-3 px-3 py-2.5'} ${isActive?'bg-sidebar-active text-white font-medium':'text-sidebar-text hover:bg-sidebar-hover hover:text-white'}`}>
          <Icon size={17} aria-hidden="true"/>{rail?(count>0 && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-sidebar" aria-hidden="true"/>):<><span className="flex-1">{label}</span>{count>0 && <span className="sidebar-attention-count" aria-label={`${count} ${countKey==='inboxUnread'?'unread':'today'}`}>{count>99?'99+':count}</span>}</>}
        </NavLink>;
      });
      if(rail)return <div key={section.id}>{section.id!=='daily' && <div className="h-px bg-sidebar-border/60 mx-2 my-2" aria-hidden="true"/>}{links}</div>;
      if(section.id==='daily')return <div key={section.id}><p className="sidebar-group-heading sidebar-daily-heading">{section.label}</p><div className="space-y-0.5">{links}</div></div>;
      return <NavigationGroup key={`${userId}:${section.id}`} section={section} pathname={pathname} userId={userId}>{links}</NavigationGroup>;
    })}
  </nav>;
}
