# Engine methodology (engine version 1.1.0)

All calculations are deterministic TypeScript in `src/engine` (no I/O, no clock, no randomness). Results are
preliminary sales estimates, not an engineered design.

**Geometry.** Roof plane = rectangle (length along the eave × width up the slope) or polygon (x,y metres).
Modules are packed on a grid in portrait and landscape; a module counts only if its rectangle grown by the edge
setback lies inside the outline (concave outlines handled) and does not touch an obstacle or maintenance
corridor. Module gap 2 cm, row gap 30 cm. Excluded area is sampled on a 5 cm grid. Capacity can never be negative.
Validation: tilt 0–90°, azimuth integer 0–359° (0 N, 90 E, 180 S, 270 W), dimensions > 0. Sources other than
tape/laser/drawing are flagged unconfirmed (a photo without scale is not a measurement).

**String screening.** Cold Voc at the minimum cell temperature and hot Vmp at the maximum, from datasheet
coefficients (Voc coefficient used as a documented proxy when the Vmp coefficient is missing). Checks: cold
string Voc ≤ min(inverter max DC, module max system voltage); hot string Vmp ≥ MPPT minimum; strings per MPPT;
MPPT current; DC/AC ratio ≤ datasheet maximum. Equal-length strings only. **Per-plane wiring (1.1):** each roof
plane (orientation) gets its own MPPT input(s) and is never mixed with another orientation on one MPPT; the number
of planes in use must not exceed the inverters' MPPT count, and spare MPPTs are spread to the plane with the most
strings per MPPT. Module counts are allocated to planes (best specific yield first) only in amounts that form equal
strings within the voltage window. Engineer sign-off still required.

**Yield.** Monthly kWh/kWp from PVGIS (server, cached, dataset/version recorded) or a manually entered, sourced
figure; plane production = kWp × specific yield × (1 − shading loss). DEMO synthetic yield is labelled DEMO.

**Energy balance.** With a full hourly year of load and PV: per hour self = min(PV, load), import, export, after
AC clipping and the **grid export limit** (0 = zero-export; surplus above the cap is curtailed and reported);
conservation PV_dc = PV_delivered + clipped + conversion loss + curtailed is checked. Without interval data a
zero-export site reports all surplus as curtailed; a partial cap gives an `EXPORT_SPLIT_UNVERIFIED` warning (savings
are unaffected because export earns nothing either way). With bills only: an explicitly UNVERIFIED scenario using a stated daytime
load share (default 50 %). Bills spread across months by day; missing months filled at the average daily use
(stated as an assumption). Unconfirmed OCR bills are excluded.

**Savings.** With interval data: annual bill(load) − bill(grid import), hour by hour for TOU (Asia/Ho_Chi_Minh
clock, reference non-leap year starting 1 January) and by calendar month for flat/tiered tariffs. With bills only:
bill(load) − bill(load − self) per month; TOU in the monthly path uses the average daytime band price. No export
revenue is ever counted.

**BESS.** `SOC_next = SOC + charge·ηc·dt − discharge/ηd·dt`, SOC and power limits, backup reserve, calendar
degradation, conservation check; out-of-range initial SOC is rejected (or clamped with a reason when asked).
**Hourly dispatch (1.1):** the battery bank (n identical units: capacity and power scale, SOC limits do not) is
simulated hour by hour over a year in self-consumption mode with the export cap applied after charging. Its saving is
bill(import without battery) − bill(import with battery) on the same hourly series. Without interval data the series
are synthetic (half-sine PV, day/night load split from the stated daytime share) and the result is **UNVERIFIED**.
Premium proposes a battery (a) for a stated backup objective (sized for critical load × hours from a reserve
band; dispatch savings reported on top), or (b) without a backup objective **only when measured interval data shows
a positive incremental NPV** (1–3 units tried); otherwise the explanation says why none is proposed.

**Finance.** Integer VND, rounding per line. CAPEX = equipment + labour + shipping + VAT + contingency − approved
discount. Cash flows: year-1 savings × price-escalation scenario × PV degradation − O&M (escalating) − inverter
replacement. NPV at the discount rate; IRR by bisection with root validation (not reported when the cash flow
**finance (1.1):** IRR is reported when NPV crosses zero exactly once between −99 % and 1000 % (scanned on a
geometric grid, refined by bisection and re-validated), so a negative replacement year no longer hides a unique IRR;
two or more roots are not reported. Battery savings are a separate stream that fades with the battery's degradation
and resets after the battery replacement year (default 10, at today's price); simple and discounted payback; sensitivity ±10/±20 % on yield, electricity price
and CAPEX (first-order: savings scale linearly).

**Options.** Every module × count that fits, with the cheapest valid inverter configuration (up to 4 identical
units), priced from the approved pricebook. Economy = shortest simple payback within budget (lowest-cost design
with a warning when nothing fits); Balanced = among designs with NPV ≥ 90 % of the best NPV, the one covering the most annual load on site
(self-sufficiency), i.e. it weighs self-use and NPV with an explicit constraint (least-negative NPV when none is
positive); Premium = largest valid array (+ battery per above). Each option carries the preliminary module layout per
plane, monthly PV vs load, yearly cash flows and sensitivity, which the UI charts and the PDF draws.

**Tests.** Golden tests for every edge case in `04_SOLAR_ENGINE.md` plus property-based tests (fast-check, fixed
seed): energy and battery conservation and bounds, export cap, packing never overlapping or leaving the setback
rectangle, stringable allocations, integer VND, NPV monotonic in the discount rate, IRR root, tiered bills
monotonic, Asia/Ho_Chi_Minh time round-trip, canonical-hash key-order independence, and whole-engine invariants.
Explanations state objective, constraints and missing data.

**Gates.** Missing/draft/expired/not-yet-valid/negative pricebook, missing SKU price, stale/unreviewed tariff,
no bills, no yield, invalid roof → options blocked. Quote issuance additionally requires recorded consent and
refuses DEMO inputs in production mode.
