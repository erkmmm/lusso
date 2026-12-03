import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter,useLocation,useNavigate} from 'react-router-dom';
import SidebarNavigation from '../../src/components/SidebarNavigation';
import '../../src/index.css';
function Preview(){const [rail,setRail]=useState(false),[isAM,setAM]=useState(true),[count,setCount]=useState(3);const location=useLocation(),navigate=useNavigate();return <div style={{display:'flex',height:'100dvh'}}><aside className="bg-sidebar" style={{width:rail?64:256,display:'flex',flexDirection:'column',flexShrink:0,paddingTop:20}}><SidebarNavigation rail={rail} isAM={isAM} userId="synthetic-preview" counts={{inboxUnread:count,todayInstalls:2}}/></aside><main style={{padding:24,minWidth:0}}><h1>Fictional navigation preview</h1><p>{location.pathname}</p><div style={{display:'grid',gap:12,marginTop:24}}><button onClick={()=>setRail(v=>!v)}>Toggle icon rail</button><button onClick={()=>setAM(v=>!v)}>Toggle manager access</button><button onClick={()=>setCount(c=>c+1)}>Change unread count</button><button onClick={()=>navigate('/priced-items/import-pdf')}>Open nested library link</button></div></main></div>}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/today']}><Preview/></MemoryRouter>);
