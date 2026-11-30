import LussoGPT from '../src/pages/LussoGPT.jsx';
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route,Link,useLocation} from 'react-router-dom';
import {LayoutDashboard,CalendarDays,Users,Briefcase,Mail,Settings,ArrowLeft,PanelLeftClose} from 'lucide-react';
import '../src/index.css';
import Dashboard from '../src/pages/Dashboard';
import QuoteBuilder from '../src/pages/QuoteBuilder';
import ProjectWorkspace from '../src/pages/ProjectWorkspace';
import Jobs from '../src/pages/Jobs';
import MeasureSheetView from '../src/pages/MeasureSheetView';
import OpeningReview from '../src/pages/OpeningReview';
import PurchaseOrder from '../src/pages/PurchaseOrder';
import PurchaseOrderView from '../src/pages/PurchaseOrderView';
import MessageTemplates from '../src/pages/settings/MessageTemplates';
import {ProjectWorkspaceContext} from '../src/contexts/ProjectWorkspaceContext';
import {initStore} from '../src/store/data';
import {lsSet} from '../src/store/storage';
const ago=d=>new Date(Date.now()-d*86400000).toISOString();
function seed(empty=false){
 initStore();
 const names=['Alex Morgan','Jordan Ellis','Casey Taylor','Sam Parker','Riley Hart','Avery James','Charlie Lane','Jamie Reed'];
 const customers=names.map((name,i)=>({id:`review-customer-${i}`,name,email:`customer${i}@example.invalid`,phone:i===3?'':'0400 000 000',address:i===3?'':'Example street, Brisbane',createdAt:ago(150+i*25)}));
 const statuses=['New Enquiry','Measure Booked','Measured','Quote Required','Quoted','Awaiting Approval','Approved','Ordered','Received','Installation Booked','Installed','Completed'];
 const jobs=Array.from({length:34},(_,i)=>({id:`review-job-${i}`,customerId:customers[i%8].id,jobNumber:`LUS-${6300+i}`,title:['Living room curtains','Whole home roller blinds','Bedroom sheers','Outdoor screens'][i%4],status:statuses[i%statuses.length],assignedStaff:i%3===0?'Morgan Lee':'Local reviewer',createdAt:ago(30+i),updatedAt:ago(i%6===0?20:i%4)}));
 const line=i=>({id:`line-${i}`,type:'Required',productNameSnapshot:i%2?'Roller Blind':'Curtain',description:i%2?'Roller blind':'Sheer curtain',quantity:2,unitCostPrice:350+i*10,labourCost:65,marginPercent:42,taxable:true});
 const quotes=Array.from({length:130},(_,i)=>{const accepted=i%4!==0 && i%5!==0;const sent=ago(i<25?i+3:i*3);return {id:`review-quote-${i}`,jobId:jobs[i%34].id,customerId:customers[i%8].id,quoteNumber:`QT-${10000+i}`,salesperson:i%3===0?'Morgan Lee':'Local reviewer',status:accepted?'Accepted':i%5===0?(i%10===0?'Expired':'Declined'):i%8===0?'Sent':'Draft',createdAt:sent,sentAt:sent,acceptedAt:accepted?ago(i<25?i+1:i*3-2):null,expiryDate:ago(i%16===0?3:-5-i%8).slice(0,10),lineItems:[line(i%25)],includesGST:true,gstRate:10,discountValue:0,selectedLineItemIds:[]};});
 quotes[4]={...quotes[4],title:'TEST — New quote editor',lineItems:Array.from({length:12},(_,i)=>({...line(i),id:`review-line-${i}`,location:['Living room','Kitchen','Bedroom','Dining room'][i%4],widthMm:1800,dropMm:2400})),introMessage:'Thank you for considering Lusso.',termsAndConditions:'Fictional review terms.',textItems:[{id:'review-text',heading:'Care information',body:'Fictional review text.'}],documents:[],activity:[],comments:[],depositType:'Percentage',depositValue:50,discountType:'Percentage'};
 quotes[4]={...quotes[4],title:'Fixture patio blinds',sentAt:null,status:'Draft',createdBy:'Local reviewer',jobId:jobs[4].id,customerId:customers[4].id,publicToken:'fictional-review-token'};
 quotes[5]={...quotes[5],title:'Fictional viewed quote',status:'Viewed',firstOpenedAt:ago(1),acceptedAt:null,expiryDate:ago(-14).slice(0,10)};
 lsSet('lusso_measure_sheets',empty?[]:[{id:'review-sheet-a',jobId:jobs[4].id,customerId:customers[4].id,title:'Site check',status:'Draft',measureDate:ago(2).slice(0,10),createdAt:ago(2),updatedAt:ago(2),lineItems:[{id:'review-opening',location:'Patio',widthMm:1800,dropMm:2400}]},{id:'review-sheet-standalone',customerId:customers[4].id,title:'Fixture measure sheet',status:'Draft',createdAt:ago(2),updatedAt:ago(1),lineItems:[{id:'review-roller',location:'Kitchen',productNameSnapshot:'Roller Blind',widthMm:1040,dropMm:1800},{id:'review-sheer',location:'Living room',productNameSnapshot:'Sheer Curtain',widthMm:1800,dropMm:2400}]}]);
 lsSet('lusso_purchase_orders',[]);
 const today=new Date();today.setHours(10,0,0,0);const tomorrow=new Date(today);tomorrow.setDate(today.getDate()+1);
 const events=[{id:'local-event-1',jobId:jobs[1].id,eventType:'measure',title:'Measure appointment',startAt:today.toISOString()},{id:'local-event-2',jobId:jobs[10].id,eventType:'install',title:'Install curtains',startAt:tomorrow.toISOString()}];
 lsSet('lusso_customers',empty?[]:customers);lsSet('lusso_jobs',empty?[]:jobs);lsSet('lusso_quotes',empty?[]:quotes.filter((q,i)=>q.jobId!==jobs[5].id || i===5));lsSet('lusso_calendar_events',empty?[]:events);lsSet('lusso_install_requests',[]);lsSet('lusso_activity',[]);lsSet('lusso_follow_up_dismissed',[]);localStorage.setItem('lusso_dashboard_range','thisfy');localStorage.setItem('lusso_larp_mode','false');
}
if(localStorage.getItem('dashboard-review-fixture')!=='project-workspace-v4'){seed();localStorage.setItem('dashboard-review-fixture','project-workspace-v4');}
function QuoteReview(){return <ProjectWorkspaceContext.Provider value={{jobId:'review-job-4',customerId:'review-customer-4',params:{id:'review-quote-4'},search:'?jobId=review-job-4&customerId=review-customer-4',state:{section:'quote',mode:'edit'}}}><div className="p-4"><QuoteBuilder embedded/></div></ProjectWorkspaceContext.Provider>;}
function Destination(){const location=useLocation();return <div className="p-8"><Link className="text-sm text-amber-700 flex gap-2 items-center" to="/dashboard"><ArrowLeft size={16}/> Back to dashboard</Link><h1 className="text-2xl mt-5 font-semibold">Project link verified</h1><p className="text-sm text-slate-500 mt-2">{location.pathname}{location.search}</p><p className="text-sm text-slate-500 mt-4">This local preview contains the dashboard. The production app will open the linked screen.</p></div>}
function Review(){const[dark,setDark]=useState(false);return <HashRouter><div className="min-h-screen bg-slate-50"><header className="review-bar"><span><strong>LOCAL REVIEW</strong> · Fictional data · Sending disabled</span><div className="flex flex-wrap gap-4"><button onClick={()=>{document.documentElement.classList.toggle('dark');setDark(!dark);}}>{dark?'Light':'Dark'}</button><button onClick={()=>{seed();location.reload();}}>Reset sample</button><button onClick={()=>{seed(true);location.reload();}}>Empty state</button></div></header><div className="review-layout"><aside className="review-sidebar"><div className="review-logo">lusso<span>FASHION FOR WINDOWS</span></div><p>WORKSPACE</p>{[[LayoutDashboard,'Dashboard','/dashboard'],[CalendarDays,'Today','/today'],[Users,'Customers','/customers'],[Briefcase,'Projects','/jobs'],[Mail,'Inbox','/inbox'],[Briefcase,'Lusso GPT','/lusso-gpt'],[Briefcase,'Quote editor','/review/quote']].map(([Icon,label,url])=><Link key={url} to={url} className={url==='/dashboard'?'selected':''}><Icon size={16}/>{label}</Link>)}<p>OPERATIONS</p><Link to="/calendar"><CalendarDays size={16}/>Calendar</Link><Link to="/settings"><Settings size={16}/>Settings</Link><div className="review-person"><span>LR</span><div>Local reviewer<small>Account Manager</small></div><PanelLeftClose size={15}/></div></aside><main className="app-main min-w-0"><Routes><Route path="/lusso-gpt" element={<LussoGPT/>}/><Route path="/dashboard" element={<Dashboard/>}/><Route path="/review/quote" element={<QuoteReview/>}/><Route path="/jobs" element={<Jobs/>}/><Route path="/measure-sheets/:id" element={<MeasureSheetView/>}/><Route path="/measure-sheets/:id/openings" element={<OpeningReview/>}/><Route path="/measure-sheets/:id/purchase-order" element={<PurchaseOrder/>}/><Route path="/purchase-orders/:id" element={<PurchaseOrderView/>}/><Route path="/jobs/:id" element={<ProjectWorkspace/>}/><Route path="/settings" element={<MessageTemplates/>}/><Route path="/" element={<Dashboard/>}/><Route path="*" element={<Destination/>}/></Routes></main></div></div></HashRouter>}
createRoot(document.getElementById('root')).render(<Review/>);

import "./review.css";
