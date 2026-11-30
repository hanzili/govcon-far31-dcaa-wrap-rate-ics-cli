import {
  centsToDollars,
  formatPct,
  formatUsdCents,
  formatWrap,
} from "./engine.mjs";

function csvCell(value) {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(rows) {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

function gaBaseLabel(method) {
  if (method === "tci") return "Total Cost Input (TCI)";
  if (method === "value_added") return "Value-Added (Excl. SubK/Materials/M&S)";
  return "Single-Element (Direct Labor Only)";
}

function ohBaseLabel(mode) {
  return mode === "dl_plus_fringe" ? "Direct Labor + Fringe" : "Direct Labor Only";
}

function statusBadge(status) {
  if (status === "pass") return "PASS";
  if (status === "in_progress") return "IN_PROGRESS";
  return "FAIL";
}

function settlementLabel(status) {
  if (status === "under_billed_claim") return "UNDER-BILLED (Gov Receivable)";
  if (status === "over_billed_refund") return "OVER-BILLED (Gov Refund Due)";
  if (status === "ffp_no_gov_trueup") return "FFP ($0 Gov True-Up)";
  return "BALANCED ($0.00)";
}

export function formatRatesMarkdown(result) {
  const { inputs, fringe, overheadOnsite, overheadOffsite, msHandling, ga, gaBaseBreakdown } =
    result;
  const lines = [
    `# GovCon FAR Part 31 Indirect Cost Rate Pools — ${inputs.companyName}`,
    "",
    `- **Fiscal Year:** ${inputs.fiscalYear} | **CAGE Code:** \`${inputs.cageCode || "N/A"}\``,
    `- **Rate Tier Structure:** \`${inputs.tierStructure}\` | **CAS 410 G&A Base:** ${gaBaseLabel(inputs.gaBaseMethod)} | **OH Base:** ${ohBaseLabel(inputs.overheadBaseMode)}`,
    `- **FAR 31.205-6(p) NDAA Exec Comp Cap:** ${formatUsdCents(inputs.execCompCapCents)} | **Total FAR 31.205 Unallowables Scrubbed:** **${formatUsdCents(result.totalUnallowableScrubbedCents)}** (Exec Cap Excess: ${formatUsdCents(result.totalExecCompExcessCents)})`,
    `- **CAS 405 Unallowable Direct Retained in G&A Base:** **${formatUsdCents(result.cas405DirectUnallowablesInGaBaseCents)}** | **Fringe Allocation Tie-Out:** ${formatUsdCents(result.fringeAllocationReconciledCents)} = ${formatUsdCents(fringe.allowablePoolCents)} (**$0.00 drift**)`,
    "",
    "## Indirect Cost Rate Pools (DCAA ICS Schedules B, C, D & E)",
    "",
    "| Indirect Cost Pool | Raw GL Pool | FAR 31 Scrubbed | Allowable Pool | Allocation Base | Raw GL Rate | **DCAA Allowable Rate** | Provisional Rate |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| **Fringe Benefits (Sched B/E)** | ${formatUsdCents(fringe.rawPoolCents)} | ${formatUsdCents(fringe.unallowableScrubbedCents)} | **${formatUsdCents(fringe.allowablePoolCents)}** | ${formatUsdCents(fringe.baseCents)} | ${formatPct(fringe.rawRate)} | **${formatPct(fringe.allowableRate)}** | ${formatPct(inputs.provisionalRates.fringeRate)} |`,
  ];

  if (inputs.tierStructure !== "2-tier") {
    const ohLabel =
      inputs.tierStructure === "4-tier"
        ? "On-Site Overhead (Sched C)"
        : "Unified Overhead (Sched C)";
    lines.push(
      `| **${ohLabel}** | ${formatUsdCents(overheadOnsite.rawPoolCents)} | ${formatUsdCents(overheadOnsite.unallowableScrubbedCents)} | **${formatUsdCents(overheadOnsite.allowablePoolCents)}** | ${formatUsdCents(overheadOnsite.baseCents)} | ${formatPct(overheadOnsite.rawRate)} | **${formatPct(overheadOnsite.allowableRate)}** | ${formatPct(inputs.provisionalRates.overheadOnsiteRate)} |`
    );
  }

  if (inputs.tierStructure === "4-tier") {
    lines.push(
      `| **Client-Site / Off-Site Overhead (Sched C)** | ${formatUsdCents(overheadOffsite.rawPoolCents)} | ${formatUsdCents(overheadOffsite.unallowableScrubbedCents)} | **${formatUsdCents(overheadOffsite.allowablePoolCents)}** | ${formatUsdCents(overheadOffsite.baseCents)} | ${formatPct(overheadOffsite.rawRate)} | **${formatPct(overheadOffsite.allowableRate)}** | ${formatPct(inputs.provisionalRates.overheadOffsiteRate)} |`
    );
    lines.push(
      `| **Material & Subcontract Handling (M&S)** | ${formatUsdCents(msHandling.rawPoolCents)} | ${formatUsdCents(msHandling.unallowableScrubbedCents)} | **${formatUsdCents(msHandling.allowablePoolCents)}** | ${formatUsdCents(msHandling.baseCents)} | ${formatPct(msHandling.rawRate)} | **${formatPct(msHandling.allowableRate)}** | ${formatPct(inputs.provisionalRates.msHandlingRate)} |`
    );
  }

  lines.push(
    `| **G&A Expense (${inputs.gaBaseMethod.toUpperCase()}, Sched B/E)** | ${formatUsdCents(ga.rawPoolCents)} | ${formatUsdCents(ga.unallowableScrubbedCents)} | **${formatUsdCents(ga.allowablePoolCents)}** | ${formatUsdCents(ga.baseCents)} | ${formatPct(ga.rawRate)} | **${formatPct(ga.allowableRate)}** | ${formatPct(inputs.provisionalRates.gaRate)} |`
  );

  lines.push(
    "",
    "## Penny-Reconciled Fringe Allocation (Largest-Remainder Method)",
    "",
    "| Labor Element | Allocated Allowable Fringe |",
    "| --- | ---: |",
    `| Direct Labor — On-Site | ${formatUsdCents(result.fringeAllocatedToDirectOnsiteCents)} |`,
    `| Direct Labor — Client-Site / Off-Site | ${formatUsdCents(result.fringeAllocatedToDirectOffsiteCents)} |`,
    `| Indirect Labor — On-Site / Unified Overhead | ${formatUsdCents(result.fringeAllocatedToOhOnsiteCents)} |`,
    `| Indirect Labor — Client-Site Overhead | ${formatUsdCents(result.fringeAllocatedToOhOffsiteCents)} |`,
    `| Indirect Labor — M&S Handling | ${formatUsdCents(result.fringeAllocatedToMsCents)} |`,
    `| Indirect Labor — G&A | ${formatUsdCents(result.fringeAllocatedToGaCents)} |`,
    `| **Total Reconciled Fringe ($0.00 Variance)** | **${formatUsdCents(result.fringeAllocationReconciledCents)}** |`,
    "",
    "## CAS 410 G&A Allocation Base Breakdown",
    "",
    "| Component | Amount (USD) |",
    "| --- | ---: |",
    `| Direct Labor (On-Site + Off-Site) | ${formatUsdCents(gaBaseBreakdown.directLaborCents)} |`,
    `| Allocated Direct Fringe | ${formatUsdCents(gaBaseBreakdown.directFringeCents)} |`,
    `| Applied Overhead (On-Site + Off-Site) | ${formatUsdCents(gaBaseBreakdown.appliedOverheadCents)} |`,
    `| Direct Subcontracts | ${formatUsdCents(gaBaseBreakdown.directSubcontractsCents)} |`,
    `| Direct Materials | ${formatUsdCents(gaBaseBreakdown.directMaterialsCents)} |`,
    `| Direct ODC & Travel | ${formatUsdCents(gaBaseBreakdown.directOdcTravelCents)} |`,
    `| Applied M&S Handling | ${formatUsdCents(gaBaseBreakdown.appliedMsCents)} |`,
    `| CAS 405 Unallowable Direct Retained in Base | ${formatUsdCents(gaBaseBreakdown.cas405UnallowableDirectCents)} |`,
    `| Excluded for Value-Added G&A Base | ${gaBaseBreakdown.excludedForValueAddedCents > 0 ? formatUsdCents(-gaBaseBreakdown.excludedForValueAddedCents) : "$0.00"} |`,
    `| **Total CAS 410 G&A Base (${inputs.gaBaseMethod.toUpperCase()})** | **${formatUsdCents(gaBaseBreakdown.totalGaBaseCents)}** |`
  );

  if (result.cas410SingleElementWarning) {
    lines.push(
      "",
      "> **WARNING (CAS 410 Single-Element Distortion):** Non-labor direct costs exceed 20% of total direct cost under a Single-Element (Direct Labor Only) G&A base. DCAA may challenge equity under CAS 410-50(d)."
    );
  }

  const scrubbedOnly = result.scrubbedLines.filter((l) => l.unallowableCents > 0);
  lines.push("", "## FAR 31.205 Unallowable Cost Scrub & CAS 405 Audit Trail", "");
  if (scrubbedOnly.length === 0) {
    lines.push("_No unallowable costs or executive compensation cap excesses detected._");
  } else {
    lines.push(
      "| Account | Description | Pool | FAR Citation | Raw GL | Allowable | **Scrubbed Unallowable** | CAS 405 Base Retained |",
      "| :---: | --- | :---: | --- | ---: | ---: | ---: | ---: |"
    );
    for (const l of scrubbedOnly) {
      lines.push(
        `| \`${l.item.accountCode}\` | ${l.item.description} | \`${l.item.pool}\` | ${l.item.farCitation} | ${formatUsdCents(l.item.amountCents)} | ${formatUsdCents(l.allowableCents)} | **${formatUsdCents(l.unallowableCents)}** | ${formatUsdCents(l.cas405BaseRetainedCents)} |`
      );
    }
  }

  return lines.join("\n");
}

export function formatWrapMarkdown(result) {
  const { inputs, wrapRates, pricedLaborCategories } = result;
  const lines = [
    `# GovCon Compounding Wrap Rates & LCAT Pricing — ${inputs.companyName}`,
    "",
    `- **Tier Structure:** \`${inputs.tierStructure}\` | **CAS 410 G&A Base:** \`${inputs.gaBaseMethod}\` | **OH Base:** \`${inputs.overheadBaseMode}\``,
    `- **Productive Hours / Yr:** ${inputs.productiveHoursPerYear} | **FAR 52.237-10 Uncompensated OT:** ${inputs.uncompensatedOtEnabled ? `ENABLED (${inputs.uncompensatedOtHoursPerYear} hrs, dilution factor ${wrapRates.uncompOtDilutionFactor.toFixed(4)}x)` : "Disabled"}`,
    "",
    "## Compounding Wrap Rate Multipliers",
    "",
    "| Pricing Basis | Cost Wrap | **Bill Wrap (w/ Default Fee)** | Default Fee % |",
    "| --- | ---: | ---: | ---: |",
    `| **On-Site Labor Compounding Wrap** | ${formatWrap(wrapRates.onsiteCostWrap)} | **${formatWrap(wrapRates.onsiteBillWrap)}** | ${formatPct(wrapRates.defaultFeePct)} |`,
    `| **Client-Site / Off-Site Labor Wrap** | ${formatWrap(wrapRates.offsiteCostWrap)} | **${formatWrap(wrapRates.offsiteBillWrap)}** | ${formatPct(wrapRates.defaultFeePct)} |`,
    `| **Subcontract / ODC Pass-Through Multiplier** | ${formatWrap(wrapRates.subkOdcCostMultiplier)} | **${formatWrap(wrapRates.subkOdcBillMultiplier)}** | ${formatPct(wrapRates.defaultFeePct)} |`,
    "",
    "## Proposal Labor Category (LCAT) Bill-Rate Build-Up",
    "",
    "| LCAT Title | Site | Type | Base $/hr | Fringe | Overhead | G&A | Total Cost/hr | Fee/hr | **Bill Rate/hr** | Eff. Wrap | Hours | **Extended Price** |",
    "| --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const r of pricedLaborCategories) {
    lines.push(
      `| ${r.input.title} | ${r.input.site} | ${r.input.contractType} | ${formatUsdCents(r.directHourlyRateCents)} | ${formatUsdCents(r.fringeHourlyCents)} | ${formatUsdCents(r.overheadHourlyCents)} | ${formatUsdCents(r.gaHourlyCents)} | ${formatUsdCents(r.totalCostHourlyCents)} | ${formatUsdCents(r.feeHourlyCents)} | **${formatUsdCents(r.proposedBillRateCents)}** | ${formatWrap(r.effectiveWrapMultiplier)} | ${r.input.proposedHours} | **${formatUsdCents(r.totalProposedPriceCents)}** |`
    );
  }

  lines.push(
    "",
    `- **Total Extended Proposal Cost:** ${formatUsdCents(result.totalProposalLaborCostCents)}`,
    `- **Total Extended Proposal Fee:** ${formatUsdCents(result.totalProposalFeeCents)}`,
    `- **Total Extended Proposal Price:** **${formatUsdCents(result.totalProposalLaborPriceCents)}** (Cost + Fee tie-out: **$0.00 variance**)`
  );

  return lines.join("\n");
}

export function formatIcsMarkdown(result) {
  const { inputs, contractIcsResults, glVarianceJe } = result;
  const lines = [
    `# DCAA ICS Schedule H / I Provisional vs. Actual Variance & ASC 606 GL JE — ${inputs.companyName}`,
    "",
    `- **Fiscal Year:** ${inputs.fiscalYear} | **Total True-Up Billed (Provisional):** ${formatUsdCents(result.totalProvisionalBilledCents)} | **Total Actual Claimable:** ${formatUsdCents(result.totalActualClaimableCents)}`,
    `- **Under-Billed Receivable Asset (1215):** **${formatUsdCents(result.totalUnderBilledReceivableCents)}** | **Over-Billed Refund Liability (2140):** **${formatUsdCents(result.totalOverBilledLiabilityCents)}** | **Net ICS Variance:** **${formatUsdCents(result.netIcsVarianceCents, true)}**`,
    `- **ASC 606 / FAR 52.216-7 GL JE Tie-Out:** DR ${formatUsdCents(glVarianceJe.totalDebitsCents)} = CR ${formatUsdCents(glVarianceJe.totalCreditsCents)} (**${glVarianceJe.isBalanced ? "BALANCED $0.00" : "UNBALANCED"}**)`,
    "",
    "## Schedule H / I Contract-Level True-Up",
    "",
    "| Contract # | Agency | Type | Site | Direct Cost | Prov. Indirects | Actual Indirects | Billed (Cum.) | Actual Claimable | **Sched I Variance** | Settlement Status |",
    "| --- | --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
  ];

  for (const c of contractIcsResults) {
    lines.push(
      `| \`${c.input.contractNumber}\` | ${c.input.agency} | ${c.input.contractType} | ${c.input.site} | ${formatUsdCents(c.totalDirectCostCents)} | ${formatUsdCents(c.provisionalIndirectsCents)} | ${formatUsdCents(c.actualIndirectsCents)} | ${formatUsdCents(c.billedCents)} | ${formatUsdCents(c.actualTotalClaimableCents)} | **${formatUsdCents(c.varianceCents, true)}** | ${settlementLabel(c.settlementStatus)} |`
    );
  }

  lines.push(
    "",
    `## Balanced $0.00 ASC 606 Indirect Rate Variance Accrual JE (\`${glVarianceJe.reference}\`, ${glVarianceJe.entryDate})`,
    "",
    "| Account | Account Name | Debit (USD) | Credit (USD) | Memo |",
    "| :---: | --- | ---: | ---: | --- |"
  );

  for (const l of glVarianceJe.lines) {
    lines.push(
      `| \`${l.accountCode}\` | ${l.accountName} | ${l.debitCents ? formatUsdCents(l.debitCents) : ""} | ${l.creditCents ? formatUsdCents(l.creditCents) : ""} | ${l.memo} |`
    );
  }

  lines.push(
    `| **TOTAL** | **Balanced Check ($0.00 variance) — ${glVarianceJe.isBalanced ? "BALANCED" : "UNBALANCED"}** | **${formatUsdCents(glVarianceJe.totalDebitsCents)}** | **${formatUsdCents(glVarianceJe.totalCreditsCents)}** | Gross Asset (1215) & Liability (2140) presentation |`
  );

  return lines.join("\n");
}

export function formatSf1408Markdown(result) {
  const { inputs, sf1408Summary } = result;
  const lines = [
    `# DCAA SF 1408 10-Point Pre-Award Accounting System Readiness — ${inputs.companyName}`,
    "",
    `- **Readiness Score:** **${sf1408Summary.readinessScorePct}%** (${sf1408Summary.passCount} Pass · ${sf1408Summary.inProgressCount} In Progress · ${sf1408Summary.failCount} Fail / ${sf1408Summary.totalCount} Criteria)`,
    `- **Audit Determination:** **${sf1408Summary.auditDetermination}**`,
    "",
    "| # | SF 1408 Criterion | FAR / DFARS Reference | Status | Remediation Action |",
    "| :---: | --- | --- | :---: | --- |",
  ];

  for (const item of inputs.sf1408Items) {
    lines.push(
      `| \`${item.id.toUpperCase()}\` | ${item.criterion} | ${item.farRef} | **${statusBadge(item.status)}** | ${item.status === "pass" ? "Compliant" : item.remediation} |`
    );
  }

  return lines.join("\n");
}

export function formatFullReportMarkdown(result) {
  return [
    formatRatesMarkdown(result),
    "",
    "---",
    "",
    formatWrapMarkdown(result),
    "",
    "---",
    "",
    formatIcsMarkdown(result),
    "",
    "---",
    "",
    formatSf1408Markdown(result),
    "",
    "---",
    "",
    "> *Non-CPA / Non-DCAA Disclaimer: Offline preparation working paper only — verify final indirect rates, FAR Part 31 allowability, CAS Disclosure Statements, and DCAA ICS schedules with a qualified GovCon CPA or government contracts counsel. Companion browser workbench: https://govcon.hanzilla.co · Toolkit: https://tools.hanzilla.co*",
  ].join("\n");
}

export function formatRatesCsv(result) {
  const { inputs, fringe, overheadOnsite, overheadOffsite, msHandling, ga } = result;
  const rows = [
    [
      "pool",
      "raw_pool_usd",
      "unallowable_scrubbed_usd",
      "indirect_labor_usd",
      "allocated_fringe_usd",
      "allowable_pool_usd",
      "allocation_base_usd",
      "raw_rate_pct",
      "allowable_rate_pct",
      "provisional_rate_pct",
    ],
    [
      "fringe",
      centsToDollars(fringe.rawPoolCents).toFixed(2),
      centsToDollars(fringe.unallowableScrubbedCents).toFixed(2),
      centsToDollars(fringe.indirectLaborCents).toFixed(2),
      centsToDollars(fringe.allocatedFringeCents).toFixed(2),
      centsToDollars(fringe.allowablePoolCents).toFixed(2),
      centsToDollars(fringe.baseCents).toFixed(2),
      (fringe.rawRate * 100).toFixed(4),
      (fringe.allowableRate * 100).toFixed(4),
      (inputs.provisionalRates.fringeRate * 100).toFixed(4),
    ],
    [
      inputs.tierStructure === "4-tier" ? "overhead_onsite" : "overhead_unified",
      centsToDollars(overheadOnsite.rawPoolCents).toFixed(2),
      centsToDollars(overheadOnsite.unallowableScrubbedCents).toFixed(2),
      centsToDollars(overheadOnsite.indirectLaborCents).toFixed(2),
      centsToDollars(overheadOnsite.allocatedFringeCents).toFixed(2),
      centsToDollars(overheadOnsite.allowablePoolCents).toFixed(2),
      centsToDollars(overheadOnsite.baseCents).toFixed(2),
      (overheadOnsite.rawRate * 100).toFixed(4),
      (overheadOnsite.allowableRate * 100).toFixed(4),
      (inputs.provisionalRates.overheadOnsiteRate * 100).toFixed(4),
    ],
    [
      "overhead_offsite",
      centsToDollars(overheadOffsite.rawPoolCents).toFixed(2),
      centsToDollars(overheadOffsite.unallowableScrubbedCents).toFixed(2),
      centsToDollars(overheadOffsite.indirectLaborCents).toFixed(2),
      centsToDollars(overheadOffsite.allocatedFringeCents).toFixed(2),
      centsToDollars(overheadOffsite.allowablePoolCents).toFixed(2),
      centsToDollars(overheadOffsite.baseCents).toFixed(2),
      (overheadOffsite.rawRate * 100).toFixed(4),
      (overheadOffsite.allowableRate * 100).toFixed(4),
      (inputs.provisionalRates.overheadOffsiteRate * 100).toFixed(4),
    ],
    [
      "ms_handling",
      centsToDollars(msHandling.rawPoolCents).toFixed(2),
      centsToDollars(msHandling.unallowableScrubbedCents).toFixed(2),
      centsToDollars(msHandling.indirectLaborCents).toFixed(2),
      centsToDollars(msHandling.allocatedFringeCents).toFixed(2),
      centsToDollars(msHandling.allowablePoolCents).toFixed(2),
      centsToDollars(msHandling.baseCents).toFixed(2),
      (msHandling.rawRate * 100).toFixed(4),
      (msHandling.allowableRate * 100).toFixed(4),
      (inputs.provisionalRates.msHandlingRate * 100).toFixed(4),
    ],
    [
      `ga_${inputs.gaBaseMethod}`,
      centsToDollars(ga.rawPoolCents).toFixed(2),
      centsToDollars(ga.unallowableScrubbedCents).toFixed(2),
      centsToDollars(ga.indirectLaborCents).toFixed(2),
      centsToDollars(ga.allocatedFringeCents).toFixed(2),
      centsToDollars(ga.allowablePoolCents).toFixed(2),
      centsToDollars(ga.baseCents).toFixed(2),
      (ga.rawRate * 100).toFixed(4),
      (ga.allowableRate * 100).toFixed(4),
      (inputs.provisionalRates.gaRate * 100).toFixed(4),
    ],
  ];
  return toCsv(rows);
}

export function formatWrapCsv(result) {
  const rows = [
    [
      "lcat_id",
      "title",
      "site",
      "contract_type",
      "annual_salary_usd",
      "hours_divisor",
      "direct_hourly_usd",
      "fringe_hourly_usd",
      "overhead_hourly_usd",
      "burdened_subtotal_usd",
      "ga_hourly_usd",
      "total_cost_hourly_usd",
      "fee_hourly_usd",
      "proposed_bill_rate_usd",
      "effective_wrap",
      "proposed_hours",
      "total_cost_extended_usd",
      "total_fee_extended_usd",
      "total_proposed_price_usd",
    ],
    ...result.pricedLaborCategories.map((r) => [
      r.input.id,
      r.input.title,
      r.input.site,
      r.input.contractType,
      centsToDollars(r.input.annualSalaryCents).toFixed(2),
      r.effectiveHoursDivisor,
      centsToDollars(r.directHourlyRateCents).toFixed(2),
      centsToDollars(r.fringeHourlyCents).toFixed(2),
      centsToDollars(r.overheadHourlyCents).toFixed(2),
      centsToDollars(r.burdenedSubtotalCents).toFixed(2),
      centsToDollars(r.gaHourlyCents).toFixed(2),
      centsToDollars(r.totalCostHourlyCents).toFixed(2),
      centsToDollars(r.feeHourlyCents).toFixed(2),
      centsToDollars(r.proposedBillRateCents).toFixed(2),
      r.effectiveWrapMultiplier.toFixed(4),
      r.input.proposedHours,
      centsToDollars(r.totalCostExtendedCents).toFixed(2),
      centsToDollars(r.totalFeeExtendedCents).toFixed(2),
      centsToDollars(r.totalProposedPriceCents).toFixed(2),
    ]),
  ];
  return toCsv(rows);
}

export function formatIcsCsv(result) {
  const rows = [
    [
      "contract_number",
      "agency",
      "contract_type",
      "site",
      "direct_cost_usd",
      "provisional_indirects_usd",
      "actual_indirects_usd",
      "billed_usd",
      "actual_claimable_usd",
      "schedule_i_variance_usd",
      "settlement_status",
    ],
    ...result.contractIcsResults.map((c) => [
      c.input.contractNumber,
      c.input.agency,
      c.input.contractType,
      c.input.site,
      centsToDollars(c.totalDirectCostCents).toFixed(2),
      centsToDollars(c.provisionalIndirectsCents).toFixed(2),
      centsToDollars(c.actualIndirectsCents).toFixed(2),
      centsToDollars(c.billedCents).toFixed(2),
      centsToDollars(c.actualTotalClaimableCents).toFixed(2),
      centsToDollars(c.varianceCents).toFixed(2),
      c.settlementStatus,
    ]),
  ];
  return toCsv(rows);
}

export function formatGlJeCsv(result) {
  const { glVarianceJe } = result;
  const rows = [
    ["entry_date", "reference", "account_code", "account_name", "debit_usd", "credit_usd", "memo"],
    ...glVarianceJe.lines.map((l) => [
      glVarianceJe.entryDate,
      glVarianceJe.reference,
      l.accountCode,
      l.accountName,
      centsToDollars(l.debitCents).toFixed(2),
      centsToDollars(l.creditCents).toFixed(2),
      l.memo,
    ]),
  ];
  return toCsv(rows);
}

export function formatSf1408Csv(result) {
  const rows = [
    ["id", "criterion", "far_ref", "status", "remediation"],
    ...result.inputs.sf1408Items.map((i) => [
      i.id,
      i.criterion,
      i.farRef,
      i.status,
      i.remediation,
    ]),
  ];
  return toCsv(rows);
}
