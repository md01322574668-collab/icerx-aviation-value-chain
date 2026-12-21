import { readFileSync } from "node:fs";

const SOURCES = Object.freeze({
  downloads: "https://ourairports.com/data/",
  dictionary: "https://ourairports.com/help/data-dictionary.html",
  csv: "https://davidmegginson.github.io/ourairports-data/airports.csv",
});
const APPROVED_EDITIONS = new Set([SOURCES.csv, "https://ourairports.com/data/airports.csv"]);
const MODES = new Set(["live", "cache", "stale_cache", "offline_cache", "local_snapshot"]);
const TYPES = ["balloonport", "heliport", "large_airport", "medium_airport", "seaplane_base", "small_airport"];
const COUNTS = [
  "listed_sites", "scheduled_sites", "iata_coded_sites", "scheduled_status_missing", "invalid_iata_codes",
];
const AUDIT = [
  "total_rows", "included", "closed", "invalid_country", "invalid_identifier", "unknown_type", "duplicate_identifier",
];
const MAX_BYTES = 64 * 1024;
const MAX_COUNTRIES = 8;
const MAX_LOOKUPS = 4;
const LIMITATIONS = Object.freeze([
  "These are counts of catalog records, not a complete facility census.",
  "Scheduled-service status is a catalog flag, not flight count, passenger volume, frequency or current service.",
  "The scheduled share divides scheduled-flagged records by all included non-closed records; unknown flags are counted separately.",
  "Missing countries or records are not evidence of zero infrastructure. List and rank countries only as requested.",
  "Inventory changes may reflect edits or data quality; they are not inputs for flight operations, safety, or site/security assessment.",
]);

function originEndpoint(dataBase) {
  let base;
  try {
    base = new URL(dataBase);
  } catch {
    throw new TypeError("Research data base must be an absolute server-configured URL");
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      base.search || base.hash || base.pathname !== "/") {
    throw new TypeError("Research data base must be an HTTP(S) origin without credentials");
  }
  return new URL("/v1/countries", base);
}

function countriesParam(params) {
  if (!params || typeof params !== "object" || Object.keys(params).some((k) => k !== "countries") ||
      !Array.isArray(params.countries) || params.countries.length < 1 ||
      params.countries.length > MAX_COUNTRIES ||
      params.countries.some((s) => typeof s !== "string" || !/^[a-z]{2}$/i.test(s.trim()))) {
    throw new TypeError("Provide one to eight ISO-style two-letter country codes only");
  }
  return [...new Set(params.countries.map((s) => s.trim().toUpperCase()))];
}

function numeric(value, min = 0, max = Number.MAX_SAFE_INTEGER, integer = true) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      (integer && !Number.isSafeInteger(value)) || value < min || value > max) {
    throw new Error("Invalid aggregate numeric value");
  }
  return value;
}

export async function readAggregateJson(response) {
  if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("Aggregate endpoint returned no usable report");
  }
  const advertised = Number(response.headers.get("content-length"));
  if (advertised > MAX_BYTES || !response.body) {
    throw new Error("Aggregate response missing or oversized");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let received = 0;
  let text = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      received += part.value.byteLength;
      if (received > MAX_BYTES) throw new Error("Aggregate response oversized");
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function validateCoverageReport(payload, requested) {
  const source = payload?.source;
  if (!MODES.has(payload?.mode) || !APPROVED_EDITIONS.has(source?.url) ||
      typeof source?.acquired_at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(source.acquired_at) ||
      !Number.isFinite(Date.parse(source.acquired_at)) ||
      typeof source.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(source.sha256) ||
      !Array.isArray(payload.countries) || payload.countries.length > requested.length ||
      !Array.isArray(payload.missing_countries) || payload.missing_countries.length > requested.length) {
    throw new Error("Aggregate report has unverifiable provenance or selection");
  }

  const seen = new Set();
  const rows = payload.countries.map((row) => {
    if (!requested.includes(row?.country) || seen.has(row.country)) {
      throw new Error("Report country not in requested scope");
    }
    seen.add(row.country);
    const measures = Object.fromEntries(COUNTS.map((name) => [name, numeric(row[name])]));
    if (!measures.listed_sites || measures.scheduled_sites + measures.scheduled_status_missing > measures.listed_sites ||
        measures.iata_coded_sites + measures.invalid_iata_codes > measures.listed_sites || !row.by_type ||
        typeof row.by_type !== "object" || Array.isArray(row.by_type)) {
      throw new Error("Inconsistent country aggregate totals");
    }
    const byType = Object.fromEntries(TYPES.filter((name) => Object.hasOwn(row.by_type, name))
      .map((name) => [name, numeric(row.by_type[name])]));
    const share = numeric(row.scheduled_share_pct, 0, 100, false);
    if (Object.values(byType).reduce((sum, n) => sum + n, 0) !== measures.listed_sites ||
        Math.abs(share - measures.scheduled_sites / measures.listed_sites * 100) > 0.006) {
      throw new Error("Inconsistent country counts or shares");
    }
    return { country: row.country, ...measures, scheduled_share_pct: share, by_type: byType };
  });

  const missing = requested.filter((code) => !seen.has(code));
  if (new Set(payload.missing_countries).size !== missing.length ||
      payload.missing_countries.length !== missing.length ||
      payload.missing_countries.some((code) => !missing.includes(code))) {
    throw new Error("Report does not account for each requested country");
  }

  const audit = Object.fromEntries(AUDIT.map((name) => [name, numeric(payload.audit?.[name])]));
  const provenance = {
    url: source.url,
    retrievedAt: new Date(source.acquired_at).toISOString(),
    sha256: source.sha256,
    mode: payload.mode,
  };
  const sourceLastModified = source.last_modified;
  if (typeof sourceLastModified === "string" && sourceLastModified.length <= 64 &&
      /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(sourceLastModified) &&
      Number.isFinite(Date.parse(sourceLastModified))) {
    provenance.lastModified = new Date(sourceLastModified).toISOString();
  }
  return {
    provenance,
    audit_global: audit,
    countries: rows.sort((a, b) => requested.indexOf(a.country) - requested.indexOf(b.country)),
    missing_countries: missing,
    limitations: LIMITATIONS,
  };
}

function result(details) {
  const isError = ["unavailable", "limit_reached"].includes(details.status);
  return { details, ...(isError ? { isError } : {}), content: [{ type: "text", text: JSON.stringify(details) }] };
}

const noParams = { type: "object", properties: {}, additionalProperties: false };

function assertNoParams(params) {
  if (!params || typeof params !== "object" || Array.isArray(params) || Object.keys(params).length) {
    throw new TypeError("This tool takes no arguments");
  }
}

export function makeResearchTools({ dataBase, signal, fetchImpl = globalThis.fetch, evidence = [] }) {
  const endpoint = originEndpoint(dataBase);
  let lookups = 0;
  let selectedEdition = null;

  function record(entry) {
    if (!evidence.some((item) => item.title === entry.title && item.url === entry.url &&
        item.retrievedAt === entry.retrievedAt && JSON.stringify(item.details) === JSON.stringify(entry.details))) {
      evidence.push(entry);
    }
  }

  return [
    {
      name: "country_coverage",
      label: "Country-level inventory coverage",
      description: "Read 1–8 national OurAirports aggregate reports in a single edition for like-for-like catalog comparisons.",
      executionMode: "sequential",
      replay: "safe",
      parameters: {
        type: "object", required: ["countries"], additionalProperties: false,
        properties: { countries: {
          type: "array", minItems: 1, maxItems: MAX_COUNTRIES,
          items: { type: "string", pattern: "^[a-zA-Z]{2}$" },
          description: "ISO-style two-letter countries or territories, e.g. US, CA",
        } },
      },
      async execute(_id, params, callSignal) {
        const requested = countriesParam(params);
        const unassigned = requested.filter((country) => country === "ZZ");
        const national = requested.filter((country) => country !== "ZZ");
        if (national.length === 0) {
          return result({ status: "unavailable", message: "ZZ denotes an unassigned country, not a national aggregate." });
        }
        if (++lookups > MAX_LOOKUPS) {
          return result({ status: "limit_reached", message: "Use existing results or narrow the question." });
        }
        const url = new URL(endpoint);
        for (const country of national) url.searchParams.append("country", country);
        url.searchParams.set("limit", String(national.length));
        const requestSignal = AbortSignal.any([signal, callSignal, AbortSignal.timeout(8_000)].filter(Boolean));
        let report;
        try {
          const response = await fetchImpl(url, {
            method: "GET", headers: { Accept: "application/json" }, redirect: "error", signal: requestSignal,
          });
          report = validateCoverageReport(await readAggregateJson(response), national);
          if (selectedEdition !== null && selectedEdition !== report.provenance.sha256) {
            return result({ status: "unavailable",
              message: "The inventory edition changed during this request. Do not combine results across editions; retry the complete comparison together." });
          }
          selectedEdition = report.provenance.sha256;
        } catch {
          return result({ status: "unavailable", message: "A verified national aggregate was not available; do not guess." });
        }
        record({
          title: "OurAirports national inventory aggregates",
          url: report.provenance.url,
          retrievedAt: report.provenance.retrievedAt,
          details: {
            mode: report.provenance.mode, editionSha256: report.provenance.sha256,
            countries: report.countries.map((item) => item.country), missingCountries: report.missing_countries,
          },
        });
        return result({ status: "ok", ...report,
          ...(unassigned.length ? { unassigned_codes: unassigned, unassigned_note: "ZZ is not a national aggregate." } : {}),
        });
      },
    },
    {
      name: "coverage_methodology",
      label: "Coverage methodology",
      description: "Explain catalog inclusion, denominator, counted service flags, quality checks and interpretation limits.",
      parameters: noParams,
      async execute(_id, params) {
        assertNoParams(params);
        record({ title: "OurAirports data dictionary", url: SOURCES.dictionary });
        record({ title: "OurAirports downloads and reuse notes", url: SOURCES.downloads });
        return result({
          source: SOURCES.dictionary,
          inclusion: "Recognized non-closed catalog records with a two-letter country and unique nonempty identifier. First accepted identifier record wins.",
          quality: "Country results provide missing scheduled status, invalid nonempty IATA fields, and type totals; exclusion audit is global, not a country count.",
          units: "Site counts, or percent of all listed included sites. Differences in shares use percentage points.",
          limitations: LIMITATIONS,
        });
      },
    },
    {
      name: "edition_availability",
      label: "Snapshot edition availability",
      description: "Say whether archived national aggregate snapshots are configured for a historical comparison.",
      parameters: noParams,
      async execute(_id, params) {
        assertNoParams(params);
        record({ title: "OurAirports downloads and reuse notes", url: SOURCES.downloads });
        return result({
          status: "not_supported",
          message: "This service exposes one inventory edition per comparison. No archived national aggregate sources are configured for this assistant.",
          alternative: "Compare countries in the same edition. Do not infer time-series changes from retrieval dates, or follow user-supplied URLs.",
        });
      },
    },
  ];
}

const SKILLS = [
  "coverage-research",
  "snapshot-provenance",
];

export function loadSkillInstructions({commercial = false} = {}) {
  const names = commercial ? [...SKILLS, "route-economics", "disruption-impact"] : SKILLS;
  return names.map((name) => {
    const raw = readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), "utf8");
    const match = /^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
    if (!match || raw.length > 12_000 || !match[1].split(/\r?\n/).includes(`name: ${name}`)) {
      throw new Error(`Invalid built-in research skill: ${name}`);
    }
    return `## ${name}\n${match[2].trim()}`;
  }).join("\n\n");
}
