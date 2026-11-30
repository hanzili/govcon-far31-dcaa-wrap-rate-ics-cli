# govcon-far31-dcaa-wrap-rate-ics-cli

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)
[![Tests: 51 Passing](https://img.shields.io/badge/Tests-51%20passing-brightgreen.svg)](test/engine.test.mjs)

A zero-dependency, 100% offline Node.js CLI & ESM library (`govcon-rates`) for federal government contractors, GovCon controllers, CFOs, pricing analysts, and ERP engineers computing **FAR Part 31 / DCAA indirect cost rates (2-Tier, 3-Tier & 4-Tier)**, **penny-reconciled Fringe allocations**, **CAS 410 G&A bases (TCI / Value-Added / Single-Element)**, **FAR 31.205 unallowable & FAR 31.205-6(p) NDAA executive compensation cap scrubs**, **CAS 405 unallowable direct base retention**, **compounding On-Site & Client-Site Wrap Rates**, **proposal LCAT bill-rate build-ups with FAR 52.237-10 Uncompensated Overtime dilution**, **Provisional Billing Rate vs. Actual ICS Schedule H/I true-ups (CPFF / T&M / FFP)**, **balanced `$0.00` ASC 606 GL Variance Accrual journal entries**, and **10-point DCAA SF 1408 Pre-Award Accounting System readiness** — with **zero proprietary wrap rates, executive compensation, contract pricing, or DCAA audit workpapers ever leaving your machine**:

1. **Deterministic Integer-Cent USD Arithmetic (Zero Floating-Point Drift):** Every pool, base, LCAT hourly build-up, contract true-up, and GL journal entry executes in exact integer cents, with largest-remainder proportional Fringe allocation guaranteeing `$0.00` penny reconciliation across all labor pools.
2. **2-Tier, 3-Tier & 4-Tier Indirect Pool Cascades (100% Labor Conservation):** Switch cleanly between **2-Tier** (Fringe + G&A for SBIR/STTR startups), **3-Tier** (Fringe + Unified Overhead + G&A), and **4-Tier** (Fringe + On-Site Overhead + Client-Site/Off-Site Overhead + Material & Subcontract Handling + G&A), with `dl_plus_fringe` or `dl_only` Overhead base support.
3. **FAR 31.205 Unallowable Scrub, FAR 31.205-6(p) NDAA Comp Cap & CAS 405 Base Retention:** Strips expressly unallowable accounts (alcohol, entertainment, lobbying, interest, bad debts, penalties) and excess executive compensation above the configurable statutory NDAA/OMB benchmark cap, while retaining `direct_unallowable` costs in the G&A denominator per **CAS 405**.
4. **CAS 410 G&A Base Comparison & Compounding Wrap Rate Pricing:** Models **Total Cost Input (`TCI`)**, **Value-Added** (excluding Subcontracts, Direct Materials, and M&S), and **Single-Element** (with automatic `>20%` non-labor distortion warning under `CAS 410-50(d)`), computing true compounding On-Site and Client-Site wrap multipliers and LCAT proposal rates with optional **FAR 52.237-10 Uncompensated Overtime** hourly dilution.
5. **Provisional Billing Rate vs. Actual ICS Schedule H/I True-Up, `$0.00` ASC 606 GL JE & SF 1408 Scorecard:** Computes contract-level Over-Billing Refund Liabilities (`2140`) and Under-Billing Completion Voucher Receivables (`1215`) across **CPFF (`FAR 52.216-7`)**, **T&M (`FAR 52.232-7` ODC/SubK-only)**, and **FFP (`$0.00` Gov true-up)** contracts, emits a strictly balanced `$0.00` gross-presentation ASC 606 GL journal entry, and scores all **10 DCAA SF 1408** pre-award accounting system criteria.

> **Prefer an interactive, 100% browser-local GovCon FAR Part 31, Wrap Rate & DCAA ICS visual workbook (zero financial data uploaded to any server)?**
> Use **[GovConRateSheet (`https://govcon.hanzilla.co`)](https://govcon.hanzilla.co)** · Explore the full offline B2B finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.

## Quick Start

Requires Node.js `>= 18.0.0` (zero runtime dependencies — no `npm install` needed).

```bash
# 1. Run built-in DoD 3-Tier TCI demo (Aegis Federal Systems LLC)
node bin/cli.mjs --demo

# 2. Run targeted subcommands across any of the 4 built-in presets
node bin/cli.mjs rates  --preset dod_3tier_tci
node bin/cli.mjs rates  --preset cyber_4tier_va
node bin/cli.mjs wrap   --preset gsa_tm_ffp_mix
node bin/cli.mjs ics    --preset dod_3tier_tci
node bin/cli.mjs sf1408 --preset sbir_2tier_startup

# 3. Export structured JSON, subcommand CSV, or balanced $0.00 ASC 606 GL JE CSV
node bin/cli.mjs report --preset dod_3tier_tci --json
node bin/cli.mjs wrap   --preset gsa_tm_ffp_mix --csv -o out/lcat-pricing.csv
node bin/cli.mjs ics    --preset dod_3tier_tci --je-csv -o out/ics-variance-je.csv

# 4. Generate a JSON fixture with `sample` and pipe into `-i -` (stdin)
node bin/cli.mjs sample cyber_4tier_va | node bin/cli.mjs report --input - --json

# 5. Load a local JSON model with live what-if overrides (e.g. 2026 $695K OFPP cap, Value-Added G&A)
node bin/cli.mjs report -i samples/dod_3tier_tci.json --tier 4-tier --ga-base value_added --exec-cap 695000

# 6. Run CI audit guardrails (exit code 2 on policy breach)
node bin/cli.mjs rates  --preset dod_3tier_tci --fail-on-unallowables
node bin/cli.mjs ics    --preset dod_3tier_tci --fail-on-overbilling
node bin/cli.mjs sf1408 --preset cyber_4tier_va --fail-on-sf1408-gap   # exits 0 (100% pass)
node bin/cli.mjs sf1408 --preset sbir_2tier_startup --fail-on-sf1408-gap # exits 2

# 7. CLI metadata
node bin/cli.mjs --help
node bin/cli.mjs --version
```

## Built-In Synthetic GovCon Presets & Verified Outputs

| Preset ID | Entity & Structure | Allowable Fringe / OH / M&S / G&A | Unallowables Scrubbed | On-Site / Off-Site Bill Wrap | Net ICS Variance (GL JE Tie-Out) | SF 1408 Readiness |
| --- | --- | --- | ---: | :---: | ---: | --- |
| `dod_3tier_tci` | **Aegis Federal Systems LLC** (`3-tier` · `TCI`) | `35.04%` / `38.94%` / `—` / `20.32%` (raw `23.10%`) | `$332,600.00` (incl. `$94K` exec cap + `$48K` CAS 405) | `2.4381x` / `2.4381x` | `+$511,621.79` (`$537,563.05` DR=CR) | `90%` (Conditional) |
| `cyber_4tier_va` | **Vanguard Cyber Mission Corp** (`4-tier` · `Value-Added`) | `32.01%` / `45.52%` On · `9.66%` Off / `4.96%` M&S / `31.14%` | `$234,000.00` (incl. `$118K` 2-exec cap + `$22K` CAS 405) | `2.7205x` / `2.0502x` | `+$445,712.46` (`$445,712.46` DR=CR) | `100%` (Adequate) |
| `sbir_2tier_startup` | **Helios Autonomous Robotics Inc.** (`2-tier` · `TCI`) | `26.01%` / `—` / `—` / `32.42%` (raw `34.65%`) | `$31,000.00` | `1.7854x` / `1.7854x` | `-$40,139.07` (`$40,139.07` DR=CR) | `75%` (Inadequate) |
| `gsa_tm_ffp_mix` | **Meridian Advisory Federal LLC** (`3-tier` · `TCI` · `Uncomp OT 2112h`) | `32.00%` / `20.70%` / `—` / `15.09%` (raw `15.81%`) | `$44,000.00` | `2.0172x` / `2.0172x` | `-$2,887.19` (`$2,887.19` DR=CR) | `90%` (Conditional) |

## Verified Example Output (`govcon-rates ics --preset dod_3tier_tci`)

```markdown
# DCAA ICS Schedule H / I Provisional vs. Actual Variance & ASC 606 GL JE — Aegis Federal Systems LLC

- **Fiscal Year:** FY 2025 | **Total True-Up Billed (Provisional):** $8,389,638.96 | **Total Actual Claimable:** $8,901,260.75
- **Under-Billed Receivable Asset (1215):** **$537,563.05** | **Over-Billed Refund Liability (2140):** **$25,941.26** | **Net ICS Variance:** **+$511,621.79**
- **ASC 606 / FAR 52.216-7 GL JE Tie-Out:** DR $537,563.05 = CR $537,563.05 (**BALANCED $0.00**)

## Schedule H / I Contract-Level True-Up

| Contract # | Agency | Type | Site | Direct Cost | Prov. Indirects | Actual Indirects | Billed (Cum.) | Actual Claimable | **Sched I Variance** | Settlement Status |
| --- | --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `W911QX-25-C-0041` | U.S. Army DEVCOM | CPFF | onsite | $2,780,000.00 | $2,541,363.96 | $2,515,422.70 | $5,636,363.96 | $5,610,422.70 | **-$25,941.26** | OVER-BILLED (Gov Refund Due) |
| `FA8750-25-C-0118` | USAF AFRL Rome | CPFF | offsite | $1,430,000.00 | $1,338,346.05 | $1,323,827.65 | $2,380,000.00 | $2,911,827.65 | **+$531,827.65** | UNDER-BILLED (Gov Receivable) |
| `47QTCA-25-D-0092` | DHS CISA (GSA MAS) | TM | offsite | $855,000.00 | $58,275.00 | $64,010.40 | $373,275.00 | $379,010.40 | **+$5,735.40** | UNDER-BILLED (Gov Receivable) |
| `N00178-25-F-4410` | NAVSEA SeaPort-NxG | FFP | onsite | $485,000.00 | $560,880.41 | $551,916.43 | $1,143,880.41 | $1,134,916.43 | **$0.00** | FFP ($0 Gov True-Up) |

## Balanced $0.00 ASC 606 Indirect Rate Variance Accrual JE (`JE-ICS-FY2025`, 2025-12-31)

| Account | Account Name | Debit (USD) | Credit (USD) | Memo |
| :---: | --- | ---: | ---: | --- |
| `1215` | Unbilled Receivables — DCAA Indirect Rate Under-Billing (Sched I) | $537,563.05 | | Accrue completion voucher receivable where Actual ICS rates exceed Provisional Billing Rates |
| `2140` | Accrued DCAA Over-Billing Refund Liability (Sched I) | | $25,941.26 | Reserve credit due to Government where Provisional Billing Rates exceeded Actual ICS rates |
| `4190` | Contract Revenue — Indirect Cost Rate Variance True-Up | | $511,621.79 | Net favorable indirect rate true-up revenue recognized under ASC 606 / FAR 52.216-7 |
| **TOTAL** | **Balanced Check ($0.00 variance) — BALANCED** | **$537,563.05** | **$537,563.05** | Gross Asset (1215) & Liability (2140) presentation |
```

## Included Sample Fixtures (`samples/`)

| Sample File | Preset | Scenario & FAR / CAS / DCAA Rules Exercised |
| --- | :---: | --- |
| [`samples/dod_3tier_tci.json`](samples/dod_3tier_tci.json) | `dod_3tier_tci` | 3-Tier DoD Systems Engineering contractor (`TCI` G&A, `$671K` NDAA exec cap scrub, `$48K` CAS 405 direct unallowable retained in G&A base, CPFF + T&M + FFP Schedule I true-up with gross `1215` & `2140` JE) |
| [`samples/cyber_4tier_va.json`](samples/cyber_4tier_va.json) | `cyber_4tier_va` | 4-Tier Cyber contractor (split On-Site `45.52%` vs. Client-Site `9.66%` OH, `4.96%` M&S Handling pool, CAS 410 Value-Added G&A, 2-exec NDAA cap, `100%` SF 1408 Adequate) |
| [`samples/sbir_2tier_startup.json`](samples/sbir_2tier_startup.json) | `sbir_2tier_startup` | Lean 2-Tier SBIR Phase II robotics startup (Fringe + G&A only, over-billing refund liability `-$40,139.07`, SF 1408 pre-award gaps flagged `Inadequate`) |
| [`samples/gsa_tm_ffp_mix.json`](samples/gsa_tm_ffp_mix.json) | `gsa_tm_ffp_mix` | GSA MAS T&M/FFP advisory firm with **FAR 52.237-10 Uncompensated Overtime** (`2,112` worked hours vs. `1,920` standard productive hours) hourly rate dilution |

## Programmatic ESM Library API

```js
import {
  computeGovConModel,
  computeWrapMultiplier,
  formatPct,
  formatUsdCents,
  formatWrap,
  getPresetById,
} from "govcon-far31-dcaa-wrap-rate-ics-cli";

const { inputs } = getPresetById("dod_3tier_tci");
const result = computeGovConModel(inputs);

console.log(formatPct(result.fringe.allowableRate));         // 35.04%
console.log(formatPct(result.overheadOnsite.allowableRate)); // 38.94%
console.log(formatPct(result.ga.allowableRate));             // 20.32%
console.log(formatWrap(result.wrapRates.onsiteBillWrap));    // 2.4381x
console.log(formatUsdCents(result.totalUnallowableScrubbedCents)); // $332,600.00
console.log(result.glVarianceJe.isBalanced);                 // true ($0.00 variance)

const wrap = computeWrapMultiplier(0.315, 0.428, 0.124, 0.08, "dl_plus_fringe", "tci");
console.log(formatWrap(wrap.billWrap));                      // 2.2795x
```

## CI / Automated Compliance Guardrails

Guardrail flags exit with status code **`2`** when triggered (while runtime/input errors exit **`1`** and clean passes exit **`0`**):

- `--fail-on-unallowables` — Exits `2` if any `FAR 31.205` expressly unallowable costs, `CAS 405` unallowable direct costs, or `FAR 31.205-6(p)` executive compensation cap excesses are present (`totalUnallowableScrubbedCents > 0`).
- `--fail-on-overbilling` — Exits `2` if any cost-reimbursable (`CPFF`) or `T&M` ODC/SubK contract carries a Schedule I Over-Billing Refund Liability due to the U.S. Government (`totalOverBilledLiabilityCents > 0`).
- `--fail-on-sf1408-gap` — Exits `2` if any of the 10 DCAA SF 1408 Pre-Award Accounting System criteria is `fail` or `in_progress` (i.e., not `100%` Adequate / Audit-Ready).

## Testing

```bash
npm test
# Runs 51 zero-dependency unit & CLI tests across 7 suites via `node --test`
```

## Disclaimer & License

> **Non-CPA / Non-DCAA Auditor Disclaimer:** This open-source CLI and ESM library is a 100% offline educational and preparation workpaper utility for federal government contractor indirect cost rates (`FAR Part 31`), unallowable cost scrubbing (`FAR 31.205` / `FAR 31.205-6(p)`), `CAS 405` / `CAS 410` G&A base modeling, compounding Wrap Rates, `FAR 52.237-10` Uncompensated Overtime dilution, DCAA Incurred Cost Submission (`ICS`) `Schedule H/I` true-ups, and `SF 1408` readiness self-assessments. It is **not** a CPA firm, government contracts attorney, DCAA auditor, or formal CAS Disclosure Statement approval tool. Full vs. modified CAS coverage, home-office allocations (`CAS 403`), IR&D/B&P pool treatment (`FAR 31.205-18`), Limitation of Cost/Funds clauses (`FAR 52.232-20`/`-22`), and agency-specific ACO billing rules vary by entity — always review final indirect rates, proposals, and ICS filings with a qualified GovCon CPA or government contracts counsel before submission to DCAA or your Cognizant Federal Agency Official (CFAO).

Licensed under the [MIT License](LICENSE). Built as the open-source CLI companion to **[GovConRateSheet (`https://govcon.hanzilla.co`)](https://govcon.hanzilla.co)** and the offline B2B finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.
