const blocked=async()=>{throw new Error('Sending is disabled in local review.');};
export const deliverQuote=blocked,deliverQuoteFollowUp=blocked,resendQuote=blocked;
