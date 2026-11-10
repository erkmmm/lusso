# Dashboard and quote editor release

10 November 2026. Combined release from live f39e706, carrying the approved dashboard redesign and latest quote editor layout from the local quote review.

The quote editor includes the pinned Save/Preview toolbar, grouped Add item and More tools, direct item navigation without changing disclosure state, Customer/Pricing/Terms/Activity drawers, compact costing above price, simplified item details, calculators, and grouped arrangement/attachment tools. Existing save, quote version, supplier-session, pricing and sending handlers remain in place. The measure editor redesign is excluded. Current live PDF export and update-banner print exclusions are retained unchanged.

Validation: 47 existing regression checks passed across dashboard periods/agenda/stages, quote saves/preview, ordering/attachments, tax, selections, addresses, version restoration, sender contact, shortcuts and conditional draft deletion. Targeted lint passed. The combined fixture preview verified collapsed cost editing, recalculation, saving and reloading, pricing drawer controls, and a 390px phone layout with no horizontal overflow. The dashboard uses its verified Overview, Sales performance and Customers & products views. The production build passed. Published version 20af500; the main domain and live dashboard confirmed that version, and an existing live draft showed the new quote editor controls without editing or sending it.

The isolated local preview runs on port 5191, with Dashboard and Quote editor in its sidebar. Fictional data and blocked delivery are confined to the review configuration and are absent from the production entry point. Cloud uploads, customer delivery and supplier orders are not sent during validation.
