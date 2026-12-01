import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {BrowserRouter,Route,Routes} from 'react-router-dom';
import CustomerQuotePage from '../src/pages/CustomerQuotePage';
import QuoteSendDialog from '../src/components/QuoteSendDialog';
import {lsSet} from '../src/store/storage';
import {customer,original,revision} from './quote-link-fixture';
import '../src/index.css';
lsSet('lusso_customers',[customer]);
lsSet('lusso_quotes',[original,revision]);
function Staff(){
 const [open,setOpen]=useState(true),[done,setDone]=useState(false);
 return <>{done&&<p role="status">Published on existing link</p>}{open&&<QuoteSendDialog quote={revision} customer={customer} onClose={()=>setOpen(false)}
 onConfirm={()=>{throw new Error('This fixture cannot email or text');}} onPublished={()=>{setDone(true);setOpen(false);}}/>}</>;
}
createRoot(document.getElementById('root')).render(<BrowserRouter><Routes>
  <Route path="/quote-link-review.html" element={<Staff/>}/>
  <Route path="/quotes/:id/preview" element={<CustomerQuotePage/>}/>
</Routes></BrowserRouter>);
