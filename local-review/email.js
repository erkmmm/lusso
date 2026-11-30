const offline=async()=>{throw new Error('Supplier and installer emails are disabled in local review.');};
export const sendPurchaseOrder=offline;
export const sendInstallerEmail=offline;
