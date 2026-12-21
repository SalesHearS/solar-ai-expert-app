# ENGLISH-FIRST MOBILE UI AND FORM SPECIFICATION

Use a seven-step wizard: (1) customer and consent, (2) site and GPS, (3) multiple roof planes and obstacles, (4) bills and load, (5) objectives/budget/backup, (6) three technical-financial options, (7) quotation/CRM/follow-up. Each step has clear validation, units, Save Draft, progress and provenance.

Lead: name, phone, email, address, contact, consent, lead source, owner, notes. Site: Maps URL, lat [-90,90], lon [-180,180], building type. Roof: measured dimensions >0 or valid polygon, tilt [0,90], azimuth [0,359], material, obstacles, maintenance path, height, shade, photo and measurement source. Utility: period, kWh ≥0, amount ≥0, tariff version, phase, shifts, days off and optional CSV. Goals: budget, savings/backup priority, critical load kW, backup hours and expansion. Options: equipment, modules, kWp, inverter, PVGIS source, yield, self-use confidence, CAPEX, NPV/payback where supported. Quote: report ID, version, approvals, validity, tasks and follow-up date.

Support importing existing company PDF/DOCX quote templates and CSV/XLSX catalog/pricebooks, with human-confirmed field mapping. OCR is an aid, not the final source of truth. Design localization keys now; display English until localization is requested. Responsive down to 320px; accessible labels, keyboard focus, 44px tap targets and no hidden critical errors.
