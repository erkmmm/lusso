// Fictional counterpart of the 12 three-way groups plus optional-hub case.
// No customer identities, link tokens, prices or document paths are included.
const locations=['Board room A','Board room B','Office 1 A','Office 1 B','Office 1 C','Office 2 A','Office 2 B','Office 2 C','Office 3 A','Office 3 B','Office 3 C','Office 4'];
export default {
 id:'selection-test-quote',jobId:'selection-test-job',customerId:'selection-test-customer',
 title:'TEST — Option selection review',quoteNumber:'QT-SELECTION-TEST',status:'Viewed',createdAt:'2026-11-01T09:00:00Z',expiryDate:'2099-12-31',siteAddress:'Example site',
 introMessage:'Isolated selection test. No customer data is changed.',includesGST:true,gstRate:10,depositType:'Percentage',depositValue:50,motorisationApproval:'declined',
 lineItems:[...locations.flatMap((location,g)=>['Chain-Operated','Battery-Operated','240V-Operated'].map((operation,n)=>({id:`choice-${g}-${n}`,type:'Multiple Choice',location,productNameSnapshot:`Test Roller Blind ${operation}`,displayName:`Test Roller Blind ${operation}`,description:'Fictional test option',quantity:1,unitCostPrice:100+n*100,labourCost:0,marginPercent:0,preselected:n===2,taxable:true}))),{id:'optional-hub',type:'Optional',location:'General',productNameSnapshot:'Acmeda Automate Pulse WiFi Hub',displayName:'Acmeda Automate Pulse WiFi Hub',description:'Fictional optional smart hub',quantity:1,unitCostPrice:75,labourCost:0,marginPercent:0,taxable:true}],
 documents:[],planSnapshot:null,activity:[],comments:[],termsAndConditions:'Fictional terms for local interaction testing.',selectedLineItemIds:[],
};
