import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route,Link} from 'react-router-dom';
import '../src/index.css';
import InstallationCalendar from '../src/pages/InstallationCalendar.jsx';
import ProjectWorkspace from '../src/pages/ProjectWorkspace.jsx';
import ToastContainer from '../src/components/ToastContainer.jsx';
import {initStore} from '../src/store/data';
import {lsSet} from '../src/store/storage';

if (!localStorage.getItem('calendar-fixture')) {
  initStore();
  lsSet('lusso_customers',[{id:'calendar-customer',name:'Alex Fixture',address:'1 Example St, Brisbane QLD',email:'alex@example.invalid'}]);
  lsSet('lusso_jobs',[{id:'calendar-project',jobNumber:'LUS-TEST-1',customerId:'calendar-customer',siteAddress:'2 Sample Rd, Brisbane QLD',title:'Test project',status:'New Enquiry'}]);
  lsSet('lusso_calendar_events',[]);
  lsSet('lusso_install_requests',[]);
  lsSet('lusso_measure_sheets',[]);
  localStorage.setItem('calendar-fixture','1');
}
createRoot(document.getElementById('root')).render(<HashRouter><div className="app-shell flex h-dvh flex-col">
  <nav className="flex gap-4 px-4 py-2"><Link to="/calendar">Calendar</Link><Link to="/jobs/calendar-project">Fixture project</Link></nav>
  <main className="app-main flex-1 overflow-auto pb-16"><div className="app-page-stage glass-stage">
  <Routes><Route path="/calendar" element={<InstallationCalendar/>}/><Route path="/jobs/:id" element={<ProjectWorkspace/>}/></Routes>
  <ToastContainer/>
</div></main></div></HashRouter>);
