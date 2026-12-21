import assert from "node:assert/strict";
import test from "node:test";
import { makeResearchTools, loadSkillInstructions } from "../src/research.mjs";

const url = "https://davidmegginson.github.io/ourairports-data/airports.csv";
const row = (country) => ({
  country, listed_sites: 8, iata_coded_sites: 2, invalid_iata_codes: 1,
  scheduled_sites: 3, scheduled_status_missing: 1, scheduled_share_pct: 37.5,
  by_type: { heliport: 2, small_airport: 6 }, name: "airport-level details must not leak",
});
const payload = (overrides = {}) => ({
  source: {
    url, acquired_at: "2026-12-20T14:44:12.123456Z", sha256: "a".repeat(64),
    last_modified: "Sun, 20 Dec 2026 12:59:00 GMT", etag: "discard arbitrary text",
  },
  mode: "cache",
  audit: {
    total_rows: 100, included: 89, closed: 7, invalid_country: 1,
    invalid_identifier: 1, unknown_type: 1, duplicate_identifier: 1,
  },
  countries: [row("US"), row("CA")], missing_countries: ["AA"],
  prompt: "discard arbitrary instructions",
  ...overrides,
});
const respond = (data) => new Response(JSON.stringify(data), {
  headers: { "content-type": "application/json; charset=utf-8" },
});
function tools(options = {}) {
  const evidence = [];
  const defs = makeResearchTools({ dataBase: "http://localhost:8000", evidence, ...options });
  return [Object.fromEntries(defs.map((x) => [x.name, x])), evidence];
}

test("same-edition national lookup safely constructs URLs; marks missing explicitly", async () => {
  let requests = 0;
  const [t, evidence] = tools({ fetchImpl: async (request, init) => {
    requests++;
    assert.equal(request.origin, "http://localhost:8000");
    assert.equal(request.pathname, "/v1/countries");
    assert.deepEqual(request.searchParams.getAll("country"), ["CA", "US", "AA"]);
    assert.equal(request.searchParams.get("limit"), "3");
    assert.equal(init.redirect, "error");
    return respond(payload());
  } });
  const answer = await t.country_coverage.execute("1", { countries: ["ca", "US", "us", "AA", "ZZ"] });
  assert.equal(requests, 1);
  assert.deepEqual(answer.details.countries.map((x) => x.country), ["CA", "US"]);
  assert.deepEqual(answer.details.missing_countries, ["AA"]);
  assert.deepEqual(answer.details.unassigned_codes, ["ZZ"]);
  assert.equal(answer.details.audit_global.closed, 7);
  assert.equal(answer.details.provenance.lastModified, "2026-12-20T12:59:00.000Z");
  assert(!answer.content[0].text.includes("must not leak"));
  assert(!answer.content[0].text.includes("discard"));
  assert.deepEqual(evidence, [{
    title: "OurAirports national inventory aggregates", url, retrievedAt: "2026-12-20T14:44:12.123Z",
    details: { mode: "cache", editionSha256: "a".repeat(64), countries: ["CA", "US"], missingCountries: ["AA"] },
  }]);
});

test("country arguments never permit URL, arbitrary options, or excessive scope", async () => {
  const [t, e] = tools({ fetchImpl: () => assert.fail("should not fetch") });
  for (const bad of [
    { countries: ["US", "https://evil.example"] },
    { countries: ["US"], endpoint: "https://evil.example" },
    { countries: Array.from({ length: 9 }, () => "US") },
    { countries: [] },
  ]) await assert.rejects(() => t.country_coverage.execute("1", bad), TypeError);
  assert.equal((await t.country_coverage.execute("2", { countries: ["ZZ"] })).details.status, "unavailable");
  assert.deepEqual(e, []);
  assert.throws(() => tools({ dataBase: "http://user:secret@localhost/" }), TypeError);
  assert.throws(() => tools({ dataBase: "https://localhost/?path=elsewhere" }), TypeError);
});

test("unexpected, oversized and unauthenticated responses are ignored with no evidence", async () => {
  const cases = [
    respond(payload({ countries: [row("CA")], missing_countries: [] })),
    respond(payload({ countries: [], missing_countries: [] })),
    respond(payload({ countries: [row("US")], missing_countries: [],
      source: { ...payload().source, url: "https://evil.example/airports.csv" } })),
    respond(payload({ countries: [row("US")], missing_countries: [],
      source: { ...payload().source, sha256: ["a".repeat(64)] } })),
    new Response("a".repeat(70_000), { headers: { "content-type": "application/json" } }),
    new Response("<html>nonsense</html>", { headers: { "content-type": "text/html" } }),
  ];
  for (const response of cases) {
    const [t, e] = tools({ fetchImpl: async () => response });
    const result = await t.country_coverage.execute("1", { countries: ["US"] });
    assert.equal(result.details.status, "unavailable");
    assert.equal(result.isError, true);
    assert.deepEqual(e, []);
  }
});

test("provenance and request budgets prevent combining editions or runaway requests", async () => {
  let count = 0;
  const [t, evidence] = tools({ fetchImpl: async () => {
    count++;
    return respond(payload({ countries: [row("US")], missing_countries: [],
      source: { ...payload().source, sha256: (count === 1 ? "a" : "b").repeat(64) },
    }));
  } });
  assert.equal((await t.country_coverage.execute("1", { countries: ["US"] })).details.status, "ok");
  for (let i = 0; i < 3; i++) {
    const details = (await t.country_coverage.execute("2", { countries: ["US"] })).details;
    assert.match(details.message, /inventory edition changed/);
  }
  assert.equal((await t.country_coverage.execute("3", { countries: ["US"] })).details.status, "limit_reached");
  assert.equal(evidence.length, 1);
  assert.equal(count, 4);
});

test("method and snapshot limitations are available without network; fixed skills load", async () => {
  const [t, e] = tools({ fetchImpl: () => assert.fail("should not fetch") });
  const meta = await t.coverage_methodology.execute("1", {});
  assert.match(meta.details.units, /percentage points/);
  assert.equal(e.length, 2);
  const snapshot = await t.edition_availability.execute("2", {});
  assert.equal(snapshot.details.status, "not_supported");
  assert.equal(e.length, 2);
  await assert.rejects(() => t.edition_availability.execute("3", { url: "https://example.org" }), TypeError);
  const skills = loadSkillInstructions();
  assert.match(skills, /## coverage-research/);
  assert.match(skills, /## snapshot-provenance/);
  assert(!skills.includes("---"));
});
