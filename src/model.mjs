export const cohort = { start: "2020-04-01", end: "2022-02-28" };
export const days = (start, end) => (Date.parse(end) - Date.parse(start)) / 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export const evidenceTypes = {
  loan: { label: "Recorded loan", statuses: ["active", "released", "unknown"] },
  tax: { label: "Property taxes", statuses: ["delinquent", "current", "unknown"] },
  notice: { label: "Trustee sale notice", statuses: ["active", "resolved", "unknown"] },
  listing: { label: "Listing check", statuses: ["listed", "not_found", "unknown"] },
};

export function validSource(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validateDataset(dataset) {
  if (dataset?.version !== 1 || !date(dataset.asOf) || dataset.asOf > today()
      || !Array.isArray(dataset.properties)) {
    throw new Error("Use a version 1 research file with a valid snapshot date and a properties array.");
  }
  const ids = new Set();
  for (const p of dataset.properties) {
    if (!p || ![p.apn, p.address, p.owner, p.type].every(nonempty)
        || ids.has(p.apn) || !Number.isFinite(p.lat) || p.lat < -85 || p.lat > 85
        || !Number.isFinite(p.lon) || Math.abs(p.lon) > 180
        || !validSource(p.parcelSource) || !Array.isArray(p.sales) || !p.sales.length
        || !Array.isArray(p.evidence)) {
      throw new Error("Invalid or duplicate parcel: " + (p?.apn || "(missing parcel number)"));
    }
    ids.add(p.apn);
    for (const sale of p.sales) {
      if (!sale || !date(sale.date) || sale.date > dataset.asOf
          || !nonempty(sale.buyer) || !nonempty(sale.seller) || !validSource(sale.source)
          || typeof sale.armsLength !== "boolean"
          || (sale.price !== null && (!Number.isFinite(sale.price) || sale.price < 0))) {
        throw new Error("Invalid ownership history for parcel " + p.apn);
      }
    }
    const evidenceKeys = new Set();
    for (const item of p.evidence) {
      const key = item?.kind + "/" + item?.observedOn;
      if (!item || !Object.hasOwn(evidenceTypes, item.kind)
          || !evidenceTypes[item.kind].statuses.includes(item.status)
          || !date(item.observedOn) || item.observedOn > dataset.asOf
          || !validSource(item.source) || !nonempty(item.note) || evidenceKeys.has(key)
          || (item.eventDate != null && !date(item.eventDate))) {
        throw new Error("Invalid or duplicate evidence for parcel " + p.apn);
      }
      evidenceKeys.add(key);
    }
  }
  return dataset;
}

// A date alone cannot establish the buyer when two transfers share the latest date.
function currentAcquisition(property) {
  const sales = [...property.sales].sort((a, b) => b.date.localeCompare(a.date));
  const [latest, prior] = sales;
  const normalizeOwner = owner => owner.normalize("NFKC").toUpperCase().trim().replace(/\s+/g, " ");
  if (latest.date === prior?.date || !latest.armsLength
      || normalizeOwner(latest.buyer) !== normalizeOwner(property.owner)
      || latest.date < cohort.start || latest.date > cohort.end) return null;
  return latest;
}

export function rankDataset(dataset, asOf = dataset.asOf) {
  const opportunities = [];
  for (const property of dataset.properties) {
    const acquisition = currentAcquisition(property);
    if (!acquisition) continue;
    const latest = new Map();
    for (const item of property.evidence) {
      if (item.observedOn > asOf) continue;
      if (!latest.has(item.kind) || latest.get(item.kind).observedOn < item.observedOn) {
        latest.set(item.kind, item);
      }
    }
    const reasons = [];
    const add = (points, title, item) => reasons.push({ points, title, item });
    const fresh = (kind, maxAge) => {
      const item = latest.get(kind);
      return item && days(item.observedOn, asOf) <= maxAge ? item : null;
    };
    const loan = fresh("loan", 180);
    if (loan?.status === "active" && loan.eventDate) {
      const untilMaturity = days(asOf, loan.eventDate);
      if (untilMaturity >= 0 && untilMaturity <= 365) {
        add(30, "Documented loan maturity within 12 months", loan);
      }
      if (untilMaturity < 0 && untilMaturity >= -180) {
        add(30, "Documented maturity passed within 180 days", loan);
      }
    }
    const tax = fresh("tax", 90);
    if (tax?.status === "delinquent") add(35, "Documented delinquent property taxes", tax);
    const notice = fresh("notice", 30);
    if (notice?.status === "active" && notice.eventDate && notice.eventDate >= asOf) {
      add(35, "Recorded upcoming trustee sale", notice);
    }
    const listingCheck = fresh("listing", 30);
    const listing = listingCheck?.status ?? "unknown";
    const score = reasons.reduce((total, reason) => total + reason.points, 0);
    opportunities.push({ ...property, acquisition, reasons, score, listing, latest });
  }
  return opportunities.sort((a, b) => b.score - a.score || a.apn.localeCompare(b.apn));
}
