const assessor = "https://www.mcassessor.maricopa.gov/page/data_sales/";
const recorder = "https://recorder.maricopa.gov/recording/document-search.html";
const treasurer = "https://treasurer.maricopa.gov/";
const examples = [
  ["Warehouse A", "Sonoran Example Holdings LLC", "Industrial", 33.437, -112.108, ["loan", "tax"]],
  ["Retail Center B", "Copper Example Retail LLC", "Retail", 33.551, -112.075, ["notice", "tax"]],
  ["Office Building C", "Papago Example Offices LLC", "Office", 33.486, -112.029, ["loan"]],
  ["Flex Building D", "Valley Example Industrial LLC", "Industrial", 33.477, -112.151, ["tax"]],
  ["Retail Center E", "Juniper Example Ventures LLC", "Retail", 33.393, -112.012, []],
  ["Office Building F", "Agave Example Properties LLC", "Office", 33.625, -112.037, ["listing"]],
];
const signals = {
  loan: { status: "active", eventDate: "2027-05-15", source: recorder, note: "Example deed of trust with a stated maturity date." },
  tax: { status: "delinquent", source: treasurer, note: "Example Treasurer snapshot showing a delinquent balance." },
  notice: { status: "active", eventDate: "2026-12-21", source: recorder, note: "Example recorded notice with a scheduled sale date." },
  listing: { status: "listed", source: assessor, note: "Example active listing, excluded by the default filter." },
};

export const demo = {
  version: 1,
  asOf: "2026-11-24",
  properties: examples.map(([name, owner, type, lat, lon, keys], index) => ({
    apn: "DEMO-" + (index + 1),
    address: "Example " + name,
    owner, type, lat, lon,
    parcelSource: assessor,
    sales: [
      { date: "2021-07-15", buyer: owner, seller: "Example Seller LLC", price: 900000 + index * 210000, armsLength: true, source: recorder },
      { date: "2016-05-12", buyer: "Example Seller LLC", seller: "Example Former Owner LLC", price: null, armsLength: true, source: recorder },
    ],
    evidence: [
      ...keys.map(kind => ({ kind, ...signals[kind], observedOn: "2026-11-21" })),
      ...([0, 2].includes(index) ? [{
        kind: "listing", status: "not_found", observedOn: "2026-11-21", source: assessor,
        note: "Example listing review across selected sources.",
      }] : []),
    ],
  })),
};
