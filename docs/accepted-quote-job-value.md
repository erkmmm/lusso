# Accepted quote job values

Accepted quotes were adding preselected options back into groups the customer deliberately left unselected. Jobs and quote lists could also prefer the stale forecast in grand_total. Use quoteSelectedIds for accepted figures and quoteValue for staff lists so accepted selections, including an empty list, are authoritative. Unaccepted quotes retain their existing forecast defaults.

The deployed server accessory rule also lacked the browser rule for 240V catalogue names. Match that detection so the remotes already displayed to the customer are materialised for invoices during acceptance. Keep existing approval gates, prices, discount and GST rules.

Validation: targeted lint passes; 20 quote regression tests and 8 motorisation tests pass. A private read-only quote fixture confirms the browser calculation. A rolled-back database verification confirms the same $7,151.20 total, the original seven chosen IDs and acceptance timestamp, plus the three remotes shown in the accepted customer preview. No quote or invoice is sent. The affected quote repair is guarded against changed acceptance or selections.
