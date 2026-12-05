import { additionalSales } from "./sales.mjs";
import { pilotSales } from "./pilot.mjs";
import { demo } from "./demo.mjs";
import { evidenceTypes, rankDataset, validateDataset } from "./model.mjs";
import { createMap } from "./map.mjs";

const id = value => document.getElementById(value);
const search = id("search");
const type = id("type");
const listing = id("listing");
const results = id("results");
const details = id("details");
const fileInput = id("import-file");
const map = createMap(id("map"), id("tiles"), id("pins"), apn => select(apn));
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const listingLabels = { listed: "Active listing", not_found: "No listing found", unknown: "Needs listing check" };
let historical = false;
const pilotView = { lat: 33.4363, lon: -112.1642, zoom: 13 };
const caseRows = pilotSales.map((sale, index) => ({
  ...sale, role: index ? "Comparable " + index : "Subject",
  markerLabel: index ? "C" + index : "S",
}));
const historicalRows = [...caseRows, ...additionalSales.map(sale => ({
  ...sale, role: "Historical sale", markerLabel: "$" + Math.round(sale.psf),
}))];
const saleYears = [...new Set(historicalRows.map(row => row.sale_month.slice(0, 4)))].sort().reverse();
for (const year of saleYears) id("sale-year").add(new Option(year, year));
let tilted = true;
function resetView() {
  if (historical && visible.length) map.fit(visible);
  else map.reset(historical ? pilotView : undefined);
}
function updateTilt() {
  map.setTilt(historical && tilted);
  id("tilt").setAttribute("aria-pressed", String(tilted));
  id("height-key").hidden = !historical || !tilted;
}
let ranked = [];
let visible = [];
let selected;
let importGeneration = 0;

function node(tag, content, className = "") {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function sourceLink(url, title) {
  const link = node("a", title, "source");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function renderDetails(row) {
  details.replaceChildren();
  if (!row) {
    details.append(node("p", "Select a parcel to see ownership and evidence."));
    return;
  }
  details.append(node("h3", row.address));
  if (historical) {
    details.append(node("p", row.role + " · " + row.sale_month + " · APN " + row.apn),
      node("p", currency.format(row.price) + " sold · " + row.area.toLocaleString("en-US") + " sq ft · $" + row.psf.toFixed(2) + "/sq ft"),
      node("p", "Built " + row.year + " · County deed number " + row.deed),
      node("p", "Current owner, listing status and financial pressure have not been verified.", "detail-note"));
    for (const [label, url] of [
      ["Sales Affidavits", "https://data-maricopa.opendata.arcgis.com/datasets/f3484c72a938497286adc4e5de7e9963/about"],
      ["Commercial Master", "https://data-maricopa.opendata.arcgis.com/datasets/12ce08cf4d264f9d97bb7ef4d6eb9944/about"],
      ["Parcel geometry", "https://gis.maricopa.gov/arcgis/rest/services/IndividualService/Parcel/MapServer/1/query?where=" + encodeURIComponent("APN='" + row.apn + "'") + "&outFields=APN&outSR=4326&f=pjson"],
    ]) details.append(sourceLink(url, label), document.createTextNode("  "));
    return;
  }
  const fields = node("dl", undefined, "detail-grid");
  for (const [label, value] of [
    ["Owner of record", row.owner], ["Parcel number", row.apn], ["Property type", row.type],
    ["Purchase date", row.acquisition.date], ["Listing status", listingLabels[row.listing]],
    ["Research score", row.score + " / 100"],
  ]) {
    const field = node("div");
    field.append(node("dt", label), node("dd", value));
    fields.append(field);
  }
  details.append(fields, sourceLink(row.parcelSource, "Parcel source"), node("h4", "Why it ranks here"));
  const reasons = node("ul");
  for (const { points, title, item } of row.reasons) {
    const reason = node("li", title + " (+" + points + ")");
    reason.append(node("p", item.note, "detail-note"), sourceLink(item.source, "Source checked " + item.observedOn));
    reasons.append(reason);
  }
  details.append(reasons.children.length ? reasons : node("p", "No qualifying pressure signals in the supplied evidence.", "detail-note"));
  details.append(node("p", "The score prioritizes research. Owner intent and sale probability are unknown.", "detail-note"));
  details.append(node("h4", "Record checks"));
  const checks = node("ul");
  for (const [kind, info] of Object.entries(evidenceTypes)) {
    const item = row.latest.get(kind);
    const check = node("li", info.label + " · " + (item ? item.status.replaceAll("_", " ") : "no record supplied"));
    if (item) {
      if (item.eventDate) check.append(node("span", " · " + item.eventDate, "detail-note"));
      check.append(node("span", " · "), sourceLink(item.source, "Checked " + item.observedOn));
    }
    checks.append(check);
  }
  details.append(checks, node("h4", "Transfer history"));
  const history = node("ul");
  for (const sale of [...row.sales].sort((a, b) => b.date.localeCompare(a.date))) {
    const item = node("li", sale.date + " · " + sale.seller + " → " + sale.buyer
      + (sale.price === null ? "" : " · " + currency.format(sale.price)) + " · ");
    item.append(sourceLink(sale.source, "Transfer source"));
    history.append(item);
  }
  details.append(history);
}

function select(apn, focusMap = false) {
  selected = apn;
  for (const button of results.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.apn === selected));
  }
  const row = visible.find(property => property.apn === selected);
  map.show(visible, selected, focusMap);
  renderDetails(row);
}

function render() {
  const query = search.value.trim().toLowerCase();
  const option = listing.value;
  visible = historical ? historicalRows.filter(row => (!id("sale-year").value || row.sale_month.startsWith(id("sale-year").value))
    && (id("collection").value !== "case" || row.role !== "Historical sale")
    && [row.address, row.apn, row.role].some(value => value.toLowerCase().includes(query))) : ranked.filter(row => (!type.value || row.type === type.value)
    && (option === "all" || (option === "research" && row.listing !== "listed")
      || (option === "checked" && row.listing === "not_found") || row.listing === option)
    && [row.address, row.owner, row.apn].some(value => value.toLowerCase().includes(query)));
  id("count").textContent = visible.length + (visible.length === 1 ? " parcel" : " parcels");
  results.replaceChildren();
  for (const row of visible) {
    const item = node("li", undefined, "result");
    const button = node("button");
    button.type = "button";
    button.dataset.apn = row.apn;
    if (historical) {
      button.append(node("span", row.address, "address"), node("span", row.markerLabel, "score"),
        node("span", row.sale_month + " · " + currency.format(row.price) + " · $" + row.psf.toFixed(2) + "/sq ft", "reason-preview"));
    } else {
    const score = node("span", row.score, "score");
    score.setAttribute("aria-label", "Research score " + row.score + " out of 100");
    button.append(node("span", row.address, "address"), score,
      node("span", row.type + " · " + listingLabels[row.listing], "result-meta"),
      node("span", row.reasons[0]?.title ?? "No qualifying pressure signals", "reason-preview"));
    }
    button.addEventListener("click", () => select(row.apn, true));
    item.append(button);
    results.append(item);
  }
  if (!visible.length) results.append(node("li", "No parcels match these filters.", "empty"));
  select(visible.some(row => row.apn === selected) ? selected : visible[0]?.apn);
}

function setMode(useHistorical) {
  historical = useHistorical;
  id("sale-filters").hidden = !historical;
  id("tilt").hidden = !historical;
  updateTilt();
  id("pilot").hidden = historical;
  id("research-filters").hidden = historical;
  id("pricing-summary").hidden = !historical;
  id("results-title").textContent = historical ? "Historical transactions" : "Ranked parcels";
  id("title").textContent = historical ? "Warehouse pricing study" : "Commercial opportunities";
  id("subtitle").textContent = historical ? "Explore recorded Phoenix sales and compare prices per square foot." : "Screen low-rate purchases against recorded loan, tax, and ownership evidence.";
  search.placeholder = historical ? "Address, parcel number, or role" : "Address, owner, or parcel number";
}

function loadPilot() {
  importGeneration++;
  setMode(true);
  id("demo").hidden = false;
  id("mode").textContent = "Historical sales";
  id("dataset-note").textContent = historicalRows.length + " county transactions · Parcel locations matched by APN and address";
  id("error").textContent = "";
  const [subject, ...comps] = caseRows;
  const rates = comps.map(sale => sale.price / sale.area).sort((a, b) => a - b);
  const estimate = subject.area * rates[1];
  const error = (estimate / subject.price - 1) * 100;
  id("pricing-summary").replaceChildren(node("h2", "20 S 48th Ave · March 2021"),
    node("p", "Estimated " + currency.format(estimate) + " · Sold for " + currency.format(subject.price) + " · Estimate " + error.toFixed(1) + "% above sale price"),
    node("p", "We used the median price per square foot of three earlier sales in the same ZIP and occupancy class, selected by similarity in floor area. Excluding the largest comparable raises the estimate to $3.37 million. Current county floor areas may differ from those at sale.", "detail-note"));
  search.value = "";
  selected = subject.apn;
  map.show([]);
  id("collection").value = "all";
  id("sale-year").value = "";
  render();
  resetView();
}

function load(dataset, isDemo = false) {
  if (!isDemo) validateDataset(dataset);
  setMode(false);
  ranked = rankDataset(dataset);
  selected = undefined;
  search.value = "";
  listing.value = "research";
  type.replaceChildren(new Option("All types", ""));
  for (const value of [...new Set(ranked.map(row => row.type))].sort()) type.add(new Option(value, value));
  id("mode").textContent = isDemo ? "Demo data" : "Local research";
  id("dataset-note").textContent = (isDemo ? "Fictional parcels and evidence" : "Imported records") + " · Snapshot " + dataset.asOf;
  id("error").textContent = "";
  id("demo").hidden = isDemo;
  map.show([]);
  map.reset();
  render();
}

id("import-button").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const [file] = fileInput.files;
  if (!file) return;
  const generation = ++importGeneration;
  fileInput.value = "";
  try {
    const dataset = JSON.parse(await file.text());
    if (generation === importGeneration) load(dataset);
  } catch (error) {
    if (generation === importGeneration) id("error").textContent = "Import failed. " + error.message;
  }
});
id("demo").addEventListener("click", () => { importGeneration++; load(demo, true); });
id("zoom-in").addEventListener("click", () => map.zoom(1));
id("zoom-out").addEventListener("click", () => map.zoom(-1));
id("reset-map").addEventListener("click", resetView);
id("tilt").addEventListener("click", () => { tilted = !tilted; updateTilt(); });
for (const control of ["sale-year", "collection"]) {
  id(control).addEventListener("change", () => { render(); resetView(); });
}
search.addEventListener("input", render);
type.addEventListener("change", render);
listing.addEventListener("change", render);
id("pilot").addEventListener("click", loadPilot);
loadPilot();
