import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import QuoteBuilder from '../src/pages/QuoteBuilder';
import {ProjectWorkspaceContext} from '../src/contexts/ProjectWorkspaceContext';
import {initStore} from '../src/store/data';
import {lsSet} from '../src/store/storage';
import '../src/index.css';
initStore();
if(!localStorage.getItem('alternatives-fixture-v1')){
 const item=(id,name,location,type='Optional',cost=100)=>({id,type,location,customName:name,productNameSnapshot:'External Folding Arm Awning',description:name,quantity:1,unitCostPrice:cost,labourCost:20,marginPercent:40,manualSellPrice:'',widthMm:4000,dropMm:3000,taxable:true});
 const quote={id:'test-alternative-quote',customerId:'test-alternative-customer',jobId:'test-alternative-job',quoteNumber:'QT-TEST',title:'TEST Alternative setup',status:'Draft',salesperson:'Local reviewer',createdAt:new Date().toISOString(),expiryDate:'2099-12-31',lineItems:[item('crank','Crank operation','Back Deck - Crank'),item('motor','Motorised','Back Deck - Motorised','Optional',150),item('remote','Remote','General','Optional',30)],textItems:[],documents:[],activity:[],comments:[],includesGST:true,gstRate:10,discountType:'None',discountValue:0,depositType:'Percentage',depositValue:50,selectedLineItemIds:[],introMessage:'Fictional test quote. Sending disabled.',termsAndConditions:'Fictional terms.'};
 lsSet('lusso_customers',[{id:quote.customerId,name:'TEST Customer',email:'review@example.invalid'}]);lsSet('lusso_jobs',[{id:quote.jobId,customerId:quote.customerId,title:'TEST Awning',status:'Quote Required',jobNumber:'LUS-TEST'}]);lsSet('lusso_quotes',[quote]);lsSet('lusso_measure_sheets',[]);localStorage.setItem('alternatives-fixture-v1','1');
}
createRoot(document.getElementById('root')).render(<MemoryRouter><div className="p-4"><div className="p-2 text-xs bg-amber-50">LOCAL TEST · Fictional data · Sending and cloud access disabled</div><ProjectWorkspaceContext.Provider value={{jobId:'test-alternative-job',customerId:'test-alternative-customer',params:{id:'test-alternative-quote'},search:'',state:{section:'quote',mode:'edit'}}}><QuoteBuilder embedded/></ProjectWorkspaceContext.Provider></div></MemoryRouter>);
