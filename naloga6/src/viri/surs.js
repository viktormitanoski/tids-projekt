// VIR 4: SURS, statistika motornih vozil v formatu PC-Axis (PxWeb API), kot pri nalogi 3
const fs = require("fs");
const path = require("path");
const { razcleniPx } = require("./beriPx");

const API_URL = "https://pxweb.stat.si/SiStatData/api/v1/sl/Data/2222113S.px";
const LOKALNA_KOPIJA = path.join(__dirname, "..", "..", "data", "2222113S.px");

const POIZVEDBA = {
  query: ["LETO", "KATEGORIJA VOZILA", "KOHEZIJSKA IN STATISTIČNA REGIJA", "VRSTA POGONA IN GORIVA", "MERITVE"].map(
    (code) => ({ code, selection: { filter: "all", values: ["*"] } })
  ),
  response: { format: "px" },
};

async function pridobiStatistiko() {
  const odgovor = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(POIZVEDBA),
    signal: AbortSignal.timeout(60000),
  });
  if (!odgovor.ok) throw new Error(`SURS HTTP ${odgovor.status}`);
  const buffer = Buffer.from(await odgovor.arrayBuffer());
  // Sveže podatke shranimo kot novo lokalno kopijo (rezerva, če SURS ne bi bil dosegljiv)
  fs.writeFileSync(LOKALNA_KOPIJA, buffer);
  return razcleniPx(buffer);
}

const statistikaIzLokalneKopije = () => razcleniPx(fs.readFileSync(LOKALNA_KOPIJA));

module.exports = { pridobiStatistiko, statistikaIzLokalneKopije };
