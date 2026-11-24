# Mokum PDF roll widths

24 November 2026

The Mokum March 2025 list prints the cost heading as `CLS / (AUD)` and the roll-width heading as `WIDTH / (CM)` on separate baselines. The page-based table reader did not recognise CLS as a price heading and fell back to the document-wide grid. That grid chose one header baseline, leaving the numeric width column unmapped. Prices were imported with blank widths; updates retained existing widths, including values from earlier records that did not match the incoming product code's width.

The table reader now combines vertically aligned heading lines before mapping fields, recognises currency-qualified CLS headings and retains boundaries for brand, care, country, retail-price and piece-price columns. It reads each section using that section's positions. Source change markers are removed from product codes. The preview also identifies selected per-metre items whose width is genuinely missing.

Verification uses the supplied 35-page PDF: 459 unique product codes, 457 printed widths, and two sticker products whose source width is blank. It checks every page's row count, Chateau at $55/m and 1400 mm, wide fabric, wallpaper wholesale rather than retail price, and lining cut-length rather than piece price. The complete Textilia PDF and existing grid tests also pass. An isolated browser running the actual importer and PDF worker confirmed the mapping and preview, including the two-item missing-width notice; cloud writes were disabled.

The live-data repair is separate from re-importing prices: match the current supplier records by unique PDF product code, retain an exact pre-repair snapshot, lock and check all target records, update only `fabric_width_mm`, and verify every unrelated field is unchanged. The prepared transaction covers 440 missing widths and 10 existing widths inconsistent with the PDF. It deliberately leaves the two blank sticker widths unchanged and does not add the four additional products recovered by the new parser. Repair records and backup are stored privately in `/Users/jett/Documents/Lusso-App-Repairs/2026-11-24-mokum-widths/`.
