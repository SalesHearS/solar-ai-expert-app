# SOLAR PV, BESS AND FINANCIAL CALCULATION SPECIFICATION

## Inputs
RoofPlane: measured/map/vision source, polygon or dimensions, tilt [0,90], azimuth [0,359] where 0=N,90=E,180=S,270=W; obstructions, setbacks, paths, roof material, height, shading and confidence. Module: length/width, STC Wp, Voc/Vmp/Isc/Imp, temperature coefficients, max system voltage, datasheet/version. Inverter: AC kW, MPPT window, current/voltage limits, phase, efficiency, datasheet. BESS: usable kWh, SOC limits, charge/discharge kW, efficiency, reserve and degradation. Tariff: customer category, TOU bands, taxes, source/effective date. Load: hourly/15-min intervals or monthly bills.

## Geometry and DC sizing
Usable geometry = roof polygon minus obstacles, setbacks and maintenance corridors. Count modules by actual dimensions/orientation and packing constraints, not merely floor(area/module_area). `Pdc_kWp = sum(module_STC_Wp)/1000`. Validate DC/AC ratio against the specific inverter datasheet and project requirements. Check cold Voc, hot Vmp, MPPT current/voltage, string count, DC/AC protection, grounding, lightning, roof load, fire safety and interconnection before engineer sign-off.

## Yield and energy balance
Use PVGIS by lat/lon, tilt, azimuth and loss; record API/dataset version, time, inputs and cache key. Handle downtime with UNVERIFIED state. With interval data and no BESS: `self_t = min(PV_t, load_t)`, `grid_import_t = max(load_t-PV_t,0)`, `grid_export_t = max(PV_t-load_t,0)`, after inverter clipping/limits. Monthly kWh alone is insufficient for a verified self-consumption ratio.

## BESS
Simulate `SOC_next = SOC + charge_kW*eta_charge*dt - discharge_kW/eta_discharge*dt`, with min/max SOC, power limits, backup reserve, degradation and energy conservation. Propose battery only if customer objective and measured benefits justify it.

## Finance
CAPEX = versioned BOM + labor + shipping + accessories + applicable taxes + contingency - approved discount. Include OPEX, inverter/BESS replacement, PV degradation, discount rate and explicitly labeled electricity-price escalation scenarios. NPV = sum(CF_t/(1+r)^t) - initial CAPEX; compute IRR with root validation, simple and discounted payback, and sensitivity ±10%/±20% for yield, electricity price and CAPEX. No export-sale revenue unless legal eligibility, tariff and contract are verified.

## Candidate ranking
Economy optimizes under budget; Balanced weighs self-use and NPV; Premium considers resilience/expansion. Generate valid candidates and explain objective/constraints. Three arbitrary capacity fractions are demonstration scenarios, not proven optimization.

## Golden tests
Zero/negative roof, tilt 91, azimuth 360, obstacles larger than roof, panel packing, MPPT mismatch, cold Voc exceedance, zero load, PV>load, BESS SOC boundaries, energy conservation, stale/negative price, quote immutability, PVGIS timeout, missing bill, timezone handling and financial rounding.
