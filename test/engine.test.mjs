import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  allocateProportionallyCents,
  centsToDollars,
  computeGovConModel,
  computeWrapMultiplier,
  formatCompactUsdCents,
  formatPct,
  formatUsdCents,
  formatWrap,
  normalizeGovConInputs,
  priceLaborCategory,
  scrubCostItem,
  toCents,
} from "../src/engine.mjs";
import { GOVCON_PRESETS, PRESET_IDS, getPresetById } from "../src/presets.mjs";
import {
  formatFullReportMarkdown,
  formatGlJeCsv,
  formatIcsCsv,
  formatRatesCsv,
  formatSf1408Csv,
  formatWrapCsv,
} from "../src/formatters.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "cli.mjs");

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    ...options,
  });
}

function clonePreset(id) {
  return structuredClone(getPresetById(id).inputs);
}

describe("1. Integer-Cent & Formatting Utilities", () => {
  it("converts numeric and formatted USD strings to exact integer cents", () => {
    assert.equal(toCents(19.99), 1999);
    assert.equal(toCents(0.1 + 0.2), 30);
    assert.equal(toCents("$695,000.00"), 695_000_00);
    assert.equal(toCents(Number.NaN), 0);
    assert.equal(centsToDollars(123456), 1234.56);
  });

  it("formats USD cents, compact USD, percentages, and wrap multipliers", () => {
    assert.equal(formatUsdCents(125050), "$1,250.50");
    assert.equal(formatUsdCents(-4200), "-$42.00");
    assert.equal(formatUsdCents(4200, true), "+$42.00");
    assert.equal(formatCompactUsdCents(2_500_000_00), "$2.50M");
    assert.equal(formatCompactUsdCents(45_000_00), "$45.0K");
    assert.equal(formatCompactUsdCents(750_00), "$750");
    assert.equal(formatPct(0.35426), "35.43%");
    assert.equal(formatWrap(1.98456), "1.9846x");
  });

  it("allocates Fringe proportionally with exact $0.00 largest-remainder penny reconciliation", () => {
    const allocated = allocateProportionallyCents(100_00, [1, 1, 1]);
    assert.equal(allocated.reduce((a, b) => a + b, 0), 100_00);
    assert.deepEqual(allocated, [3334, 3333, 3333]);
  });

  it("handles zero total or zero weights cleanly in proportional allocation", () => {
    assert.deepEqual(allocateProportionallyCents(0, [10, 20]), [0, 0]);
    assert.deepEqual(allocateProportionallyCents(5000, [0, 0, 0]), [0, 0, 0]);
  });

  it("preserves exact sign and sum for negative proportional allocations", () => {
    const alloc = allocateProportionallyCents(-100, [1, 1, 1]);
    assert.equal(alloc.reduce((a, b) => a + b, 0), -100);
    assert.deepEqual(alloc, [-34, -33, -33]);
  });
});

describe("2. FAR Part 31 / FAR 31.205 Unallowable Scrub & CAS 405", () => {
  it("scrubs 100% of expressly unallowable indirect costs (alcohol, entertainment, lobbying)", () => {
    const scrubbed = scrubCostItem(
      {
        id: "t1",
        accountCode: "9110",
        description: "Entertainment",
        pool: "ga",
        amountCents: 46_500_00,
        allowable: false,
        farCitation: "FAR 31.205-14",
      },
      671_000_00
    );
    assert.equal(scrubbed.allowableCents, 0);
    assert.equal(scrubbed.unallowableCents, 46_500_00);
    assert.equal(scrubbed.cas405BaseRetainedCents, 0);
  });

  it("caps FAR 31.205-6(p) executive comp and scrubs ONLY excess above NDAA cap", () => {
    const scrubbed = scrubCostItem(
      {
        id: "exec1",
        accountCode: "8100",
        description: "CEO Comp",
        pool: "ga",
        amountCents: 765_000_00,
        allowable: true,
        farCitation: "FAR 31.205-6(p)",
        isExecCompCap: true,
        execCount: 1,
      },
      671_000_00
    );
    assert.equal(scrubbed.allowableCents, 671_000_00);
    assert.equal(scrubbed.unallowableCents, 94_000_00);
  });

  it("applies FAR 31.205-6(p) cap across multiple executives via execCount", () => {
    const scrubbed = scrubCostItem(
      {
        id: "exec2",
        accountCode: "8100",
        description: "Two Execs",
        pool: "ga",
        amountCents: 1_460_000_00,
        allowable: true,
        farCitation: "FAR 31.205-6(p)",
        isExecCompCap: true,
        execCount: 2,
      },
      671_000_00
    );
    assert.equal(scrubbed.allowableCents, 1_342_000_00);
    assert.equal(scrubbed.unallowableCents, 118_000_00);
  });

  it("allows 100% of executive comp when below statutory NDAA cap", () => {
    const scrubbed = scrubCostItem(
      {
        id: "exec3",
        accountCode: "8100",
        description: "Modest CEO",
        pool: "ga",
        amountCents: 350_000_00,
        allowable: true,
        farCitation: "FAR 31.205-6(p)",
        isExecCompCap: true,
        execCount: 1,
      },
      671_000_00
    );
    assert.equal(scrubbed.allowableCents, 350_000_00);
    assert.equal(scrubbed.unallowableCents, 0);
  });

  it("retains direct_unallowable costs inside G&A base per CAS 405", () => {
    const scrubbed = scrubCostItem(
      {
        id: "du1",
        accountCode: "9500",
        description: "Excess Direct Travel",
        pool: "direct_unallowable",
        amountCents: 48_000_00,
        allowable: false,
        farCitation: "CAS 405",
      },
      671_000_00
    );
    assert.equal(scrubbed.allowableCents, 0);
    assert.equal(scrubbed.unallowableCents, 48_000_00);
    assert.equal(scrubbed.cas405BaseRetainedCents, 48_000_00);
  });

  it("lowers G&A rate when CAS 405 unallowable direct costs are retained in G&A denominator", () => {
    const rWith = computeGovConModel(clonePreset("dod_3tier_tci"));
    const withoutCas405 = clonePreset("dod_3tier_tci");
    withoutCas405.costItems = withoutCas405.costItems.filter(
      (c) => c.pool !== "direct_unallowable"
    );
    const rWithout = computeGovConModel(withoutCas405);
    assert.equal(rWith.cas405DirectUnallowablesInGaBaseCents, 48_000_00);
    assert.equal(rWith.ga.baseCents - rWithout.ga.baseCents, 48_000_00);
    assert.ok(rWith.ga.allowableRate < rWithout.ga.allowableRate);
  });

  it("produces lower scrubbed allowable G&A rate than raw unscrubbed GL G&A rate", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    assert.equal(res.totalExecCompExcessCents, 94_000_00);
    assert.equal(res.totalUnallowableScrubbedCents, 332_600_00);
    assert.ok(res.ga.allowableRate < res.ga.rawRate);
  });
});

describe("3. 2-Tier, 3-Tier & 4-Tier Indirect Pools and CAS 410 G&A Bases", () => {
  it("reconciles allocated Fringe cents to exact allowable Fringe pool ($0.00 drift) across all tiers", () => {
    for (const tier of ["2-tier", "3-tier", "4-tier"]) {
      const inp = clonePreset("cyber_4tier_va");
      inp.tierStructure = tier;
      const res = computeGovConModel(inp);
      assert.equal(res.fringeAllocationReconciledCents, res.fringe.allowablePoolCents);
    }
  });

  it("conserves 100% of total indirect labor when switching across 2-tier, 3-tier, and 4-tier", () => {
    const inp4 = clonePreset("cyber_4tier_va");
    const r4 = computeGovConModel(inp4);
    const r3 = computeGovConModel({ ...inp4, tierStructure: "3-tier" });
    const r2 = computeGovConModel({ ...inp4, tierStructure: "2-tier" });

    assert.equal(r4.totalIndirectLaborCents, r3.totalIndirectLaborCents);
    assert.equal(r3.totalIndirectLaborCents, r2.totalIndirectLaborCents);
    assert.equal(r2.overheadOnsite.allowableRate, 0);
    assert.equal(r2.overheadOffsite.allowableRate, 0);
    assert.equal(r2.msHandling.allowableRate, 0);
    assert.equal(r3.msHandling.allowableRate, 0);
  });

  it("computes lower Client-Site Overhead than On-Site Overhead in 4-tier cyber preset", () => {
    const res = computeGovConModel(clonePreset("cyber_4tier_va"));
    assert.ok(res.overheadOnsite.allowableRate > res.overheadOffsite.allowableRate);
    assert.ok(res.msHandling.allowableRate > 0);
    assert.ok(res.wrapRates.offsiteBillWrap < res.wrapRates.onsiteBillWrap);
  });

  it("excludes Subcontracts, Direct Materials, and M&S from CAS 410 Value-Added G&A base", () => {
    const inpTci = clonePreset("cyber_4tier_va");
    inpTci.gaBaseMethod = "tci";
    const rTci = computeGovConModel(inpTci);

    const inpVa = clonePreset("cyber_4tier_va");
    inpVa.gaBaseMethod = "value_added";
    const rVa = computeGovConModel(inpVa);

    const expectedExcluded =
      inpVa.directSubcontractsCents +
      inpVa.directMaterialsCents +
      rVa.msHandling.allowablePoolCents;

    assert.equal(rVa.gaBaseBreakdown.excludedForValueAddedCents, expectedExcluded);
    assert.equal(rTci.ga.baseCents - rVa.ga.baseCents, expectedExcluded);
    assert.ok(rVa.ga.allowableRate > rTci.ga.allowableRate);
    assert.ok(rVa.wrapRates.subkOdcCostMultiplier < rTci.wrapRates.subkOdcCostMultiplier);
  });

  it("flags CAS 410 Single-Element distortion warning when non-labor exceeds 20% of direct cost", () => {
    const inp = clonePreset("cyber_4tier_va");
    inp.gaBaseMethod = "single_element";
    const res = computeGovConModel(inp);
    assert.equal(res.ga.baseCents, res.totalDirectLaborCents);
    assert.equal(res.cas410SingleElementWarning, true);
  });

  it("clears CAS 410 Single-Element warning when firm is predominantly direct labor (<=20% non-labor)", () => {
    const inp = clonePreset("dod_3tier_tci");
    inp.gaBaseMethod = "single_element";
    inp.directSubcontractsCents = 0;
    inp.directMaterialsCents = 0;
    inp.directOdcTravelCents = 50_000_00;
    const res = computeGovConModel(inp);
    assert.equal(res.cas410SingleElementWarning, false);
  });

  it("increases headline Overhead rate under dl_only base while preserving compounding cost wrap", () => {
    const inpF = clonePreset("dod_3tier_tci");
    inpF.overheadBaseMode = "dl_plus_fringe";
    const rF = computeGovConModel(inpF);

    const inpDl = clonePreset("dod_3tier_tci");
    inpDl.overheadBaseMode = "dl_only";
    const rDl = computeGovConModel(inpDl);

    assert.ok(rDl.overheadOnsite.allowableRate > rF.overheadOnsite.allowableRate);
    assert.ok(Math.abs(rDl.wrapRates.onsiteCostWrap - rF.wrapRates.onsiteCostWrap) < 0.0005);
  });
});

describe("4. Compounding Wrap Rate & Proposal LCAT Pricing Engine", () => {
  it("computes exact compounding wrap formula (1+F)*(1+OH)*(1+GA)*(1+Fee)", () => {
    const { costWrap, billWrap } = computeWrapMultiplier(
      0.35,
      0.4,
      0.12,
      0.08,
      "dl_plus_fringe",
      "tci"
    );
    assert.ok(Math.abs(costWrap - 1.35 * 1.4 * 1.12) < 1e-10);
    assert.ok(Math.abs(billWrap - 1.35 * 1.4 * 1.12 * 1.08) < 1e-10);
  });

  it("computes exact non-compounding OH wrap under dl_only overhead base", () => {
    const { costWrap } = computeWrapMultiplier(0.35, 0.54, 0.12, 0.08, "dl_only", "tci");
    assert.ok(Math.abs(costWrap - (1 + 0.35 + 0.54) * 1.12) < 1e-10);
  });

  it("computes non-compounding G&A wrap under CAS 410 single_element base", () => {
    const { costWrap } = computeWrapMultiplier(
      0.3,
      0.4,
      0.2,
      0.08,
      "dl_plus_fringe",
      "single_element"
    );
    assert.ok(Math.abs(costWrap - (1.3 * 1.4 + 0.2)) < 1e-10);
  });

  it("prices an LCAT from annual salary / 1,920 through Fringe, OH, G&A & Fee to exact cents", () => {
    const inp = clonePreset("dod_3tier_tci");
    inp.productiveHoursPerYear = 1920;
    inp.uncompensatedOtEnabled = false;
    const priced = priceLaborCategory(
      {
        id: "test_lc",
        title: "Engineer",
        site: "onsite",
        contractType: "CPFF",
        annualSalaryCents: 192_000_00,
        targetFeePct: 0.1,
        proposedHours: 1000,
      },
      {
        fringeRate: 0.3,
        ohOnsiteRate: 0.4,
        ohOffsiteRate: 0.1,
        gaRate: 0.1,
      },
      inp
    );
    assert.equal(priced.directHourlyRateCents, 100_00);
    assert.equal(priced.fringeHourlyCents, 30_00);
    assert.equal(priced.overheadHourlyCents, 52_00);
    assert.equal(priced.burdenedSubtotalCents, 182_00);
    assert.equal(priced.gaHourlyCents, 18_20);
    assert.equal(priced.totalCostHourlyCents, 200_20);
    assert.equal(priced.feeHourlyCents, 20_02);
    assert.equal(priced.proposedBillRateCents, 220_22);
    assert.equal(priced.totalProposedPriceCents, 220_220_00);
  });

  it("dilutes direct hourly rate under FAR 52.237-10 Uncompensated Overtime", () => {
    const inpNoOt = clonePreset("gsa_tm_ffp_mix");
    inpNoOt.uncompensatedOtEnabled = false;
    const rNoOt = computeGovConModel(inpNoOt);

    const inpOt = clonePreset("gsa_tm_ffp_mix");
    inpOt.uncompensatedOtEnabled = true;
    inpOt.uncompensatedOtHoursPerYear = 2112;
    const rOt = computeGovConModel(inpOt);

    assert.ok(
      rOt.pricedLaborCategories[0].directHourlyRateCents <
        rNoOt.pricedLaborCategories[0].directHourlyRateCents
    );
    assert.ok(rOt.wrapRates.uncompOtDilutionFactor < 1);
    assert.equal(rOt.wrapRates.effectiveHoursDivisor, 2112);
  });

  it("reconciles total proposal labor price = total cost + total fee across all presets", () => {
    for (const preset of GOVCON_PRESETS) {
      const res = computeGovConModel(preset.inputs);
      assert.equal(
        res.totalProposalLaborPriceCents,
        res.totalProposalLaborCostCents + res.totalProposalFeeCents
      );
    }
  });
});

describe("5. Provisional Billing Rate (PBR) vs Actual ICS Variance & Balanced GL JE", () => {
  it("computes $0.00 Schedule I Government true-up on FFP contracts", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    const ffp = res.contractIcsResults.find((c) => c.input.contractType === "FFP");
    assert.ok(ffp);
    assert.equal(ffp.varianceCents, 0);
    assert.equal(ffp.settlementStatus, "ffp_no_gov_trueup");
  });

  it("trues up ONLY SubK/ODC indirect burden on T&M contracts (FAR 52.232-7)", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    const tm = res.contractIcsResults.find((c) => c.input.contractType === "TM");
    assert.ok(tm);
    const expectedNonLabor = tm.input.subcontractsCents + tm.input.odcMaterialsCents;
    assert.equal(tm.actualTotalClaimableCents, expectedNonLabor + tm.actualIndirectsCents);
  });

  it("flags Over-Billing Refund Liability when Provisional Rates exceed Actual ICS Rates", () => {
    const inp = clonePreset("dod_3tier_tci");
    inp.provisionalRates = {
      fringeRate: 0.45,
      overheadOnsiteRate: 0.55,
      overheadOffsiteRate: 0.25,
      msHandlingRate: 0.05,
      gaRate: 0.25,
    };
    inp.contracts = [{ ...inp.contracts[0], contractType: "CPFF", autoBillAtProvisional: true }];
    const res = computeGovConModel(inp);
    assert.ok(res.contractIcsResults[0].varianceCents < 0);
    assert.equal(res.contractIcsResults[0].settlementStatus, "over_billed_refund");
    assert.ok(res.totalOverBilledLiabilityCents > 0);
    assert.equal(res.totalUnderBilledReceivableCents, 0);
    assert.equal(res.glVarianceJe.isBalanced, true);
    assert.equal(res.glVarianceJe.totalDebitsCents, res.glVarianceJe.totalCreditsCents);
  });

  it("flags Under-Billing Claim Receivable when Actual ICS Rates exceed Provisional Rates", () => {
    const inp = clonePreset("dod_3tier_tci");
    inp.provisionalRates = {
      fringeRate: 0.2,
      overheadOnsiteRate: 0.2,
      overheadOffsiteRate: 0.05,
      msHandlingRate: 0.01,
      gaRate: 0.05,
    };
    inp.contracts = [{ ...inp.contracts[0], contractType: "CPFF", autoBillAtProvisional: true }];
    const res = computeGovConModel(inp);
    assert.ok(res.contractIcsResults[0].varianceCents > 0);
    assert.equal(res.contractIcsResults[0].settlementStatus, "under_billed_claim");
    assert.ok(res.totalUnderBilledReceivableCents > 0);
    assert.equal(res.totalOverBilledLiabilityCents, 0);
    assert.equal(res.glVarianceJe.isBalanced, true);
  });

  it("presents Under-Billed Receivable Asset (1215) and Over-Billed Liability (2140) GROSS and balances to $0.00", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    assert.ok(res.totalUnderBilledReceivableCents > 0);
    assert.ok(res.totalOverBilledLiabilityCents > 0);
    assert.ok(res.glVarianceJe.lines.some((l) => l.accountCode === "1215"));
    assert.ok(res.glVarianceJe.lines.some((l) => l.accountCode === "2140"));
    assert.equal(res.glVarianceJe.isBalanced, true);
    assert.equal(res.glVarianceJe.totalDebitsCents, res.glVarianceJe.totalCreditsCents);
  });

  it("produces balanced $0.00 GL JE when Provisional Rates exactly equal Actual ICS Rates", () => {
    const inp = clonePreset("dod_3tier_tci");
    const first = computeGovConModel(inp);
    inp.provisionalRates = {
      fringeRate: first.fringe.allowableRate,
      overheadOnsiteRate: first.overheadOnsite.allowableRate,
      overheadOffsiteRate: first.overheadOffsite.allowableRate,
      msHandlingRate: first.msHandling.allowableRate,
      gaRate: first.ga.allowableRate,
    };
    inp.contracts = inp.contracts.map((c) => ({ ...c, autoBillAtProvisional: true }));
    const exact = computeGovConModel(inp);
    assert.equal(exact.netIcsVarianceCents, 0);
    assert.equal(exact.glVarianceJe.isBalanced, true);
    assert.equal(exact.glVarianceJe.totalDebitsCents, 0);
    assert.equal(exact.glVarianceJe.totalCreditsCents, 0);
  });

  it("runs all 4 presets cleanly with balanced GL JEs, positive rates, and zero fringe drift", () => {
    assert.equal(GOVCON_PRESETS.length, 4);
    for (const preset of GOVCON_PRESETS) {
      const res = computeGovConModel(preset.inputs);
      assert.ok(res.fringe.allowableRate > 0);
      assert.ok(res.ga.allowableRate > 0);
      assert.ok(res.wrapRates.onsiteBillWrap > 1);
      assert.equal(res.glVarianceJe.isBalanced, true);
      assert.equal(res.glVarianceJe.totalDebitsCents, res.glVarianceJe.totalCreditsCents);
      assert.equal(res.fringeAllocationReconciledCents, res.fringe.allowablePoolCents);
    }
  });
});

describe("6. DCAA SF 1408 10-Point Readiness & Input Normalization", () => {
  it("flags Inadequate determination immediately if any SF 1408 criterion is Fail", () => {
    const res = computeGovConModel(clonePreset("sbir_2tier_startup"));
    assert.equal(res.sf1408Summary.failCount, 2);
    assert.match(res.sf1408Summary.auditDetermination, /Inadequate/);
  });

  it("awards 100% Adequate / Audit-Ready when all 10 criteria pass", () => {
    const res = computeGovConModel(clonePreset("cyber_4tier_va"));
    assert.equal(res.sf1408Summary.passCount, 10);
    assert.equal(res.sf1408Summary.readinessScorePct, 100);
    assert.equal(res.sf1408Summary.auditDetermination, "Adequate / Audit-Ready");
  });

  it("flags Conditional status when zero criteria fail but some are in_progress", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    assert.equal(res.sf1408Summary.failCount, 0);
    assert.equal(res.sf1408Summary.inProgressCount, 2);
    assert.equal(res.sf1408Summary.readinessScorePct, 90);
    assert.match(res.sf1408Summary.auditDetermination, /Conditional/);
  });

  it("normalizes both raw inputs and wrapped { preset, inputs } payloads", () => {
    const sample = getPresetById("dod_3tier_tci");
    const wrappedNorm = normalizeGovConInputs({ preset: sample.id, inputs: sample.inputs });
    const rawNorm = normalizeGovConInputs(sample.inputs);
    assert.deepEqual(wrappedNorm, rawNorm);
  });

  it("rejects invalid tierStructure, gaBaseMethod, and overheadBaseMode in normalizeGovConInputs", () => {
    assert.throws(() => normalizeGovConInputs({ tierStructure: "5-tier" }), /Invalid tierStructure/);
    assert.throws(() => normalizeGovConInputs({ gaBaseMethod: "magic" }), /Invalid gaBaseMethod/);
    assert.throws(
      () => normalizeGovConInputs({ overheadBaseMode: "bad_mode" }),
      /Invalid overheadBaseMode/
    );
  });

  it("generates complete Markdown and RFC-4180 CSV exports from formatters", () => {
    const res = computeGovConModel(clonePreset("dod_3tier_tci"));
    const md = formatFullReportMarkdown(res);
    assert.match(md, /Aegis Federal Systems LLC/);
    assert.match(md, /BALANCED \$0\.00/);
    assert.match(formatRatesCsv(res), /^pool,raw_pool_usd/);
    assert.match(formatWrapCsv(res), /^lcat_id,title/);
    assert.match(formatIcsCsv(res), /^contract_number,agency/);
    assert.match(formatGlJeCsv(res), /^entry_date,reference,account_code/);
    assert.match(formatSf1408Csv(res), /^id,criterion,far_ref/);
  });
});

describe("7. Zero-Dependency CLI Subcommands, Fixtures & CI Guardrails", () => {
  it("prints semantic version on --version and usage text on --help", () => {
    const ver = runCli(["--version"]);
    assert.equal(ver.status, 0);
    assert.equal(ver.stdout.trim(), "1.0.0");

    const help = runCli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /govcon-rates v1\.0\.0/);
    assert.match(help.stdout, /--fail-on-unallowables/);
    assert.match(help.stdout, /https:\/\/govcon\.hanzilla\.co/);
  });

  it("runs --demo and outputs complete Markdown report with zero errors", () => {
    const res = runCli(["--demo"]);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /Aegis Federal Systems LLC/);
    assert.match(res.stdout, /2\.4381x/);
    assert.match(res.stdout, /JE-ICS-FY2025/);
  });

  it("supports --json across all 4 built-in presets", () => {
    for (const id of PRESET_IDS) {
      const res = runCli(["report", "--preset", id, "--json"]);
      assert.equal(res.status, 0, `Preset ${id} failed: ${res.stderr}`);
      const data = JSON.parse(res.stdout);
      assert.equal(data.glVarianceJe.isBalanced, true);
      assert.equal(data.fringeAllocationReconciledCents, data.fringe.allowablePoolCents);
    }
  });

  it("runs rates, wrap, ics, sf1408, and presets subcommands in Markdown and JSON", () => {
    for (const sub of ["rates", "wrap", "ics", "sf1408"]) {
      const md = runCli([sub, "--preset", "cyber_4tier_va"]);
      assert.equal(md.status, 0, `${sub} markdown failed: ${md.stderr}`);
      assert.ok(md.stdout.includes("Vanguard Cyber Mission Corp"));

      const js = runCli([sub, "--preset", "cyber_4tier_va", "--json"]);
      assert.equal(js.status, 0, `${sub} json failed: ${js.stderr}`);
      const parsed = JSON.parse(js.stdout);
      assert.equal(parsed.companyName, "Vanguard Cyber Mission Corp");
    }

    const pr = runCli(["presets", "--json"]);
    assert.equal(pr.status, 0);
    const list = JSON.parse(pr.stdout);
    assert.equal(list.length, 4);
  });

  it("emits mode-specific CSV with --csv and GL JE CSV with --je-csv", () => {
    const ratesCsv = runCli(["rates", "--preset", "dod_3tier_tci", "--csv"]);
    assert.equal(ratesCsv.status, 0);
    assert.match(ratesCsv.stdout, /^pool,raw_pool_usd/);

    const wrapCsv = runCli(["wrap", "--preset", "gsa_tm_ffp_mix", "--csv"]);
    assert.equal(wrapCsv.status, 0);
    assert.match(wrapCsv.stdout, /GSA MAS/);

    const icsCsv = runCli(["ics", "--preset", "dod_3tier_tci", "--csv"]);
    assert.equal(icsCsv.status, 0);
    assert.match(icsCsv.stdout, /W911QX-25-C-0041/);

    const jeCsv = runCli(["ics", "--preset", "dod_3tier_tci", "--je-csv"]);
    assert.equal(jeCsv.status, 0);
    assert.match(jeCsv.stdout, /1215/);
    assert.match(jeCsv.stdout, /2140/);

    const sfCsv = runCli(["sf1408", "--preset", "sbir_2tier_startup", "--csv"]);
    assert.equal(sfCsv.status, 0);
    assert.match(sfCsv.stdout, /^id,criterion,far_ref/);
  });

  it("loads all 4 JSON fixtures from samples/ via -i/--input", () => {
    for (const id of PRESET_IDS) {
      const samplePath = path.join(REPO_ROOT, "samples", `${id}.json`);
      assert.ok(fs.existsSync(samplePath), `Missing fixture: ${samplePath}`);
      const res = runCli(["report", "-i", samplePath, "--json"]);
      assert.equal(res.status, 0, `Fixture ${id} failed: ${res.stderr}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.glVarianceJe.isBalanced, true);
    }
  });

  it("pipes sample output into report --input - (stdin)", () => {
    const sample = runCli(["sample", "cyber_4tier_va"]);
    assert.equal(sample.status, 0);
    const piped = runCli(["report", "--input", "-", "--json"], { input: sample.stdout });
    assert.equal(piped.status, 0, piped.stderr);
    const parsed = JSON.parse(piped.stdout);
    assert.equal(parsed.inputs.companyName, "Vanguard Cyber Mission Corp");
    assert.equal(parsed.sf1408Summary.readinessScorePct, 100);
  });

  it("writes output to a file via -o/--output", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "govcon-cli-"));
    const outFile = path.join(tmpDir, "report.json");
    try {
      const res = runCli(["rates", "--preset", "dod_3tier_tci", "--json", "-o", outFile]);
      assert.equal(res.status, 0, res.stderr);
      const parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
      assert.equal(parsed.companyName, "Aegis Federal Systems LLC");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("applies CLI override flags (--tier, --ga-base, --oh-base, --exec-cap, --ot-hours)", () => {
    const res = runCli([
      "report",
      "--preset",
      "dod_3tier_tci",
      "--tier",
      "4-tier",
      "--ga-base",
      "value_added",
      "--oh-base",
      "dl_only",
      "--exec-cap",
      "695000",
      "--ot-hours",
      "2112",
      "--json",
    ]);
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.inputs.tierStructure, "4-tier");
    assert.equal(parsed.inputs.gaBaseMethod, "value_added");
    assert.equal(parsed.inputs.overheadBaseMode, "dl_only");
    assert.equal(parsed.inputs.execCompCapCents, 695_000_00);
    assert.equal(parsed.totalExecCompExcessCents, 70_000_00); // $765k - $695k
    assert.equal(parsed.wrapRates.effectiveHoursDivisor, 2112);
  });

  it("triggers exit code 2 on --fail-on-unallowables when unallowables exist, and 0 when scrubbed clean", () => {
    const failRun = runCli(["rates", "--preset", "dod_3tier_tci", "--fail-on-unallowables"]);
    assert.equal(failRun.status, 2);

    const cleanInputs = clonePreset("dod_3tier_tci");
    cleanInputs.costItems = cleanInputs.costItems
      .filter((c) => c.allowable && c.pool !== "direct_unallowable")
      .map((c) => (c.isExecCompCap ? { ...c, amountCents: 500_000_00 } : c));
    const passRun = runCli(["rates", "--input", "-", "--fail-on-unallowables"], {
      input: JSON.stringify(cleanInputs),
    });
    assert.equal(passRun.status, 0, passRun.stderr);
  });

  it("triggers exit code 2 on --fail-on-overbilling when refund liability > $0, and 0 when none", () => {
    const failRun = runCli(["ics", "--preset", "dod_3tier_tci", "--fail-on-overbilling"]);
    assert.equal(failRun.status, 2);

    const noOverbill = clonePreset("dod_3tier_tci");
    noOverbill.provisionalRates = {
      fringeRate: 0.2,
      overheadOnsiteRate: 0.2,
      overheadOffsiteRate: 0.1,
      msHandlingRate: 0.01,
      gaRate: 0.05,
    };
    noOverbill.contracts = noOverbill.contracts.map((c) => ({
      ...c,
      autoBillAtProvisional: true,
    }));
    const passRun = runCli(["ics", "--input", "-", "--fail-on-overbilling"], {
      input: JSON.stringify(noOverbill),
    });
    assert.equal(passRun.status, 0, passRun.stderr);
  });

  it("triggers exit code 2 on --fail-on-sf1408-gap when gaps exist, and 0 on 100% pass cyber_4tier_va", () => {
    const failSbir = runCli(["sf1408", "--preset", "sbir_2tier_startup", "--fail-on-sf1408-gap"]);
    assert.equal(failSbir.status, 2);

    const failDod = runCli(["sf1408", "--preset", "dod_3tier_tci", "--fail-on-sf1408-gap"]);
    assert.equal(failDod.status, 2);

    const passCyber = runCli(["sf1408", "--preset", "cyber_4tier_va", "--fail-on-sf1408-gap"]);
    assert.equal(passCyber.status, 0, passCyber.stderr);
  });

  it("exits with code 1 on invalid preset or missing input file", () => {
    const badPreset = runCli(["report", "--preset", "nonexistent_preset"]);
    assert.equal(badPreset.status, 1);
    assert.match(badPreset.stderr, /Unknown preset/);

    const missingFile = runCli(["report", "-i", "samples/does-not-exist.json"]);
    assert.equal(missingFile.status, 1);
    assert.match(missingFile.stderr, /Input file not found/);
  });
});
