const fs = require("fs");
const net = require("net");
const path = require("path");
const { POT_CEVI, zapisi, beriSporocila } = require("./cev");
const { analiziraj } = require("./analiza");

const polnilnice = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "polnilnice.json"), "utf-8"));
const casZagona = Date.now();
let steviloAnaliz = 0;

// Obdelava enega zahtevka; vrne rezultat ali vrže napako
function obdelajZahtevek({ tip, podatki }) {
  switch (tip) {
    case "PING":
      return {
        steviloPolnilnic: polnilnice.length,
        steviloAnaliz,
        delujeSekund: Math.round((Date.now() - casZagona) / 1000),
      };
    case "ANALIZA":
      steviloAnaliz++;
      return analiziraj(podatki, polnilnice);
    default:
      throw new Error(`Neznan tip zahtevka: ${tip}`);
  }
}

const streznik = net.createServer((socket) => {
  console.log("Odjemalec povezan");

  beriSporocila(socket, (sporocilo) => {
    if (sporocilo.napacnoSporocilo) {
      return zapisi(socket, { id: null, ok: false, napaka: "Sporočilo ni veljaven JSON" });
    }
    const zacetek = Date.now();
    try {
      const rezultat = obdelajZahtevek(sporocilo);
      zapisi(socket, { id: sporocilo.id, ok: true, rezultat, casObdelaveMs: Date.now() - zacetek });
      console.log(`${sporocilo.tip} (${sporocilo.id}) obdelan v ${Date.now() - zacetek} ms`);
    } catch (napaka) {
      zapisi(socket, { id: sporocilo.id, ok: false, napaka: napaka.message });
      console.log(`${sporocilo.tip} (${sporocilo.id}) zavrnjen: ${napaka.message}`);
    }
  });

  socket.on("close", () => console.log("Odjemalec prekinil povezavo"));
  socket.on("error", (napaka) => console.log("Napaka povezave:", napaka.message));
});

if (process.platform !== "win32" && fs.existsSync(POT_CEVI)) fs.unlinkSync(POT_CEVI);

streznik.listen(POT_CEVI, () => {
  console.log(`Strežniški proces posluša na cevi ${POT_CEVI} (polnilnic: ${polnilnice.length})`);
});

streznik.on("error", (napaka) => {
  console.error("Strežnika ni bilo mogoče zagnati:", napaka.message);
  process.exit(1);
});

process.on("SIGINT", () => {
  console.log("\nUstavljam strežniški proces ...");
  streznik.close(() => process.exit(0));
});