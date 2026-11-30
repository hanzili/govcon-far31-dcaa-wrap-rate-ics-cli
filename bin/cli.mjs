#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  VALID_GA_BASE_METHODS,
  VALID_OVERHEAD_BASE_MODES,
  VALID_TIER_STRUCTURES,
  computeGovConModel,
  normalizeGovConInputs,
  toCents,
} from "../src/engine.mjs";
import { GOVCON_PRESETS, PRESET_IDS, getPresetById } from "../src/presets.mjs";
import {
  formatFullReportMarkdown,
  formatGlJeCsv,
  formatIcsCsv,
  formatIcsMarkdown,
  formatRatesCsv,
  formatRatesMarkdown,
  formatSf1408Csv,
  formatSf1408Markdown,
  formatWrapCsv,
  formatWrapMarkdown,
} from "../src/formatters.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`govcon-rates v${VERSION}
Zero-dependency, 100% offline Node.js CLI & ESM library for GovCon FAR Part 31 &
DCAA indirect cost rates (2/3/4-tier), penny-reconciled Fringe allocation, CAS 410
G&A bases (TCI / Value-Added / Single-Element), FAR 31.205 unallowable & NDAA
executive comp cap scrubbing, CAS 405 unallowable direct base retention, compounding
On-Site & Client-Site Wrap Rates, proposal LCAT pricing with FAR 52.237-10
Uncompensated Overtime dilution, Provisional Billing Rate vs Actual ICS Schedule H/I
variance (CPFF / T&M / FFP), balanced $0.00 ASC 606 GL Variance Accrual JEs, and
10-point DCAA SF 1408 Pre-Award Accounting System readiness.

USAGE:
  govcon-rates --demo [options]
  govcon-rates [report|rates|wrap|ics|sf1408] --preset <id> [options]
  govcon-rates [report|rates|wrap|ics|sf1408] --input <file.json|-> [options]
  govcon-rates sample [preset] [-o <path>]
  govcon-rates presets [--json]

SUBCOMMANDS:
  report                 Full FAR 31 Pools, Wrap/LCAT, ICS Schedule H/I, GL JE & SF 1408 report (default)
  rates                  Indirect cost rate pools, penny-reconciled Fringe, FAR 31.205 scrub & CAS 410 base
  wrap                   Compounding On-Site/Off-Site Wrap Rates & Proposal LCAT bill-rate build-up
  ics                    Provisional Billing Rate vs Actual ICS Schedule H/I variance & $0.00 ASC 606 GL JE
  sf1408                 10-Point DCAA SF 1408 Pre-Award Accounting System readiness scorecard
  sample [preset]        Emit synthetic preset JSON fixture to stdout or -o <path>
  presets                List built-in GovCon presets

INPUT & MODEL OPTIONS:
  --demo                             Run built-in DoD 3-Tier TCI demo (Aegis Federal Systems LLC)
  --preset <id>                      Select built-in synthetic GovCon preset:
                                       dod_3tier_tci      — DoD Systems Eng (3-Tier · TCI · CPFF/T&M/FFP)
                                       cyber_4tier_va     — 4-Tier On/Off-Site OH + M&S (CAS 410 Value-Added)
                                       sbir_2tier_startup — SBIR Phase II Startup (2-Tier · SF 1408 gaps)
                                       gsa_tm_ffp_mix     — GSA MAS T&M/FFP + FAR 52.237-10 Uncomp OT
  -i, --input <file.json|->          Load GovCon JSON model file (or "-" for stdin)
  --stdin                            Read GovCon JSON model directly from stdin
  --tier <2-tier|3-tier|4-tier>      Override indirect rate tier structure
  --ga-base <tci|value_added|single_element>  Override CAS 410 G&A allocation base
  --oh-base <dl_plus_fringe|dl_only> Override Overhead allocation base mode
  --exec-cap <usd>                   Override FAR 31.205-6(p) NDAA exec comp cap (USD dollars)
  --hours <n>                        Override standard productive hours/year (e.g. 1920 or 2080)
  --uncomp-ot / --no-uncomp-ot       Enable or disable FAR 52.237-10 Uncompensated Overtime dilution
  --ot-hours <n>                     Override total worked hours/year for Uncompensated OT dilution

OUTPUT OPTIONS:
  --json                             Output complete structured JSON calculation result
  --csv                              Output CSV schedule for active subcommand (pools / wrap / ics / sf1408)
  --je-csv                           Output balanced $0.00 ASC 606 GL Variance Accrual JE CSV
  -o, --output <path>                Write output to file instead of stdout

CI GUARDRAILS (exit code 2 on trigger):
  --fail-on-unallowables             Exit 2 if any FAR 31.205 unallowables or exec comp excesses exist
  --fail-on-overbilling              Exit 2 if any contract has an Over-Billing Refund Liability (> $0)
  --fail-on-sf1408-gap               Exit 2 if SF 1408 readiness has any Fail or In-Progress criteria

GENERAL OPTIONS:
  -h, --help                         Show help
  -v, --version                      Show version

EXAMPLES:
  govcon-rates --demo
  govcon-rates rates --preset cyber_4tier_va
  govcon-rates wrap --preset gsa_tm_ffp_mix --csv
  govcon-rates ics --preset dod_3tier_tci --je-csv -o out/ics-variance-je.csv
  govcon-rates sf1408 --preset sbir_2tier_startup --fail-on-sf1408-gap
  govcon-rates sample cyber_4tier_va | govcon-rates report --input - --json

Companion Browser Workbench (100% local): https://govcon.hanzilla.co
Offline B2B Finance Toolkit:              https://tools.hanzilla.co`);
}

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  const booleanKeys = new Set([
    "help",
    "version",
    "demo",
    "stdin",
    "json",
    "csv",
    "je-csv",
    "uncomp-ot",
    "no-uncomp-ot",
    "fail-on-unallowables",
    "fail-on-overbilling",
    "fail-on-sf1408-gap",
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-o" || token === "--output") {
      flags.output = argv[++i];
    } else if (token === "-i" || token === "--input") {
      flags.input = argv[++i];
    } else if (token === "-") {
      positionals.push("-");
    } else if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const rawVal = token.slice(eqIdx + 1);
        flags[key] = booleanKeys.has(key)
          ? ["true", "1", "yes"].includes(rawVal.toLowerCase())
          : rawVal;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (booleanKeys.has(key)) {
          if (
            next !== undefined &&
            ["true", "false", "1", "0", "yes", "no"].includes(next.toLowerCase())
          ) {
            flags[key] = ["true", "1", "yes"].includes(next.toLowerCase());
            i += 1;
          } else {
            flags[key] = true;
          }
        } else if (next === undefined || (next.startsWith("-") && next !== "-")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return { flags, positionals };
}

function readTextSource(fileArg) {
  if (fileArg === "-") {
    return fs.readFileSync(0, "utf8");
  }
  const abs = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(abs)) {
    throw new Error(`Input file not found: ${fileArg}`);
  }
  return fs.readFileSync(abs, "utf8");
}

function emitOutput(content, outputPath) {
  const normalized = content.endsWith("\n") ? content : `${content}\n`;
  if (outputPath) {
    const abs = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, normalized, "utf8");
    console.error(`Wrote output to ${abs}`);
    return abs;
  }
  process.stdout.write(normalized);
  return null;
}

function loadInputs(inputPath, flags) {
  let inputs;
  let sourceLabel;

  if (inputPath) {
    const rawText = readTextSource(inputPath);
    const trimmed = rawText.trim();
    if (!trimmed) {
      throw new Error("Input JSON payload is empty.");
    }
    const parsed = JSON.parse(trimmed);
    inputs = normalizeGovConInputs(parsed);
    sourceLabel = inputPath === "-" ? "stdin" : inputPath;
  } else {
    const preset = getPresetById(flags.preset || "dod_3tier_tci");
    inputs = normalizeGovConInputs(preset.inputs);
    sourceLabel = `preset:${preset.id}`;
  }

  if (flags.tier !== undefined) {
    const tier = String(flags.tier).trim().toLowerCase();
    if (!VALID_TIER_STRUCTURES.includes(tier)) {
      throw new Error(
        `Invalid --tier "${flags.tier}". Expected one of: ${VALID_TIER_STRUCTURES.join(", ")}.`
      );
    }
    inputs.tierStructure = tier;
  }

  if (flags["ga-base"] !== undefined) {
    const gaBase = String(flags["ga-base"]).trim().toLowerCase();
    if (!VALID_GA_BASE_METHODS.includes(gaBase)) {
      throw new Error(
        `Invalid --ga-base "${flags["ga-base"]}". Expected one of: ${VALID_GA_BASE_METHODS.join(", ")}.`
      );
    }
    inputs.gaBaseMethod = gaBase;
  }

  if (flags["oh-base"] !== undefined) {
    const ohBase = String(flags["oh-base"]).trim().toLowerCase();
    if (!VALID_OVERHEAD_BASE_MODES.includes(ohBase)) {
      throw new Error(
        `Invalid --oh-base "${flags["oh-base"]}". Expected one of: ${VALID_OVERHEAD_BASE_MODES.join(", ")}.`
      );
    }
    inputs.overheadBaseMode = ohBase;
  }

  if (flags["exec-cap"] !== undefined) {
    inputs.execCompCapCents = Math.max(0, toCents(flags["exec-cap"]));
  }

  if (flags.hours !== undefined) {
    const hrs = Number(flags.hours);
    if (!Number.isFinite(hrs) || hrs <= 0) {
      throw new Error(`Invalid --hours "${flags.hours}". Expected a positive integer.`);
    }
    inputs.productiveHoursPerYear = Math.round(hrs);
  }

  if (flags["uncomp-ot"]) inputs.uncompensatedOtEnabled = true;
  if (flags["no-uncomp-ot"]) inputs.uncompensatedOtEnabled = false;

  if (flags["ot-hours"] !== undefined) {
    const ot = Number(flags["ot-hours"]);
    if (!Number.isFinite(ot) || ot <= 0) {
      throw new Error(`Invalid --ot-hours "${flags["ot-hours"]}". Expected a positive integer.`);
    }
    inputs.uncompensatedOtHoursPerYear = Math.round(ot);
    if (!flags["no-uncomp-ot"]) {
      inputs.uncompensatedOtEnabled = true;
    }
  }

  return { inputs, sourceLabel };
}

function applyGuardrails(result, flags) {
  let exitCode = 0;
  if (flags["fail-on-unallowables"] && result.totalUnallowableScrubbedCents > 0) {
    exitCode = 2;
  }
  if (flags["fail-on-overbilling"] && result.totalOverBilledLiabilityCents > 0) {
    exitCode = 2;
  }
  if (
    flags["fail-on-sf1408-gap"] &&
    (result.sf1408Summary.failCount > 0 || result.sf1408Summary.inProgressCount > 0)
  ) {
    exitCode = 2;
  }
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

function handleRunCommand(mode, args, flags) {
  const inputPath = flags.stdin ? "-" : flags.input || args[0] || null;
  if (!inputPath && !flags.demo && !flags.preset && mode === "default") {
    printHelp();
    return;
  }

  const effectiveFlags = { ...flags };
  if (!inputPath && !effectiveFlags.preset) {
    effectiveFlags.preset = "dod_3tier_tci";
  }

  const { inputs, sourceLabel } = loadInputs(inputPath, effectiveFlags);
  const result = computeGovConModel(inputs);

  if (effectiveFlags["je-csv"]) {
    emitOutput(formatGlJeCsv(result), effectiveFlags.output);
  } else if (effectiveFlags.json) {
    let payload;
    if (mode === "rates") {
      payload = {
        source: sourceLabel,
        companyName: result.inputs.companyName,
        fiscalYear: result.inputs.fiscalYear,
        tierStructure: result.inputs.tierStructure,
        gaBaseMethod: result.inputs.gaBaseMethod,
        overheadBaseMode: result.inputs.overheadBaseMode,
        totalUnallowableScrubbedCents: result.totalUnallowableScrubbedCents,
        totalExecCompExcessCents: result.totalExecCompExcessCents,
        cas405DirectUnallowablesInGaBaseCents: result.cas405DirectUnallowablesInGaBaseCents,
        fringeAllocationReconciledCents: result.fringeAllocationReconciledCents,
        fringe: result.fringe,
        overheadOnsite: result.overheadOnsite,
        overheadOffsite: result.overheadOffsite,
        msHandling: result.msHandling,
        ga: result.ga,
        gaBaseBreakdown: result.gaBaseBreakdown,
        cas410SingleElementWarning: result.cas410SingleElementWarning,
        scrubbedLines: result.scrubbedLines,
      };
    } else if (mode === "wrap") {
      payload = {
        source: sourceLabel,
        companyName: result.inputs.companyName,
        fiscalYear: result.inputs.fiscalYear,
        wrapRates: result.wrapRates,
        pricedLaborCategories: result.pricedLaborCategories,
        totalProposalLaborCostCents: result.totalProposalLaborCostCents,
        totalProposalFeeCents: result.totalProposalFeeCents,
        totalProposalLaborPriceCents: result.totalProposalLaborPriceCents,
      };
    } else if (mode === "ics") {
      payload = {
        source: sourceLabel,
        companyName: result.inputs.companyName,
        fiscalYear: result.inputs.fiscalYear,
        contractIcsResults: result.contractIcsResults,
        totalProvisionalBilledCents: result.totalProvisionalBilledCents,
        totalActualClaimableCents: result.totalActualClaimableCents,
        totalUnderBilledReceivableCents: result.totalUnderBilledReceivableCents,
        totalOverBilledLiabilityCents: result.totalOverBilledLiabilityCents,
        netIcsVarianceCents: result.netIcsVarianceCents,
        glVarianceJe: result.glVarianceJe,
      };
    } else if (mode === "sf1408") {
      payload = {
        source: sourceLabel,
        companyName: result.inputs.companyName,
        fiscalYear: result.inputs.fiscalYear,
        sf1408Summary: result.sf1408Summary,
        sf1408Items: result.inputs.sf1408Items,
      };
    } else {
      payload = {
        source: sourceLabel,
        ...result,
      };
    }
    emitOutput(JSON.stringify(payload, null, 2), effectiveFlags.output);
  } else if (effectiveFlags.csv) {
    if (mode === "wrap") {
      emitOutput(formatWrapCsv(result), effectiveFlags.output);
    } else if (mode === "ics") {
      emitOutput(formatIcsCsv(result), effectiveFlags.output);
    } else if (mode === "sf1408") {
      emitOutput(formatSf1408Csv(result), effectiveFlags.output);
    } else {
      emitOutput(formatRatesCsv(result), effectiveFlags.output);
    }
  } else if (mode === "rates") {
    emitOutput(formatRatesMarkdown(result), effectiveFlags.output);
  } else if (mode === "wrap") {
    emitOutput(formatWrapMarkdown(result), effectiveFlags.output);
  } else if (mode === "ics") {
    emitOutput(formatIcsMarkdown(result), effectiveFlags.output);
  } else if (mode === "sf1408") {
    emitOutput(formatSf1408Markdown(result), effectiveFlags.output);
  } else {
    emitOutput(formatFullReportMarkdown(result), effectiveFlags.output);
  }

  applyGuardrails(result, effectiveFlags);
}

function handleSample(args, flags) {
  const presetKey = args[0] || flags.preset || "dod_3tier_tci";
  const preset = getPresetById(presetKey);
  emitOutput(
    JSON.stringify(
      {
        preset: preset.id,
        name: preset.name,
        tagline: preset.tagline,
        inputs: preset.inputs,
      },
      null,
      2
    ),
    flags.output
  );
}

function handlePresets(flags) {
  if (flags.json) {
    emitOutput(
      JSON.stringify(
        GOVCON_PRESETS.map((p) => ({
          id: p.id,
          name: p.name,
          tagline: p.tagline,
          companyName: p.inputs.companyName,
          tierStructure: p.inputs.tierStructure,
          gaBaseMethod: p.inputs.gaBaseMethod,
        })),
        null,
        2
      ),
      flags.output
    );
    return;
  }
  const lines = GOVCON_PRESETS.map(
    (p) => `- \`${p.id}\`: **${p.name}** (${p.inputs.companyName}) — ${p.tagline}`
  );
  emitOutput(lines.join("\n"), flags.output);
}

function main() {
  const { flags, positionals } = parseFlags(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }
  if (flags.help || (positionals.length === 0 && Object.keys(flags).length === 0)) {
    printHelp();
    return;
  }

  const cmd = positionals[0];
  if (cmd === "sample") {
    handleSample(positionals.slice(1), flags);
  } else if (cmd === "presets") {
    handlePresets(flags);
  } else if (cmd === "report") {
    handleRunCommand("report", positionals.slice(1), flags);
  } else if (cmd === "rates") {
    handleRunCommand("rates", positionals.slice(1), flags);
  } else if (cmd === "wrap") {
    handleRunCommand("wrap", positionals.slice(1), flags);
  } else if (cmd === "ics") {
    handleRunCommand("ics", positionals.slice(1), flags);
  } else if (cmd === "sf1408") {
    handleRunCommand("sf1408", positionals.slice(1), flags);
  } else {
    if (cmd && !cmd.startsWith("-") && PRESET_IDS.includes(cmd)) {
      throw new Error(`Unknown subcommand "${cmd}". Did you mean: govcon-rates --preset ${cmd}`);
    }
    handleRunCommand("default", positionals, flags);
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
