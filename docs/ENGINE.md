# Engine methodology (engine version 1.0.0)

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
MPPT current; DC/AC ratio ≤ datasheet maximum. Equal-length strings only. Engineer sign-off still required.

**Yield.** Monthly kWh/kWp from PVGIS (server, cached, dataset/version recorded) or a manually entered, sourced
figure; plane production = kWp × specific yield × (1 − shading loss). DEMO synthetic yield is labelled DEMO.

**Energy balance.** With a full hourly year of load and PV: per hour self = min(PV, load), import, export, after
AC clipping; conservation is checked. With bills only: an explicitly UNVERIFIED scenario using a stated daytime
load share (default 50 %). Bills spread across months by day; missing months filled at the average daily use
(stated as an assumption). Unconfirmed OCR bills are excluded.

**Savings.** bill(load) − bill(load − self) per month with the tariff's tiers and VAT (flat and tiered); TOU in
the monthly path uses the average daytime band price. No export revenue is ever counted.

**BESS.** `SOC_next = SOC + charge·ηc·dt − discharge/ηd·dt`, SOC and power limits, backup reserve, calendar
degradation, conservation check; out-of-range initial SOC is rejected (or clamped with a reason when asked).
Premium proposes a battery only for a stated backup objective with critical load and hours (sizing screen).

**Finance.** Integer VND, rounding per line. CAPEX = equipment + labour + shipping + VAT + contingency − approved
discount. Cash flows: year-1 savings × price-escalation scenario × PV degradation − O&M (escalating) − inverter
replacement. NPV at the discount rate; IRR by bisection with root validation (not reported when the cash flow
changes sign more than once); simple and discounted payback; sensitivity ±10/±20 % on yield, electricity price
and CAPEX (first-order: savings scale linearly).

**Options.** Every module × count that fits, with the cheapest valid inverter configuration (up to 4 identical
units), priced from the approved pricebook. Economy = shortest simple payback within budget (lowest-cost design
with a warning when nothing fits); Balanced = highest NPV; Premium = largest valid array (+ battery per above).
Explanations state objective, constraints and missing data.

**Gates.** Missing/draft/expired/not-yet-valid/negative pricebook, missing SKU price, stale/unreviewed tariff,
no bills, no yield, invalid roof → options blocked. Quote issuance additionally requires recorded consent and
refuses DEMO inputs in production mode.
