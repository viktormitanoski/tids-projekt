const path = require("path");
const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");

// Podatkovna baza SQLite (vgrajena v Node.js 22.13+, brez dodatne namestitve)
const POT = path.join(__dirname, "..", "data", "polnjenje.db");
fs.mkdirSync(path.dirname(POT), { recursive: true });
const db = new DatabaseSync(POT);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  -- ===== Podatki iz zunanjih virov =====

  CREATE TABLE IF NOT EXISTS vozila (            -- EV Database (spletno strganje)
    id TEXT PRIMARY KEY,
    znamka TEXT, ime TEXT NOT NULL,
    baterija_kwh REAL, doseg_km REAL, poraba_kwh100km REAL,
    hitro_polnjenje_kw REAL, prikljucek TEXT, cena_eur REAL,
    razpolozljivost TEXT, povezava TEXT
  );

  CREATE TABLE IF NOT EXISTS polnilnice (        -- OpenStreetMap (Overpass API)
    id TEXT PRIMARY KEY,
    ime TEXT, upravljavec TEXT, kraj TEXT, naslov TEXT,
    lat REAL NOT NULL, lon REAL NOT NULL,
    ccs INTEGER, type2 INTEGER, chademo INTEGER, -- število priključkov posamezne vrste
    moc_kw REAL,                                 -- največja moč, če je podana
    placljivo TEXT, odpiralni_cas TEXT
  );

  CREATE TABLE IF NOT EXISTS statistika (        -- SURS (PC-Axis)
    leto INTEGER, kategorija TEXT, regija TEXT, gorivo TEXT, meritev TEXT, vrednost REAL
  );
  CREATE INDEX IF NOT EXISTS idx_statistika ON statistika (kategorija, meritev, regija);

  CREATE TABLE IF NOT EXISTS vreme (             -- Open-Meteo (REST), predpomnilnik
    kljuc TEXT PRIMARY KEY, podatki TEXT NOT NULL, pridobljeno TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS viri (              -- stanje osveževanja posameznega vira
    ime TEXT PRIMARY KEY, zadnja_osvezitev TEXT, uspesno INTEGER, sporocilo TEXT, zapisov INTEGER
  );

  -- ===== Uporabniški podatki =====

  CREATE TABLE IF NOT EXISTS moja_vozila (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vozilo_id TEXT NOT NULL, vzdevek TEXT NOT NULL,
    privzeta_napolnjenost INTEGER DEFAULT 80, opomba TEXT,
    ustvarjeno TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS priljubljene (
    polnilnica_id TEXT PRIMARY KEY, dodano TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ocene (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    polnilnica_id TEXT NOT NULL, avtor TEXT NOT NULL,
    ocena INTEGER CHECK (ocena BETWEEN 1 AND 5), deluje INTEGER NOT NULL, komentar TEXT,
    ustvarjeno TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS nacrti (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vozilo_ime TEXT, zacetek TEXT, cilj TEXT, rezultat TEXT NOT NULL,
    ustvarjeno TEXT DEFAULT (datetime('now'))
  );
`);

// Zabeleži izid osvežitve vira
function zabeleziVir(ime, uspesno, sporocilo, zapisov = null) {
  db.prepare(
    `INSERT INTO viri (ime, zadnja_osvezitev, uspesno, sporocilo, zapisov) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(ime) DO UPDATE SET zadnja_osvezitev = excluded.zadnja_osvezitev, uspesno = excluded.uspesno,
       sporocilo = excluded.sporocilo, zapisov = COALESCE(excluded.zapisov, viri.zapisov)`
  ).run(ime, new Date().toISOString(), uspesno ? 1 : 0, sporocilo, zapisov);
}

// Zamenja vse vrstice tabele z novimi (v eni transakciji, da je tabela vedno popolna)
function zamenjajTabelo(tabela, stolpci, vrstice) {
  const vstavi = db.prepare(
    `INSERT INTO ${tabela} (${stolpci.join(", ")}) VALUES (${stolpci.map(() => "?").join(", ")})`
  );
  db.exec("BEGIN");
  try {
    db.exec(`DELETE FROM ${tabela}`);
    for (const v of vrstice) vstavi.run(...stolpci.map((s) => v[s] ?? null));
    db.exec("COMMIT");
  } catch (napaka) {
    db.exec("ROLLBACK");
    throw napaka;
  }
}

const steviloVrstic = (tabela) => db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;

module.exports = { db, zabeleziVir, zamenjajTabelo, steviloVrstic };
