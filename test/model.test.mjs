import { test } from "node:test";
import assert from "node:assert/strict";
import { demo } from "../src/demo.mjs";
import { rankDataset, validateDataset } from "../src/model.mjs";

test("scores recorded signals and keeps listing status independent", () => {
  const rows = rankDataset(demo);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map(row => row.score), [70, 65, 35, 30, 0, 0]);
  assert.equal(rows.find(row => row.apn === "DEMO-1").listing, "not_found");
  assert.equal(rows.find(row => row.apn === "DEMO-6").listing, "listed");
});

test("superseded and expired evidence contributes zero points", () => {
  const data = structuredClone(demo);
  const parcel = data.properties[0];
  parcel.evidence.push({ ...parcel.evidence[0], observedOn: data.asOf, status: "released" });
  assert.equal(rankDataset(data).find(row => row.apn === parcel.apn).score, 35);
  const later = rankDataset(data, "2027-03-01").find(row => row.apn === parcel.apn);
  assert.equal(later.score, 0);
  assert.equal(later.listing, "unknown");
});

test("a later non-arm's-length transfer, competing transfer, or owner mismatch excludes a parcel", () => {
  const data = structuredClone(demo);
  data.properties[0].sales.unshift({ ...data.properties[0].sales[0], date: "2025-01-01", armsLength: false });
  data.properties[1].sales.push({ ...data.properties[1].sales[0], buyer: "Another owner" });
  data.properties[2].owner = "Different LLC";
  const apns = rankDataset(data).map(row => row.apn);
  assert.deepEqual(apns, ["DEMO-4", "DEMO-5", "DEMO-6"]);
});

test("the import rejects unsafe evidence URLs and duplicate observations", () => {
  const data = structuredClone(demo);
  data.asOf = "2026-11-24";
  const record = data.properties[0].evidence[0];
  assert.equal(validateDataset(data), data);
  data.properties[0].evidence.push(record);
  assert.throws(() => validateDataset(data), /duplicate evidence/);
  data.properties[0].evidence.pop();
  record.source = "javascript:alert(1)";
  assert.throws(() => validateDataset(data), /invalid or duplicate evidence/i);
});
