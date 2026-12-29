require("dotenv").config({ quiet: true });
const path = require("path");
const { fork } = require("child_process");
const express = require("express");
const { db, zabeleziVir } = require("./baza");
const { VIRI, osvezi, zazeniOsvezevanje, vTeku } = require("./osvezevanje");
const { pridobiVreme, temperaturaOb, geokodiraj } = require("./viri/vreme");
const { razloziNacrt } = require("./viri/gemini");
const { izracunajNacrt } = require("./nacrtovalec");
const { odjemalec, grpc } = require("./grpc");

const PORT = process.env.PORT || 8090;

// Zaženemo gRPC mikrostoritev za simulacijo kot ločen proces
const grpcProces = fork(path.join(__dirname, "grpc.js"));
process.on("exit", () => grpcProces.kill());
process.on("SIGINT", () => process.exit(0));
const simulacija = odjemalec();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// Pomožna funkcija: asinhrona pot z enotno obdelavo napak
const pot = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (napaka) {
    console.error(napaka);
    res.status(napaka.status || 500).json({ napaka: napaka.message });
  }
};
const napaka = (status, sporocilo) => Object.assign(new Error(sporocilo), { status });

// ===== Viri =====

const VIRI_NA_ZAHTEVO = {
  vreme: { naziv: "Open-Meteo (vreme in geokodiranje)", tehnologija: "REST API (JSON)", interval: "ob zahtevi, predpomnilnik 30 min" },
  gemini: { naziv: "Google Gemini (razlaga načrta)", tehnologija: "LLM API (JSON po shemi)", interval: "ob vsakem načrtu" },
  simulacija: { naziv: "Simulacija polnjenja", tehnologija: "gRPC s pretakanjem (mikrostoritev)", interval: "ob zahtevi" },
};

app.get("/api/viri", pot((req, res) => {
  const stanja = Object.fromEntries(db.prepare("SELECT * FROM viri").all().map((v) => [v.ime, v]));
  const ure = (ms) => {
    const dni = ms / 86400000;
    if (dni === 1) return "vsak dan";
    return dni > 1 ? `vsakih ${dni} dni` : `vsakih ${ms / 3600000} ur`;
  };
  res.json([
    ...Object.entries(VIRI).map(([ime, v]) => ({ ime, naziv: v.naziv, tehnologija: v.tehnologija, interval: ure(v.interval), samodejno: true, vTeku: vTeku.has(ime), ...stanja[ime] })),
    ...Object.entries(VIRI_NA_ZAHTEVO).map(([ime, v]) => ({ ime, ...v, samodejno: false, ...stanja[ime] })),
  ]);
}));

app.post("/api/viri/:ime/osvezi", pot((req, res) => {
  if (!VIRI[req.params.ime]) throw napaka(404, "Neznan vir");
  osvezi(req.params.ime); // teče v ozadju
  res.status(202).json({ sporocilo: "Osveževanje se je začelo." });
}));

// ===== Polnilnice =====

app.get("/api/kraji", pot((req, res) => {
  res.json(db.prepare("SELECT kraj, COUNT(*) AS stevilo FROM polnilnice GROUP BY kraj ORDER BY kraj").all());
}));

app.get("/api/polnilnice", pot((req, res) => {
  const { kraj, prikljucek, minMoc, isci, priljubljene } = req.query;
  const pogoji = [];
  const parametri = [];
  if (kraj) { pogoji.push("p.kraj = ?"); parametri.push(kraj); }
  if (["ccs", "type2", "chademo"].includes(prikljucek)) pogoji.push(`p.${prikljucek} > 0`);
  if (Number(minMoc) > 0) { pogoji.push("p.moc_kw >= ?"); parametri.push(Number(minMoc)); }
  if (isci) { pogoji.push("(p.ime LIKE ? OR p.upravljavec LIKE ? OR p.naslov LIKE ?)"); parametri.push(...Array(3).fill(`%${isci}%`)); }
  if (priljubljene === "1") pogoji.push("pr.polnilnica_id IS NOT NULL");

  const vrstice = db.prepare(`
    SELECT p.*, pr.polnilnica_id IS NOT NULL AS priljubljena,
      (SELECT ROUND(AVG(ocena), 1) FROM ocene o WHERE o.polnilnica_id = p.id) AS povprecna_ocena,
      (SELECT deluje FROM ocene o WHERE o.polnilnica_id = p.id ORDER BY o.id DESC LIMIT 1) AS zadnje_stanje
    FROM polnilnice p LEFT JOIN priljubljene pr ON pr.polnilnica_id = p.id
    ${pogoji.length ? "WHERE " + pogoji.join(" AND ") : ""}
    ORDER BY p.kraj, p.ime LIMIT 2000`).all(...parametri);
  res.json(vrstice);
}));

app.get("/api/polnilnice/:id", pot(async (req, res) => {
  const p = db.prepare("SELECT p.*, EXISTS(SELECT 1 FROM priljubljene WHERE polnilnica_id = p.id) AS priljubljena FROM polnilnice p WHERE id = ?").get(req.params.id);
  if (!p) throw napaka(404, "Polnilnica ne obstaja");
  const ocene = db.prepare("SELECT * FROM ocene WHERE polnilnica_id = ? ORDER BY id DESC").all(p.id);

  let vreme = null;
  try {
    vreme = await pridobiVreme(p.lat, p.lon);
    if (!vreme.izPredpomnilnika) zabeleziVir("vreme", true, `Vreme za ${p.kraj} pridobljeno`);
  } catch (e) {
    zabeleziVir("vreme", false, e.message);
  }
  res.json({ ...p, ocene, vreme });
}));

app.post("/api/priljubljene/:id", pot((req, res) => {
  db.prepare("INSERT OR IGNORE INTO priljubljene (polnilnica_id) VALUES (?)").run(req.params.id);
  res.status(201).json({ ok: true });
}));

app.delete("/api/priljubljene/:id", pot((req, res) => {
  db.prepare("DELETE FROM priljubljene WHERE polnilnica_id = ?").run(req.params.id);
  res.json({ ok: true });
}));

// ===== Ocene in prijave stanja polnilnic =====

function preveriOceno(b) {
  if (!String(b.avtor || "").trim()) throw napaka(400, "Vpiši svoje ime.");
  if (!(Number(b.ocena) >= 1 && Number(b.ocena) <= 5)) throw napaka(400, "Ocena mora biti med 1 in 5.");
  return [String(b.avtor).trim().slice(0, 40), Number(b.ocena), b.deluje ? 1 : 0, String(b.komentar || "").trim().slice(0, 500)];
}

app.post("/api/polnilnice/:id/ocene", pot((req, res) => {
  if (!db.prepare("SELECT 1 FROM polnilnice WHERE id = ?").get(req.params.id)) throw napaka(404, "Polnilnica ne obstaja");
  const r = db.prepare("INSERT INTO ocene (polnilnica_id, avtor, ocena, deluje, komentar) VALUES (?, ?, ?, ?, ?)").run(req.params.id, ...preveriOceno(req.body));
  res.status(201).json({ id: Number(r.lastInsertRowid) });
}));

app.put("/api/ocene/:id", pot((req, res) => {
  const r = db.prepare("UPDATE ocene SET avtor = ?, ocena = ?, deluje = ?, komentar = ? WHERE id = ?").run(...preveriOceno(req.body), req.params.id);
  if (!r.changes) throw napaka(404, "Ocena ne obstaja");
  res.json({ ok: true });
}));

app.delete("/api/ocene/:id", pot((req, res) => {
  db.prepare("DELETE FROM ocene WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
}));

// ===== Vozila =====

app.get("/api/vozila", pot((req, res) => {
  const { isci, prikljucek, minDoseg, razvrsti } = req.query;
  const pogoji = ["baterija_kwh IS NOT NULL", "poraba_kwh100km IS NOT NULL"];
  const parametri = [];
  if (isci) { pogoji.push("ime LIKE ?"); parametri.push(`%${isci}%`); }
  if (prikljucek) { pogoji.push("prikljucek LIKE ?"); parametri.push(`%${prikljucek}%`); }
  if (Number(minDoseg) > 0) { pogoji.push("doseg_km >= ?"); parametri.push(Number(minDoseg)); }
  const vrstniRed = { doseg: "doseg_km DESC", baterija: "baterija_kwh DESC", cena: "cena_eur IS NULL, cena_eur", poraba: "poraba_kwh100km" }[razvrsti] || "ime";
  res.json(db.prepare(`SELECT * FROM vozila WHERE ${pogoji.join(" AND ")} ORDER BY ${vrstniRed} LIMIT 100`).all(...parametri));
}));

app.get("/api/moja-vozila", pot((req, res) => {
  res.json(db.prepare(`SELECT m.*, v.ime, v.baterija_kwh, v.doseg_km, v.poraba_kwh100km, v.hitro_polnjenje_kw, v.prikljucek
    FROM moja_vozila m JOIN vozila v ON v.id = m.vozilo_id ORDER BY m.id`).all());
}));

function preveriMojeVozilo(b) {
  if (!db.prepare("SELECT 1 FROM vozila WHERE id = ?").get(String(b.voziloId))) throw napaka(400, "Vozilo ne obstaja v katalogu.");
  const n = Number(b.privzetaNapolnjenost ?? 80);
  if (!(n >= 1 && n <= 100)) throw napaka(400, "Privzeta napolnjenost mora biti med 1 in 100.");
  return [String(b.voziloId), String(b.vzdevek || "Moje vozilo").trim().slice(0, 40), Math.round(n), String(b.opomba || "").trim().slice(0, 200)];
}

app.post("/api/moja-vozila", pot((req, res) => {
  const r = db.prepare("INSERT INTO moja_vozila (vozilo_id, vzdevek, privzeta_napolnjenost, opomba) VALUES (?, ?, ?, ?)").run(...preveriMojeVozilo(req.body));
  res.status(201).json({ id: Number(r.lastInsertRowid) });
}));

app.put("/api/moja-vozila/:id", pot((req, res) => {
  const r = db.prepare("UPDATE moja_vozila SET vozilo_id = ?, vzdevek = ?, privzeta_napolnjenost = ?, opomba = ? WHERE id = ?").run(...preveriMojeVozilo(req.body), req.params.id);
  if (!r.changes) throw napaka(404, "Vozilo ne obstaja");
  res.json({ ok: true });
}));

app.delete("/api/moja-vozila/:id", pot((req, res) => {
  db.prepare("DELETE FROM moja_vozila WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
}));

// ===== Načrt poti (Open-Meteo + polnilnice OSM + vozilo EV Database + Gemini) =====

app.post("/api/nacrt", pot(async (req, res) => {
  const b = req.body;
  const vozilo = db.prepare("SELECT * FROM vozila WHERE id = ?").get(String(b.voziloId));
  if (!vozilo) throw napaka(400, "Izberi vozilo.");
  if (!String(b.zacetek || "").trim() || !String(b.cilj || "").trim()) throw napaka(400, "Vpiši začetek in cilj.");
  const napolnjenost = Number(b.napolnjenost), rezerva = Number(b.rezerva);
  if (!(napolnjenost >= 1 && napolnjenost <= 100) || !(rezerva >= 0 && rezerva <= 50)) throw napaka(400, "Napačna napolnjenost ali rezerva.");
  const casOdhoda = b.casOdhoda ? new Date(b.casOdhoda) : new Date();
  if (Number.isNaN(casOdhoda.getTime())) throw napaka(400, "Čas odhoda ni veljaven.");

  // Geokodiranje in vreme (Open-Meteo)
  let zacetek, cilj, vremeZacetek, vremeCilj;
  try {
    [zacetek, cilj] = await Promise.all([geokodiraj(b.zacetek.trim().slice(0, 80)), geokodiraj(b.cilj.trim().slice(0, 80))]);
    [vremeZacetek, vremeCilj] = await Promise.all([pridobiVreme(zacetek.lat, zacetek.lon), pridobiVreme(cilj.lat, cilj.lon)]);
    zabeleziVir("vreme", true, `Vreme za ${zacetek.ime} in ${cilj.ime} pridobljeno`);
  } catch (e) {
    zabeleziVir("vreme", false, e.message);
    throw napaka(502, `Kraja ali vremena ni bilo mogoče pridobiti: ${e.message}`);
  }

  // Lokalni čas odhoda v obliki urne napovedi Open-Meteo ("2026-12-29T14:00")
  const lokalno = new Date(casOdhoda.getTime() - casOdhoda.getTimezoneOffset() * 60000).toISOString();
  const tZacetek = temperaturaOb(vremeZacetek, lokalno);
  const tCilj = temperaturaOb(vremeCilj, lokalno);
  const temperatura = Math.round(((tZacetek + tCilj) / 2) * 10) / 10;

  const nacrt = izracunajNacrt({
    vozilo, zacetek, cilj, napolnjenost, rezerva, temperatura,
    polnilnice: db.prepare("SELECT * FROM polnilnice").all(),
  });
  nacrt.casOdhoda = casOdhoda.toISOString();
  nacrt.vreme = {
    zacetek: { temperatura: tZacetek, opis: vremeZacetek.opis, veter: vremeZacetek.veter },
    cilj: { temperatura: tCilj, opis: vremeCilj.opis, veter: vremeCilj.veter },
  };

  // Razlaga načrta (Gemini); načrt deluje tudi, če LLM ni na voljo
  try {
    const { razlaga, prompt } = await razloziNacrt(nacrt, nacrt.vreme);
    nacrt.razlaga = razlaga;
    nacrt.prompt = prompt;
    zabeleziVir("gemini", true, `Razlaga pripravljena (${razlaga.model})`);
  } catch (e) {
    nacrt.razlaga = null;
    nacrt.razlagaNapaka = e.message;
    zabeleziVir("gemini", false, e.message);
  }

  const r = db.prepare("INSERT INTO nacrti (vozilo_ime, zacetek, cilj, rezultat) VALUES (?, ?, ?, ?)").run(vozilo.ime, zacetek.ime, cilj.ime, JSON.stringify(nacrt));
  res.json({ id: Number(r.lastInsertRowid), ...nacrt });
}));

app.get("/api/nacrti", pot((req, res) => {
  res.json(db.prepare("SELECT id, vozilo_ime, zacetek, cilj, ustvarjeno FROM nacrti ORDER BY id DESC LIMIT 50").all());
}));

app.get("/api/nacrti/:id", pot((req, res) => {
  const n = db.prepare("SELECT * FROM nacrti WHERE id = ?").get(req.params.id);
  if (!n) throw napaka(404, "Načrt ne obstaja");
  res.json({ id: n.id, ...JSON.parse(n.rezultat) });
}));

app.delete("/api/nacrti/:id", pot((req, res) => {
  db.prepare("DELETE FROM nacrti WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
}));

// ===== Statistika (SURS) =====

const OSEBNI = "1.2.1 Osebni avtomobili (M1)";

app.get("/api/statistika", pot((req, res) => {
  const meritve = db.prepare("SELECT DISTINCT meritev FROM statistika").all().map((r) => r.meritev);
  const regije = db.prepare("SELECT DISTINCT regija FROM statistika").all().map((r) => r.regija);
  const meritev = req.query.meritev || meritve[0];
  const regija = req.query.regija || "SLOVENIJA";

  const vrsta = db.prepare(`SELECT leto, gorivo, vrednost FROM statistika WHERE kategorija = ? AND meritev = ? AND regija = ? ORDER BY leto`).all(OSEBNI, meritev, regija);
  const leta = [...new Set(vrsta.map((v) => v.leto))];
  const vrednost = (leto, gorivo) => vrsta.find((v) => v.leto === leto && v.gorivo === gorivo)?.vrednost ?? null;
  const poLetih = leta.map((leto) => {
    const skupaj = vrednost(leto, "Vrsta pogona in goriva - SKUPAJ");
    const elektricni = vrednost(leto, "Električni pogon");
    return { leto, elektricni, hibridni: vrednost(leto, "Hibridni pogon"), skupaj, delez: skupaj ? Math.round((elektricni / skupaj) * 10000) / 100 : null };
  });

  const zadnje = leta[leta.length - 1];
  const poRegijah = db.prepare(`
    SELECT e.regija, e.vrednost AS elektricni, ROUND(e.vrednost * 100.0 / s.vrednost, 2) AS delez
    FROM statistika e JOIN statistika s ON s.leto = e.leto AND s.regija = e.regija AND s.kategorija = e.kategorija AND s.meritev = e.meritev
    WHERE e.kategorija = ? AND e.meritev = ? AND e.leto = ? AND e.gorivo = 'Električni pogon' AND s.gorivo = 'Vrsta pogona in goriva - SKUPAJ'
      AND e.regija NOT IN ('SLOVENIJA', 'Vzhodna Slovenija', 'Zahodna Slovenija')
    ORDER BY delez DESC`).all(OSEBNI, meritev, zadnje);

  // Število polnilnic na 1000 električnih vozil (OSM + SURS)
  const polnilnic = db.prepare("SELECT COUNT(*) AS n FROM polnilnice").get().n;
  const evSlo = db.prepare(`SELECT vrednost FROM statistika WHERE kategorija = ? AND regija = 'SLOVENIJA' AND gorivo = 'Električni pogon' AND meritev LIKE 'Število vseh%' ORDER BY leto DESC LIMIT 1`).get(OSEBNI)?.vrednost;

  res.json({ meritve, regije, meritev, regija, poLetih, poRegijah, zadnjeLeto: zadnje, polnilnic, polnilnicNa1000: evSlo ? Math.round((polnilnic / evSlo) * 10000) / 10 : null });
}));

// ===== Simulacija polnjenja (gRPC, pretakanje → SSE) =====

app.get("/api/simulacija", pot((req, res) => {
  const p = db.prepare("SELECT * FROM polnilnice WHERE id = ?").get(req.query.polnilnicaId);
  const v = db.prepare("SELECT * FROM vozila WHERE id = ?").get(String(req.query.voziloId));
  if (!p || !v) throw napaka(400, "Izberi polnilnico in vozilo.");

  const izmenicno = req.query.vrsta === "ac" || !(p.ccs > 0 || p.chademo > 0);
  const zahteva = {
    baterija_kwh: v.baterija_kwh,
    moc_vozila_kw: v.hitro_polnjenje_kw || 50,
    moc_polnilnice_kw: p.moc_kw || (izmenicno ? 22 : 50),
    izmenicno,
    cena_kwh: Number(req.query.cena) || (izmenicno ? 0.39 : 0.59),
    zacetna_napolnjenost: Number(req.query.od),
    ciljna_napolnjenost: Number(req.query.do),
  };

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  const poslji = (dogodek, podatki) => !res.writableEnded && res.write(`event: ${dogodek}\ndata: ${JSON.stringify(podatki)}\n\n`);
  const konec = (dogodek, podatki) => { poslji(dogodek, podatki); if (!res.writableEnded) res.end(); };

  poslji("zacetek", { izmenicno, mocPolnilnice: zahteva.moc_polnilnice_kw, cena: zahteva.cena_kwh });
  const tok = simulacija.Spremljaj(zahteva);
  tok.on("data", (s) => poslji("stanje", s));
  tok.on("end", () => { zabeleziVir("simulacija", true, "Simulacija zaključena"); konec("konec", {}); });
  tok.on("error", (e) => {
    if (e.code === grpc.status.CANCELLED) return;
    zabeleziVir("simulacija", false, e.details || e.message);
    konec("napaka", { napaka: e.code === grpc.status.UNAVAILABLE ? "gRPC mikrostoritev ni dosegljiva" : e.details });
  });
  res.on("close", () => tok.cancel());
}));

// ===== Zagon =====

const streznik = app.listen(PORT, (e) => {
  if (e) return;
  console.log(`Aplikacija teče na http://localhost:${PORT}`);
  zazeniOsvezevanje();
});
streznik.on("error", (e) => {
  console.error(`Spletnega strežnika ni bilo mogoče zagnati na vratih ${PORT}: ${e.code}. Nastavi drugo vrednost PORT v .env.`);
  process.exit(1);
});
