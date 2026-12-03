// Every existing destination stays available; only order and presentation change.
export const SIDEBAR_SECTIONS = [
  {id:'daily',label:'Daily work',items:[
    {to:'/today',label:'Today',icon:'ListChecks'},
    {to:'/inbox',label:'Inbox',icon:'Inbox',countKey:'inboxUnread'},
    {to:'/jobs',label:'Projects',icon:'Briefcase'},
    {to:'/calendar',label:'Calendar',icon:'CalendarDays',countKey:'todayInstalls'},
    {to:'/customers',label:'Customers',icon:'Users'},
  ]},
  {id:'business',label:'Business',items:[
    {to:'/dashboard',label:'Dashboard',icon:'LayoutDashboard',exact:true},
    {to:'/accounts',label:'Accounts',icon:'Gauge',amOnly:true},
    {to:'/activity',label:'Activity history',icon:'History'},
  ]},
  {id:'library',label:'Library',items:[
    {to:'/priced-items',label:'Price Library',icon:'Tags'},
    {to:'/product-docs',label:'Product Docs',icon:'FileText'},
    {to:'/lusso-gpt',label:'Lusso GPT',icon:'Sparkles'},
  ]},
  {id:'marketing',label:'Marketing',items:[
    {to:'/lead-sources',label:'Lead Sources',icon:'Globe'},
    {to:'/reviews',label:'Reviews',icon:'Star'},
    {to:'/content',label:'Content',icon:'FileStack'},
    {to:'/campaigns',label:'Campaigns',icon:'Send'},
    {to:'/growth',label:'Growth Plan',icon:'Gauge'},
  ]},
  {id:'setup',label:'People & setup',items:[
    {to:'/employees',label:'Team',icon:'Users2'},
    {to:'/installers',label:'Installers',icon:'HardHat'},
    {to:'/imports',label:'Import',icon:'Upload'},
    {to:'/settings',label:'Settings',icon:'Settings2'},
  ]},
];
export function sectionIsActive(section, pathname) {
  return section.items.some(item=>pathname===item.to || (!item.exact && pathname.startsWith(`${item.to}/`)));
}
export function visibleSidebarSections(isAM) {
  return SIDEBAR_SECTIONS.map(section=>({...section,items:section.items.filter(item=>!item.amOnly || isAM)})).filter(section=>section.items.length);
}
export function sidebarGroupKey(userId, sectionId) {
  return `ui.sidebar.groups.v1:${userId || 'local'}:${sectionId}`;
}
