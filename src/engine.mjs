/**
 * Zero-dependency, deterministic integer-cent USD math engine for
 * GovCon FAR Part 31, CAS 405/410, DCAA Indirect Cost Rates (2/3/4-Tier),
 * Compounding Wrap Rates, Proposal LCAT Pricing (FAR 52.237-10 Uncompensated OT),
 * Provisional Billing Rate vs Actual ICS Schedule H/I Variance,
 * Balanced $0.00 ASC 606 GL Variance Accrual Journal Entry, and SF 1408 Readiness.
 *
 * Exact ESM mirror of GovConRateSheet (https://govcon.hanzilla.co).
 */

export const VALID_TIER_STRUCTURES = ["2-tier", "3-tier", "4-tier"];
export const VALID_GA_BASE_METHODS = ["tci", "value_added", "single_element"];
export const VALID_OVERHEAD_BASE_MODES = ["dl_plus_fringe", "dl_only"];
export const VALID_COST_POOLS = [
  "fringe",
  "overhead_onsite",
  "overhead_offsite",
  "ms_handling",
  "ga",
  "direct_unallowable",
];
export const VALID_CONTRACT_TYPES = ["CPFF", "TM", "FFP"];
export const VALID_WORK_SITES = ["onsite", "offsite"];
export const VALID_SF1408_STATUSES = ["pass", "in_progress", "fail"];

export function toCents(dollars) {
  const num = typeof dollars === "string" ? Number(dollars.replace(/[$,\s]/g, "")) : Number(dollars);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function centsToDollars(cents) {
  return Math.round(cents) / 100;
}

export function formatUsdCents(cents, showSign = false) {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  const abs = Math.abs(safe) / 100;
  const formatted = abs.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (safe < 0) return `-${formatted}`;
  if (showSign && safe > 0) return `+${formatted}`;
  return formatted;
}

export function formatCompactUsdCents(cents) {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  const sign = safe < 0 ? "-" : "";
  const absDollars = Math.abs(safe) / 100;
  if (absDollars >= 1_000_000) {
    return `${sign}$${(absDollars / 1_000_000).toFixed(2)}M`;
  }
  if (absDollars >= 1_000) {
    return `${sign}$${(absDollars / 1_000).toFixed(1)}K`;
  }
  return `${sign}$${absDollars.toFixed(0)}`;
}

export function formatPct(rate, decimals = 2) {
  const safe = Number.isFinite(rate) ? rate : 0;
  return `${(safe * 100).toFixed(decimals)}%`;
}

export function formatWrap(multiplier) {
  const safe = Number.isFinite(multiplier) ? multiplier : 1;
  return `${safe.toFixed(4)}x`;
}

/**
 * Largest-remainder integer-cent proportional allocator.
 * Guarantees sum(allocated) === totalCents with zero penny drift.
 */
export function allocateProportionallyCents(totalCents, weights) {
  const cleanTotal = Math.round(totalCents);
  const cleanWeights = weights.map((w) => Math.max(0, Math.round(w)));
  const sumW = cleanWeights.reduce((acc, w) => acc + w, 0);
  if (cleanTotal === 0 || sumW <= 0) {
    return cleanWeights.map(() => 0);
  }

  const sign = cleanTotal < 0 ? -1 : 1;
  const absTotal = Math.abs(cleanTotal);
  const exact = cleanWeights.map((w) => (absTotal * w) / sumW);
  const floors = exact.map((v) => Math.floor(v));
  const remainder = absTotal - floors.reduce((acc, v) => acc + v, 0);

  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx], weight: cleanWeights[idx] }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight);

  for (let i = 0; i < remainder && i < order.length; i += 1) {
    floors[order[i].idx] += 1;
  }

  return floors.map((v) => v * sign);
}

function applyRateCents(baseCents, rate) {
  if (!Number.isFinite(baseCents) || !Number.isFinite(rate)) return 0;
  return Math.round(baseCents * rate);
}

function safeRate(numeratorCents, denominatorCents) {
  if (denominatorCents <= 0) return 0;
  return numeratorCents / denominatorCents;
}

/**
 * Scrubs each GL line under FAR Part 31 / FAR 31.205 and CAS 405.
 */
export function scrubCostItem(item, execCompCapCents) {
  const amt = Math.max(0, Math.round(item.amountCents));
  if (item.pool === "direct_unallowable") {
    return {
      item,
      allowableCents: 0,
      unallowableCents: amt,
      cas405BaseRetainedCents: amt,
    };
  }
  if (!item.allowable) {
    return {
      item,
      allowableCents: 0,
      unallowableCents: amt,
      cas405BaseRetainedCents: 0,
    };
  }
  if (item.isExecCompCap) {
    const heads = Math.max(1, Math.round(item.execCount || 1));
    const capTotal = Math.max(0, Math.round(execCompCapCents)) * heads;
    const allowableCents = Math.min(amt, capTotal);
    const unallowableCents = Math.max(0, amt - capTotal);
    return {
      item,
      allowableCents,
      unallowableCents,
      cas405BaseRetainedCents: 0,
    };
  }
  return {
    item,
    allowableCents: amt,
    unallowableCents: 0,
    cas405BaseRetainedCents: 0,
  };
}

function computeContractIndirectsCents(contract, rates, inputs) {
  const dl = Math.max(0, Math.round(contract.directLaborCents));
  const subk = Math.max(0, Math.round(contract.subcontractsCents));
  const odc = Math.max(0, Math.round(contract.odcMaterialsCents));

  const effOhRate =
    inputs.tierStructure === "2-tier"
      ? 0
      : inputs.tierStructure === "3-tier"
      ? rates.ohOnsiteRate
      : contract.site === "onsite"
      ? rates.ohOnsiteRate
      : rates.ohOffsiteRate;

  const effMsRate = inputs.tierStructure === "4-tier" ? rates.msRate : 0;

  if (contract.contractType === "FFP") {
    // FFP contracts still incur internal indirect cost for margin tracking,
    // but have zero government true-up.
    const fringeCents = applyRateCents(dl, rates.fringeRate);
    const ohBase =
      inputs.overheadBaseMode === "dl_plus_fringe" ? dl + fringeCents : dl;
    const ohCents = applyRateCents(ohBase, effOhRate);
    const msCents = applyRateCents(subk + odc, effMsRate);
    const gaBase =
      inputs.gaBaseMethod === "tci"
        ? dl + fringeCents + ohCents + subk + odc + msCents
        : inputs.gaBaseMethod === "value_added"
        ? dl + fringeCents + ohCents + odc
        : dl;
    const gaCents = applyRateCents(gaBase, rates.gaRate);
    return fringeCents + ohCents + msCents + gaCents;
  }

  if (contract.contractType === "TM") {
    // FAR 52.232-7 T&M: Labor is billed at fixed loaded hourly rates (no indirect true-up on labor).
    // Only Materials / Subcontracts / ODCs receive M&S Handling + G&A indirect true-up.
    const msCents = applyRateCents(subk + odc, effMsRate);
    const gaBaseForOdc =
      inputs.gaBaseMethod === "tci"
        ? subk + odc + msCents
        : inputs.gaBaseMethod === "value_added"
        ? odc
        : 0;
    const gaCents = applyRateCents(gaBaseForOdc, rates.gaRate);
    return msCents + gaCents;
  }

  // CPFF (Cost-Plus-Fixed-Fee): Full indirect cost true-up on all direct elements
  const fringeCents = applyRateCents(dl, rates.fringeRate);
  const ohBase =
    inputs.overheadBaseMode === "dl_plus_fringe" ? dl + fringeCents : dl;
  const ohCents = applyRateCents(ohBase, effOhRate);
  const msCents = applyRateCents(subk + odc, effMsRate);
  const gaBase =
    inputs.gaBaseMethod === "tci"
      ? dl + fringeCents + ohCents + subk + odc + msCents
      : inputs.gaBaseMethod === "value_added"
      ? dl + fringeCents + ohCents + odc
      : dl;
  const gaCents = applyRateCents(gaBase, rates.gaRate);
  return fringeCents + ohCents + msCents + gaCents;
}

export function computeWrapMultiplier(
  fringeRate,
  ohRate,
  gaRate,
  feeRate,
  overheadBaseMode,
  gaBaseMethod
) {
  const laborPlusFringeAndOh =
    overheadBaseMode === "dl_plus_fringe"
      ? (1 + fringeRate) * (1 + ohRate)
      : 1 + fringeRate + ohRate;

  const costWrap =
    gaBaseMethod === "single_element"
      ? laborPlusFringeAndOh + gaRate
      : laborPlusFringeAndOh * (1 + gaRate);

  const billWrap = costWrap * (1 + feeRate);
  return { costWrap, billWrap };
}

export function priceLaborCategory(lcat, rates, inputs) {
  const baseHours = Math.max(1, Math.round(inputs.productiveHoursPerYear || 1920));
  const otHours = Math.max(
    baseHours,
    Math.round(inputs.uncompensatedOtHoursPerYear || baseHours)
  );
  // FAR 52.237-10 Uncompensated Overtime dilutes effective hourly direct labor rate
  // by spreading annual exempt salary over total worked hours instead of standard 2,080/1,920.
  const effectiveHoursDivisor = inputs.uncompensatedOtEnabled
    ? otHours
    : baseHours;

  const directHourlyRateCents = Math.round(
    Math.max(0, lcat.annualSalaryCents) / effectiveHoursDivisor
  );

  const effOhRate =
    inputs.tierStructure === "2-tier"
      ? 0
      : inputs.tierStructure === "3-tier"
      ? rates.ohOnsiteRate
      : lcat.site === "onsite"
      ? rates.ohOnsiteRate
      : rates.ohOffsiteRate;

  const fringeHourlyCents = applyRateCents(directHourlyRateCents, rates.fringeRate);
  const ohBaseHourly =
    inputs.overheadBaseMode === "dl_plus_fringe"
      ? directHourlyRateCents + fringeHourlyCents
      : directHourlyRateCents;
  const overheadHourlyCents = applyRateCents(ohBaseHourly, effOhRate);
  const burdenedSubtotalCents =
    directHourlyRateCents + fringeHourlyCents + overheadHourlyCents;

  const gaBaseHourly =
    inputs.gaBaseMethod === "single_element"
      ? directHourlyRateCents
      : burdenedSubtotalCents;
  const gaHourlyCents = applyRateCents(gaBaseHourly, rates.gaRate);
  const totalCostHourlyCents = burdenedSubtotalCents + gaHourlyCents;

  const feeHourlyCents = applyRateCents(totalCostHourlyCents, lcat.targetFeePct);
  const proposedBillRateCents = totalCostHourlyCents + feeHourlyCents;

  const effectiveWrapMultiplier =
    directHourlyRateCents > 0
      ? proposedBillRateCents / directHourlyRateCents
      : 0;

  const hours = Math.max(0, Math.round(lcat.proposedHours));
  const totalCostExtendedCents = totalCostHourlyCents * hours;
  const totalFeeExtendedCents = feeHourlyCents * hours;
  const totalProposedPriceCents = proposedBillRateCents * hours;

  return {
    input: lcat,
    effectiveHoursDivisor,
    directHourlyRateCents,
    fringeHourlyCents,
    overheadHourlyCents,
    burdenedSubtotalCents,
    gaHourlyCents,
    totalCostHourlyCents,
    feeHourlyCents,
    proposedBillRateCents,
    effectiveWrapMultiplier,
    totalProposedPriceCents,
    totalCostExtendedCents,
    totalFeeExtendedCents,
  };
}

/**
 * Validates and normalizes an external JSON GovConInputs payload (or wrapped { inputs }).
 */
export function normalizeGovConInputs(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Input JSON must be an object containing GovCon model inputs.");
  }
  const src = raw.inputs && typeof raw.inputs === "object" ? raw.inputs : raw;

  const tierStructure = src.tierStructure || "3-tier";
  if (!VALID_TIER_STRUCTURES.includes(tierStructure)) {
    throw new Error(
      `Invalid tierStructure "${tierStructure}". Expected one of: ${VALID_TIER_STRUCTURES.join(", ")}.`
    );
  }

  const gaBaseMethod = src.gaBaseMethod || "tci";
  if (!VALID_GA_BASE_METHODS.includes(gaBaseMethod)) {
    throw new Error(
      `Invalid gaBaseMethod "${gaBaseMethod}". Expected one of: ${VALID_GA_BASE_METHODS.join(", ")}.`
    );
  }

  const overheadBaseMode = src.overheadBaseMode || "dl_plus_fringe";
  if (!VALID_OVERHEAD_BASE_MODES.includes(overheadBaseMode)) {
    throw new Error(
      `Invalid overheadBaseMode "${overheadBaseMode}". Expected one of: ${VALID_OVERHEAD_BASE_MODES.join(", ")}.`
    );
  }

  const prov = src.provisionalRates || {};
  return {
    companyName: String(src.companyName || "Federal Contractor LLC"),
    fiscalYear: String(src.fiscalYear || "FY 2025"),
    cageCode: String(src.cageCode || ""),
    tierStructure,
    gaBaseMethod,
    overheadBaseMode,
    execCompCapCents: Number.isFinite(src.execCompCapCents)
      ? Math.round(src.execCompCapCents)
      : 671_000_00,
    productiveHoursPerYear: Number.isFinite(src.productiveHoursPerYear)
      ? Math.max(1, Math.round(src.productiveHoursPerYear))
      : 1920,
    uncompensatedOtEnabled: Boolean(src.uncompensatedOtEnabled),
    uncompensatedOtHoursPerYear: Number.isFinite(src.uncompensatedOtHoursPerYear)
      ? Math.max(1, Math.round(src.uncompensatedOtHoursPerYear))
      : 2080,
    directLaborOnsiteCents: Math.max(0, Math.round(Number(src.directLaborOnsiteCents) || 0)),
    directLaborOffsiteCents: Math.max(0, Math.round(Number(src.directLaborOffsiteCents) || 0)),
    indirectLaborOhOnsiteCents: Math.max(0, Math.round(Number(src.indirectLaborOhOnsiteCents) || 0)),
    indirectLaborOhOffsiteCents: Math.max(0, Math.round(Number(src.indirectLaborOhOffsiteCents) || 0)),
    indirectLaborMsCents: Math.max(0, Math.round(Number(src.indirectLaborMsCents) || 0)),
    indirectLaborGaCents: Math.max(0, Math.round(Number(src.indirectLaborGaCents) || 0)),
    directSubcontractsCents: Math.max(0, Math.round(Number(src.directSubcontractsCents) || 0)),
    directMaterialsCents: Math.max(0, Math.round(Number(src.directMaterialsCents) || 0)),
    directOdcTravelCents: Math.max(0, Math.round(Number(src.directOdcTravelCents) || 0)),
    costItems: Array.isArray(src.costItems)
      ? src.costItems.map((item, idx) => ({
          id: String(item.id || `c_${idx + 1}`),
          accountCode: String(item.accountCode || ""),
          description: String(item.description || ""),
          pool: VALID_COST_POOLS.includes(item.pool) ? item.pool : "ga",
          amountCents: Math.max(0, Math.round(Number(item.amountCents) || 0)),
          allowable: item.allowable !== false,
          farCitation: String(item.farCitation || ""),
          ...(item.isExecCompCap ? { isExecCompCap: true } : {}),
          ...(item.execCount !== undefined ? { execCount: Math.max(1, Math.round(Number(item.execCount) || 1)) } : {}),
        }))
      : [],
    laborCategories: Array.isArray(src.laborCategories)
      ? src.laborCategories.map((lc, idx) => ({
          id: String(lc.id || `lc_${idx + 1}`),
          title: String(lc.title || `LCAT ${idx + 1}`),
          site: VALID_WORK_SITES.includes(lc.site) ? lc.site : "onsite",
          contractType: VALID_CONTRACT_TYPES.includes(lc.contractType) ? lc.contractType : "CPFF",
          annualSalaryCents: Math.max(0, Math.round(Number(lc.annualSalaryCents) || 0)),
          targetFeePct: Number.isFinite(Number(lc.targetFeePct)) ? Number(lc.targetFeePct) : 0.08,
          proposedHours: Math.max(0, Math.round(Number(lc.proposedHours) || 0)),
        }))
      : [],
    provisionalRates: {
      fringeRate: Number.isFinite(Number(prov.fringeRate)) ? Number(prov.fringeRate) : 0,
      overheadOnsiteRate: Number.isFinite(Number(prov.overheadOnsiteRate))
        ? Number(prov.overheadOnsiteRate)
        : 0,
      overheadOffsiteRate: Number.isFinite(Number(prov.overheadOffsiteRate))
        ? Number(prov.overheadOffsiteRate)
        : 0,
      msHandlingRate: Number.isFinite(Number(prov.msHandlingRate)) ? Number(prov.msHandlingRate) : 0,
      gaRate: Number.isFinite(Number(prov.gaRate)) ? Number(prov.gaRate) : 0,
    },
    contracts: Array.isArray(src.contracts)
      ? src.contracts.map((c, idx) => ({
          id: String(c.id || `ct_${idx + 1}`),
          contractNumber: String(c.contractNumber || `CONTRACT-${idx + 1}`),
          agency: String(c.agency || ""),
          contractType: VALID_CONTRACT_TYPES.includes(c.contractType) ? c.contractType : "CPFF",
          site: VALID_WORK_SITES.includes(c.site) ? c.site : "onsite",
          directLaborCents: Math.max(0, Math.round(Number(c.directLaborCents) || 0)),
          subcontractsCents: Math.max(0, Math.round(Number(c.subcontractsCents) || 0)),
          odcMaterialsCents: Math.max(0, Math.round(Number(c.odcMaterialsCents) || 0)),
          fixedFeeCents: Math.max(0, Math.round(Number(c.fixedFeeCents) || 0)),
          cumulativeBilledCents: Math.max(0, Math.round(Number(c.cumulativeBilledCents) || 0)),
          autoBillAtProvisional: c.autoBillAtProvisional !== false,
        }))
      : [],
    sf1408Items: Array.isArray(src.sf1408Items)
      ? src.sf1408Items.map((item, idx) => ({
          id: String(item.id || `sf${idx + 1}`),
          criterion: String(item.criterion || ""),
          farRef: String(item.farRef || ""),
          description: String(item.description || ""),
          status: VALID_SF1408_STATUSES.includes(item.status) ? item.status : "in_progress",
          remediation: String(item.remediation || ""),
        }))
      : [],
  };
}

export function computeGovConModel(inputs) {
  const dlOnsite = Math.max(0, Math.round(inputs.directLaborOnsiteCents));
  const dlOffsite = Math.max(0, Math.round(inputs.directLaborOffsiteCents));
  const totalDirectLaborCents = dlOnsite + dlOffsite;

  const ilOhOnsiteRaw = Math.max(0, Math.round(inputs.indirectLaborOhOnsiteCents));
  const ilOhOffsiteRaw = Math.max(0, Math.round(inputs.indirectLaborOhOffsiteCents));
  const ilMsRaw = Math.max(0, Math.round(inputs.indirectLaborMsCents));
  const ilGaRaw = Math.max(0, Math.round(inputs.indirectLaborGaCents));

  // Route indirect labor cleanly according to 2-tier, 3-tier, or 4-tier structure
  // so total indirect labor is 100% conserved across structure switches.
  let ilOhOnsite = 0;
  let ilOhOffsite = 0;
  let ilMs = 0;
  let ilGa = ilGaRaw;

  if (inputs.tierStructure === "2-tier") {
    ilGa = ilGaRaw + ilOhOnsiteRaw + ilOhOffsiteRaw + ilMsRaw;
  } else if (inputs.tierStructure === "3-tier") {
    ilOhOnsite = ilOhOnsiteRaw + ilOhOffsiteRaw;
    ilGa = ilGaRaw + ilMsRaw;
  } else {
    ilOhOnsite = ilOhOnsiteRaw;
    ilOhOffsite = ilOhOffsiteRaw;
    ilMs = ilMsRaw;
    ilGa = ilGaRaw;
  }

  const totalIndirectLaborCents = ilOhOnsite + ilOhOffsite + ilMs + ilGa;
  const totalLaborBaseCents = totalDirectLaborCents + totalIndirectLaborCents;

  // 1. Scrub every GL cost item under FAR 31.205 & CAS 405
  const scrubbedLines = inputs.costItems.map((item) =>
    scrubCostItem(item, inputs.execCompCapCents)
  );

  let totalUnallowableScrubbedCents = 0;
  let totalExecCompExcessCents = 0;
  let cas405DirectUnallowablesInGaBaseCents = 0;

  let fringeRawNonLabor = 0;
  let fringeAllowNonLabor = 0;
  let fringeUnallow = 0;

  let ohOnsiteRawNonLabor = 0;
  let ohOnsiteAllowNonLabor = 0;
  let ohOnsiteUnallow = 0;

  let ohOffsiteRawNonLabor = 0;
  let ohOffsiteAllowNonLabor = 0;
  let ohOffsiteUnallow = 0;

  let msRawNonLabor = 0;
  let msAllowNonLabor = 0;
  let msUnallow = 0;

  let gaRawNonLabor = 0;
  let gaAllowNonLabor = 0;
  let gaUnallow = 0;

  for (const line of scrubbedLines) {
    const rawAmt = Math.max(0, Math.round(line.item.amountCents));
    totalUnallowableScrubbedCents += line.unallowableCents;
    if (line.item.isExecCompCap) {
      totalExecCompExcessCents += line.unallowableCents;
    }
    cas405DirectUnallowablesInGaBaseCents += line.cas405BaseRetainedCents;

    let targetPool = line.item.pool;
    if (targetPool !== "fringe" && targetPool !== "direct_unallowable") {
      if (inputs.tierStructure === "2-tier") {
        targetPool = "ga";
      } else if (inputs.tierStructure === "3-tier") {
        if (targetPool === "overhead_offsite") targetPool = "overhead_onsite";
        if (targetPool === "ms_handling") targetPool = "ga";
      }
    }

    switch (targetPool) {
      case "fringe":
        fringeRawNonLabor += rawAmt;
        fringeAllowNonLabor += line.allowableCents;
        fringeUnallow += line.unallowableCents;
        break;
      case "overhead_onsite":
        ohOnsiteRawNonLabor += rawAmt;
        ohOnsiteAllowNonLabor += line.allowableCents;
        ohOnsiteUnallow += line.unallowableCents;
        break;
      case "overhead_offsite":
        ohOffsiteRawNonLabor += rawAmt;
        ohOffsiteAllowNonLabor += line.allowableCents;
        ohOffsiteUnallow += line.unallowableCents;
        break;
      case "ms_handling":
        msRawNonLabor += rawAmt;
        msAllowNonLabor += line.allowableCents;
        msUnallow += line.unallowableCents;
        break;
      case "ga":
        gaRawNonLabor += rawAmt;
        gaAllowNonLabor += line.allowableCents;
        gaUnallow += line.unallowableCents;
        break;
      case "direct_unallowable":
        break;
      default:
        break;
    }
  }

  // 2. Fringe Pool & Exact Penny-Reconciled Allocation across all Labor Elements
  const fringe = {
    rawPoolCents: fringeRawNonLabor,
    unallowableScrubbedCents: fringeUnallow,
    indirectLaborCents: 0,
    allocatedFringeCents: 0,
    allowablePoolCents: fringeAllowNonLabor,
    baseCents: totalLaborBaseCents,
    rawRate: safeRate(fringeRawNonLabor, totalLaborBaseCents),
    allowableRate: safeRate(fringeAllowNonLabor, totalLaborBaseCents),
  };

  const [
    fringeAllocatedToDirectOnsiteCents,
    fringeAllocatedToDirectOffsiteCents,
    fringeAllocatedToOhOnsiteCents,
    fringeAllocatedToOhOffsiteCents,
    fringeAllocatedToMsCents,
    fringeAllocatedToGaCents,
  ] = allocateProportionallyCents(fringe.allowablePoolCents, [
    dlOnsite,
    dlOffsite,
    ilOhOnsite,
    ilOhOffsite,
    ilMs,
    ilGa,
  ]);

  const fringeAllocationReconciledCents =
    fringeAllocatedToDirectOnsiteCents +
    fringeAllocatedToDirectOffsiteCents +
    fringeAllocatedToOhOnsiteCents +
    fringeAllocatedToOhOffsiteCents +
    fringeAllocatedToMsCents +
    fringeAllocatedToGaCents;

  // Also allocate raw fringe for Raw GL comparison
  const [
    rawFringeDirectOnsite,
    rawFringeDirectOffsite,
    rawFringeOhOnsite,
    rawFringeOhOffsite,
    rawFringeMs,
    rawFringeGa,
  ] = allocateProportionallyCents(fringe.rawPoolCents, [
    dlOnsite,
    dlOffsite,
    ilOhOnsite,
    ilOhOffsite,
    ilMs,
    ilGa,
  ]);

  // 3. Overhead Pools (On-Site / Unified & Client-Site / Off-Site)
  const ohOnsiteBaseCents =
    inputs.tierStructure === "2-tier"
      ? 0
      : inputs.tierStructure === "3-tier"
      ? inputs.overheadBaseMode === "dl_plus_fringe"
        ? totalDirectLaborCents +
          fringeAllocatedToDirectOnsiteCents +
          fringeAllocatedToDirectOffsiteCents
        : totalDirectLaborCents
      : inputs.overheadBaseMode === "dl_plus_fringe"
      ? dlOnsite + fringeAllocatedToDirectOnsiteCents
      : dlOnsite;

  const ohOnsiteRawBaseCents =
    inputs.tierStructure === "2-tier"
      ? 0
      : inputs.tierStructure === "3-tier"
      ? inputs.overheadBaseMode === "dl_plus_fringe"
        ? totalDirectLaborCents + rawFringeDirectOnsite + rawFringeDirectOffsite
        : totalDirectLaborCents
      : inputs.overheadBaseMode === "dl_plus_fringe"
      ? dlOnsite + rawFringeDirectOnsite
      : dlOnsite;

  const ohOnsiteAllowPool =
    inputs.tierStructure === "2-tier"
      ? 0
      : ilOhOnsite + fringeAllocatedToOhOnsiteCents + ohOnsiteAllowNonLabor;
  const ohOnsiteRawPool =
    inputs.tierStructure === "2-tier"
      ? 0
      : ilOhOnsite + rawFringeOhOnsite + ohOnsiteRawNonLabor;

  const overheadOnsite = {
    rawPoolCents: ohOnsiteRawPool,
    unallowableScrubbedCents: ohOnsiteUnallow,
    indirectLaborCents: ilOhOnsite,
    allocatedFringeCents: fringeAllocatedToOhOnsiteCents,
    allowablePoolCents: ohOnsiteAllowPool,
    baseCents: ohOnsiteBaseCents,
    rawRate: safeRate(ohOnsiteRawPool, ohOnsiteRawBaseCents),
    allowableRate: safeRate(ohOnsiteAllowPool, ohOnsiteBaseCents),
  };

  const ohOffsiteBaseCents =
    inputs.tierStructure === "4-tier"
      ? inputs.overheadBaseMode === "dl_plus_fringe"
        ? dlOffsite + fringeAllocatedToDirectOffsiteCents
        : dlOffsite
      : 0;
  const ohOffsiteRawBaseCents =
    inputs.tierStructure === "4-tier"
      ? inputs.overheadBaseMode === "dl_plus_fringe"
        ? dlOffsite + rawFringeDirectOffsite
        : dlOffsite
      : 0;

  const ohOffsiteAllowPool =
    inputs.tierStructure === "4-tier"
      ? ilOhOffsite + fringeAllocatedToOhOffsiteCents + ohOffsiteAllowNonLabor
      : 0;
  const ohOffsiteRawPool =
    inputs.tierStructure === "4-tier"
      ? ilOhOffsite + rawFringeOhOffsite + ohOffsiteRawNonLabor
      : 0;

  const overheadOffsite = {
    rawPoolCents: ohOffsiteRawPool,
    unallowableScrubbedCents: ohOffsiteUnallow,
    indirectLaborCents: ilOhOffsite,
    allocatedFringeCents: fringeAllocatedToOhOffsiteCents,
    allowablePoolCents: ohOffsiteAllowPool,
    baseCents: ohOffsiteBaseCents,
    rawRate: safeRate(ohOffsiteRawPool, ohOffsiteRawBaseCents),
    allowableRate: safeRate(ohOffsiteAllowPool, ohOffsiteBaseCents),
  };

  // 4. Material & Subcontract Handling (M&S) Pool (4-tier only)
  const directSubcontractsCents = Math.max(0, Math.round(inputs.directSubcontractsCents));
  const directMaterialsCents = Math.max(0, Math.round(inputs.directMaterialsCents));
  const directOdcTravelCents = Math.max(0, Math.round(inputs.directOdcTravelCents));

  const msBaseCents =
    inputs.tierStructure === "4-tier"
      ? directSubcontractsCents + directMaterialsCents + directOdcTravelCents
      : 0;
  const msAllowPool =
    inputs.tierStructure === "4-tier"
      ? ilMs + fringeAllocatedToMsCents + msAllowNonLabor
      : 0;
  const msRawPool =
    inputs.tierStructure === "4-tier"
      ? ilMs + rawFringeMs + msRawNonLabor
      : 0;

  const msHandling = {
    rawPoolCents: msRawPool,
    unallowableScrubbedCents: msUnallow,
    indirectLaborCents: ilMs,
    allocatedFringeCents: fringeAllocatedToMsCents,
    allowablePoolCents: msAllowPool,
    baseCents: msBaseCents,
    rawRate: safeRate(msRawPool, msBaseCents),
    allowableRate: safeRate(msAllowPool, msBaseCents),
  };

  // 5. G&A Pool & CAS 410 Base (TCI vs Value-Added vs Single-Element)
  const directFringeCents =
    fringeAllocatedToDirectOnsiteCents + fringeAllocatedToDirectOffsiteCents;
  const appliedOverheadCents =
    overheadOnsite.allowablePoolCents + overheadOffsite.allowablePoolCents;
  const appliedMsCents = msHandling.allowablePoolCents;

  const rawDirectFringeCents = rawFringeDirectOnsite + rawFringeDirectOffsite;
  const rawAppliedOhCents =
    overheadOnsite.rawPoolCents + overheadOffsite.rawPoolCents;
  const rawAppliedMsCents = msHandling.rawPoolCents;

  const tciBaseCents =
    totalDirectLaborCents +
    directFringeCents +
    appliedOverheadCents +
    directSubcontractsCents +
    directMaterialsCents +
    directOdcTravelCents +
    appliedMsCents +
    cas405DirectUnallowablesInGaBaseCents;

  const valueAddedBaseCents =
    totalDirectLaborCents +
    directFringeCents +
    appliedOverheadCents +
    directOdcTravelCents +
    cas405DirectUnallowablesInGaBaseCents;

  const singleElementBaseCents = totalDirectLaborCents;

  const gaBaseCents =
    inputs.gaBaseMethod === "tci"
      ? tciBaseCents
      : inputs.gaBaseMethod === "value_added"
      ? valueAddedBaseCents
      : singleElementBaseCents;

  const gaRawBaseCents =
    inputs.gaBaseMethod === "tci"
      ? totalDirectLaborCents +
        rawDirectFringeCents +
        rawAppliedOhCents +
        directSubcontractsCents +
        directMaterialsCents +
        directOdcTravelCents +
        rawAppliedMsCents +
        cas405DirectUnallowablesInGaBaseCents
      : inputs.gaBaseMethod === "value_added"
      ? totalDirectLaborCents +
        rawDirectFringeCents +
        rawAppliedOhCents +
        directOdcTravelCents +
        cas405DirectUnallowablesInGaBaseCents
      : singleElementBaseCents;

  const gaAllowPool = ilGa + fringeAllocatedToGaCents + gaAllowNonLabor;
  const gaRawPool = ilGa + rawFringeGa + gaRawNonLabor;

  const ga = {
    rawPoolCents: gaRawPool,
    unallowableScrubbedCents: gaUnallow,
    indirectLaborCents: ilGa,
    allocatedFringeCents: fringeAllocatedToGaCents,
    allowablePoolCents: gaAllowPool,
    baseCents: gaBaseCents,
    rawRate: safeRate(gaRawPool, gaRawBaseCents),
    allowableRate: safeRate(gaAllowPool, gaBaseCents),
  };

  const excludedForValueAddedCents =
    inputs.gaBaseMethod === "value_added"
      ? directSubcontractsCents + directMaterialsCents + appliedMsCents
      : 0;

  const totalNonLaborDirect =
    directSubcontractsCents + directMaterialsCents + directOdcTravelCents;
  const cas410SingleElementWarning =
    inputs.gaBaseMethod === "single_element" &&
    totalDirectLaborCents + totalNonLaborDirect > 0 &&
    totalNonLaborDirect / (totalDirectLaborCents + totalNonLaborDirect) > 0.2;

  // 6. Compounding Wrap Rates (On-Site & Client-Site / Off-Site)
  const defaultFeePct =
    inputs.laborCategories.length > 0
      ? inputs.laborCategories[0].targetFeePct
      : 0.08;

  const effOhOnsiteRate =
    inputs.tierStructure === "2-tier" ? 0 : overheadOnsite.allowableRate;
  const effOhOffsiteRate =
    inputs.tierStructure === "2-tier"
      ? 0
      : inputs.tierStructure === "3-tier"
      ? overheadOnsite.allowableRate
      : overheadOffsite.allowableRate;

  const onsiteWrap = computeWrapMultiplier(
    fringe.allowableRate,
    effOhOnsiteRate,
    ga.allowableRate,
    defaultFeePct,
    inputs.overheadBaseMode,
    inputs.gaBaseMethod
  );
  const offsiteWrap = computeWrapMultiplier(
    fringe.allowableRate,
    effOhOffsiteRate,
    ga.allowableRate,
    defaultFeePct,
    inputs.overheadBaseMode,
    inputs.gaBaseMethod
  );

  const effMsRate =
    inputs.tierStructure === "4-tier" ? msHandling.allowableRate : 0;
  const subkOdcCostMultiplier =
    inputs.gaBaseMethod === "tci"
      ? (1 + effMsRate) * (1 + ga.allowableRate)
      : 1 + effMsRate;
  const subkOdcBillMultiplier = subkOdcCostMultiplier * (1 + defaultFeePct);

  const baseHours = Math.max(1, Math.round(inputs.productiveHoursPerYear || 1920));
  const otHours = Math.max(
    baseHours,
    Math.round(inputs.uncompensatedOtHoursPerYear || baseHours)
  );
  const effectiveHoursDivisor = inputs.uncompensatedOtEnabled
    ? otHours
    : baseHours;
  const uncompOtDilutionFactor = baseHours / effectiveHoursDivisor;

  const wrapRates = {
    onsiteCostWrap: onsiteWrap.costWrap,
    onsiteBillWrap: onsiteWrap.billWrap,
    offsiteCostWrap: offsiteWrap.costWrap,
    offsiteBillWrap: offsiteWrap.billWrap,
    subkOdcCostMultiplier,
    subkOdcBillMultiplier,
    defaultFeePct,
    effectiveHoursDivisor,
    uncompOtDilutionFactor,
  };

  // 7. Direct Labor Hour-to-Bill-Rate Proposal Pricing Table
  const actualRateSet = {
    fringeRate: fringe.allowableRate,
    ohOnsiteRate: effOhOnsiteRate,
    ohOffsiteRate: effOhOffsiteRate,
    msRate: effMsRate,
    gaRate: ga.allowableRate,
  };

  const pricedLaborCategories = inputs.laborCategories.map((lcat) =>
    priceLaborCategory(lcat, actualRateSet, inputs)
  );

  const totalProposalLaborPriceCents = pricedLaborCategories.reduce(
    (sum, r) => sum + r.totalProposedPriceCents,
    0
  );
  const totalProposalLaborCostCents = pricedLaborCategories.reduce(
    (sum, r) => sum + r.totalCostExtendedCents,
    0
  );
  const totalProposalFeeCents = pricedLaborCategories.reduce(
    (sum, r) => sum + r.totalFeeExtendedCents,
    0
  );

  // 8. Provisional Billing Rate (PBR) vs Actual ICS Schedule H / I Variance Engine
  const provRateSet = {
    fringeRate: inputs.provisionalRates.fringeRate,
    ohOnsiteRate: inputs.provisionalRates.overheadOnsiteRate,
    ohOffsiteRate:
      inputs.tierStructure === "3-tier"
        ? inputs.provisionalRates.overheadOnsiteRate
        : inputs.provisionalRates.overheadOffsiteRate,
    msRate: inputs.provisionalRates.msHandlingRate,
    gaRate: inputs.provisionalRates.gaRate,
  };

  const contractIcsResults = inputs.contracts.map((c) => {
    const dl = Math.max(0, Math.round(c.directLaborCents));
    const subk = Math.max(0, Math.round(c.subcontractsCents));
    const odc = Math.max(0, Math.round(c.odcMaterialsCents));
    const fee = Math.max(0, Math.round(c.fixedFeeCents));

    const totalDirectCostCents = dl + subk + odc;
    const provisionalIndirectsCents = computeContractIndirectsCents(
      c,
      provRateSet,
      inputs
    );
    const actualIndirectsCents = computeContractIndirectsCents(
      c,
      actualRateSet,
      inputs
    );

    if (c.contractType === "FFP") {
      const ffpTotal = totalDirectCostCents + actualIndirectsCents + fee;
      const billed = c.autoBillAtProvisional
        ? totalDirectCostCents + provisionalIndirectsCents + fee
        : Math.max(0, Math.round(c.cumulativeBilledCents));
      return {
        input: c,
        totalDirectCostCents,
        provisionalIndirectsCents,
        actualIndirectsCents,
        provisionalTotalClaimableCents:
          totalDirectCostCents + provisionalIndirectsCents + fee,
        actualTotalClaimableCents: ffpTotal,
        billedCents: billed,
        varianceCents: 0,
        settlementStatus: "ffp_no_gov_trueup",
        rateSensitivityNote:
          "FFP contract: Indirect rate variance stays on contractor P&L ($0 Gov't Schedule I refund/claim).",
      };
    }

    if (c.contractType === "TM") {
      // For T&M, only ODC/Material/SubK cost + indirect loading is true-up eligible under FAR 52.232-7(b).
      const tmClaimableBase = subk + odc;
      const provisionalTotalClaimableCents =
        tmClaimableBase + provisionalIndirectsCents;
      const actualTotalClaimableCents = tmClaimableBase + actualIndirectsCents;
      const billedCents = c.autoBillAtProvisional
        ? provisionalTotalClaimableCents
        : Math.max(0, Math.round(c.cumulativeBilledCents));
      const varianceCents = actualTotalClaimableCents - billedCents;
      const settlementStatus =
        varianceCents > 0
          ? "under_billed_claim"
          : varianceCents < 0
          ? "over_billed_refund"
          : "balanced";
      return {
        input: c,
        totalDirectCostCents,
        provisionalIndirectsCents,
        actualIndirectsCents,
        provisionalTotalClaimableCents,
        actualTotalClaimableCents,
        billedCents,
        varianceCents,
        settlementStatus,
        rateSensitivityNote:
          "T&M (FAR 52.232-7): Labor fixed at T&M rates; M&S & G&A on SubK/Materials/ODCs true up on ICS Schedule I.",
      };
    }

    // CPFF: Full cost-reimbursable Schedule H/I true-up + Fixed Fee
    const provisionalTotalClaimableCents =
      totalDirectCostCents + provisionalIndirectsCents + fee;
    const actualTotalClaimableCents =
      totalDirectCostCents + actualIndirectsCents + fee;
    const billedCents = c.autoBillAtProvisional
      ? provisionalTotalClaimableCents
      : Math.max(0, Math.round(c.cumulativeBilledCents));
    const varianceCents = actualTotalClaimableCents - billedCents;
    const settlementStatus =
      varianceCents > 0
        ? "under_billed_claim"
        : varianceCents < 0
        ? "over_billed_refund"
        : "balanced";

    return {
      input: c,
      totalDirectCostCents,
      provisionalIndirectsCents,
      actualIndirectsCents,
      provisionalTotalClaimableCents,
      actualTotalClaimableCents,
      billedCents,
      varianceCents,
      settlementStatus,
      rateSensitivityNote:
        "CPFF (FAR 52.216-7): Full Fringe, Overhead, M&S & G&A true-up against Provisional Billing Rates on Schedule I.",
    };
  });

  const trueUpContracts = contractIcsResults.filter(
    (r) => r.input.contractType !== "FFP"
  );
  const totalProvisionalBilledCents = trueUpContracts.reduce(
    (s, r) => s + r.billedCents,
    0
  );
  const totalActualClaimableCents = trueUpContracts.reduce(
    (s, r) => s + r.actualTotalClaimableCents,
    0
  );
  const totalUnderBilledReceivableCents = trueUpContracts.reduce(
    (s, r) => s + (r.varianceCents > 0 ? r.varianceCents : 0),
    0
  );
  const totalOverBilledLiabilityCents = trueUpContracts.reduce(
    (s, r) => s + (r.varianceCents < 0 ? Math.abs(r.varianceCents) : 0),
    0
  );
  const netIcsVarianceCents =
    totalUnderBilledReceivableCents - totalOverBilledLiabilityCents;

  // 9. Penny-Balanced Month-End / Year-End Indirect Rate Variance Accrual GL Journal Entry
  const jeLines = [];
  if (totalUnderBilledReceivableCents > 0) {
    jeLines.push({
      accountCode: "1215",
      accountName: "Unbilled Receivables — DCAA Indirect Rate Under-Billing (Sched I)",
      debitCents: totalUnderBilledReceivableCents,
      creditCents: 0,
      memo: "Accrue completion voucher receivable where Actual ICS rates exceed Provisional Billing Rates",
    });
  }
  if (totalOverBilledLiabilityCents > 0) {
    jeLines.push({
      accountCode: "2140",
      accountName: "Accrued DCAA Over-Billing Refund Liability (Sched I)",
      debitCents: 0,
      creditCents: totalOverBilledLiabilityCents,
      memo: "Reserve credit due to Government where Provisional Billing Rates exceeded Actual ICS rates",
    });
  }
  if (netIcsVarianceCents > 0) {
    jeLines.push({
      accountCode: "4190",
      accountName: "Contract Revenue — Indirect Cost Rate Variance True-Up",
      debitCents: 0,
      creditCents: netIcsVarianceCents,
      memo: "Net favorable indirect rate true-up revenue recognized under ASC 606 / FAR 52.216-7",
    });
  } else if (netIcsVarianceCents < 0) {
    jeLines.push({
      accountCode: "4190",
      accountName: "Contract Revenue — Indirect Cost Rate Variance True-Up (Contra)",
      debitCents: Math.abs(netIcsVarianceCents),
      creditCents: 0,
      memo: "Net over-billing revenue reduction for Provisional vs Actual ICS rate true-up",
    });
  } else if (jeLines.length === 0) {
    jeLines.push({
      accountCode: "4190",
      accountName: "No Indirect Rate Variance Accrual Required ($0.00 Net Variance)",
      debitCents: 0,
      creditCents: 0,
      memo: "Provisional Billing Rates exactly match Actual Final ICS Rates across true-up contracts",
    });
  }

  const totalDebitsCents = jeLines.reduce((s, l) => s + l.debitCents, 0);
  const totalCreditsCents = jeLines.reduce((s, l) => s + l.creditCents, 0);

  const glVarianceJe = {
    entryDate: `${inputs.fiscalYear.replace(/[^0-9]/g, "") || "2025"}-12-31`,
    reference: `JE-ICS-${inputs.fiscalYear.replace(/\s+/g, "")}`,
    lines: jeLines,
    totalDebitsCents,
    totalCreditsCents,
    isBalanced: totalDebitsCents === totalCreditsCents,
  };

  // 10. SF 1408 10-Point Readiness Summary
  const passCount = inputs.sf1408Items.filter((i) => i.status === "pass").length;
  const inProgressCount = inputs.sf1408Items.filter(
    (i) => i.status === "in_progress"
  ).length;
  const failCount = inputs.sf1408Items.filter((i) => i.status === "fail").length;
  const totalCount = Math.max(1, inputs.sf1408Items.length);
  const readinessScorePct = Math.round(
    ((passCount + inProgressCount * 0.5) / totalCount) * 100
  );
  const auditDetermination =
    failCount > 0
      ? "Inadequate — High DCAA Disapproval Risk"
      : inProgressCount > 0
      ? "Conditional — Remediation Required"
      : "Adequate / Audit-Ready";

  const sf1408Summary = {
    passCount,
    inProgressCount,
    failCount,
    totalCount: inputs.sf1408Items.length,
    readinessScorePct,
    auditDetermination,
  };

  return {
    inputs,
    scrubbedLines,
    totalUnallowableScrubbedCents,
    totalExecCompExcessCents,
    cas405DirectUnallowablesInGaBaseCents,
    totalDirectLaborCents,
    totalIndirectLaborCents,
    totalLaborBaseCents,
    fringeAllocatedToDirectOnsiteCents,
    fringeAllocatedToDirectOffsiteCents,
    fringeAllocatedToOhOnsiteCents,
    fringeAllocatedToOhOffsiteCents,
    fringeAllocatedToMsCents,
    fringeAllocatedToGaCents,
    fringeAllocationReconciledCents,
    fringe,
    overheadOnsite,
    overheadOffsite,
    msHandling,
    ga,
    gaBaseBreakdown: {
      directLaborCents: totalDirectLaborCents,
      directFringeCents,
      appliedOverheadCents,
      directSubcontractsCents,
      directMaterialsCents,
      directOdcTravelCents,
      appliedMsCents,
      cas405UnallowableDirectCents: cas405DirectUnallowablesInGaBaseCents,
      excludedForValueAddedCents,
      totalGaBaseCents: gaBaseCents,
    },
    cas410SingleElementWarning,
    wrapRates,
    pricedLaborCategories,
    totalProposalLaborPriceCents,
    totalProposalLaborCostCents,
    totalProposalFeeCents,
    contractIcsResults,
    totalProvisionalBilledCents,
    totalActualClaimableCents,
    netIcsVarianceCents,
    totalUnderBilledReceivableCents,
    totalOverBilledLiabilityCents,
    glVarianceJe,
    sf1408Summary,
  };
}
