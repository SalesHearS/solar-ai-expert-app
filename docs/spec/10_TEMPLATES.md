# INPUT SCHEMAS AND REPORT TEMPLATE

Equipment catalog CSV:
`sku,category,brand,model,manufacturer,datasheet_url,version,effective_from,effective_to,unit,stc_wp,length_mm,width_mm,voc_v,vmp_v,isc_a,imp_a,temp_coeff_voc_pct_c,max_system_voltage_v,notes`

Pricebook CSV:
`pricebook_id,version,sku,currency,unit_cost,unit_sell,vat_rate,labor_cost,shipping_cost,valid_from,valid_to,approved_by,approval_timestamp,source_document`

Bills CSV:
`customer_id,site_id,period_start,period_end,kwh,total_vnd,tariff_id,source_document,confirmed_by,confirmed_at`

Interval load CSV:
`site_id,timestamp_iso,interval_minutes,energy_kwh,quality_flag,source`

PDF sections: report ID/date/sales/site; roof measurements and confidence; billing/tariff/profile; three scenarios and BOM; 12-month yield where sourced; self-use and financials where supportable; technical/legal risks; quote validity and approvals; snapshot hash and assumptions.

Disclaimer: "This is a preliminary advisory design and quotation based on information available at the issue date. It does not replace on-site verification, structural assessment, detailed electrical engineering, fire safety review or approval for grid interconnection. Prices and projected energy output may change following verification of equipment, site conditions and commercial terms."

Do not populate real equipment prices, tax rates, tariff bands, legal export eligibility or company discount policies without approved source documents.
