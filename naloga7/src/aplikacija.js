const fs = require("fs");
const path = require("path");
const express = require("express");
const { OdjemalecCevi } = require("./odjemalecCevi");

const PORT = process.env.PORT || 3000;

const vozila = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "vozila.json"), "utf-8"))
  .vozila.filter((v) => v.porabaKWh100km)
  .sort((a, b) => a.ime.localeCompare(b.ime));

// Odjemalec poimenovane cevi; povezuje se sam, tudi če strežniški proces še ne teče
const cev = new OdjemalecCevi();
let zadnjiPing = null;

cev.on("stanje", (stanje) => console.log(`Povezava s strežniškim procesom: ${stanje}`));

// Vsake 3 s preverimo stanje strežnika (za prikaz na strani)
setInterval(async () => {
  try {
    zadnjiPing = (await cev.zahtevaj("PING")).rezultat;
  } catch {
    zadnjiPing = null;
  }
}, 3000);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// Stanje povezave s strežniškim procesom
app.get("/api/stanje", (req, res) => {
  res.json({ stanje: cev.stanje, streznik: cev.stanje === "povezan" ? zadnjiPing : null });
});

// Seznam vozil za obrazec 
app.get("/api/vozila", (req, res) => {
  res.json(vozila.map((v) => ({ id: v.id, ime: `${v.ime} (${v.porabaKWh100km} kWh/100 km)` })));
});

// Analiza: podatke iz obrazca dopolnimo s podatki o vozilu in jih prek cevi pošljemo strežniškemu procesu
app.post("/api/analiza", async (req, res) => {
  const vozilo = vozila.find((v) => v.id === String(req.body.voziloId));
  if (!vozilo) return res.status(400).json({ napaka: "Izberi vozilo." });

  const b = req.body;
  const podatki = {
    vozilo: { ime: vozilo.ime, porabaKWh100km: vozilo.porabaKWh100km, baterijaKWh: vozilo.baterijaKWh },
    mesecniKm: Number(b.mesecniKm),
    mesto: String(b.mesto || "").trim(),
    delezDoma: Number(b.delezDoma),
    delezHitro: Number(b.delezHitro),
    delezNizjeTarife: Number(b.delezNizjeTarife),
    tarifa: { visjaKWh: Number(b.tarifaVisja), nizjaKWh: Number(b.tarifaNizja) },
    bencin: { porabaL100km: Number(b.bencinPoraba), cenaL: Number(b.bencinCena) },
  };

  try {
    const odgovor = await cev.zahtevaj("ANALIZA", podatki);
    res.json({ ...odgovor.rezultat, casObdelaveMs: odgovor.casObdelaveMs });
  } catch (napaka) {
    const niNaVoljo = cev.stanje !== "povezan" || /pravočasno|prekinjena/.test(napaka.message);
    res.status(niNaVoljo ? 503 : 400).json({ napaka: napaka.message });
  }
});

const streznik = app.listen(PORT, (napaka) => {
  if (napaka) return; 
  console.log(`Aplikacija teče na http://localhost:${PORT}`);
});

streznik.on("error", (napaka) => {
  console.error(`Spletnega strežnika ni bilo mogoče zagnati na vratih ${PORT}: ${napaka.code} (${napaka.message})`);
  console.error("Poskusi druga vrata, npr. v PowerShellu:  $env:PORT=3070; node src/aplikacija.js");
  process.exit(1);
});