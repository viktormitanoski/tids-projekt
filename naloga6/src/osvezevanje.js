// Redno osveževanje zunanjih virov in zapis v bazo
const { db, zabeleziVir, zamenjajTabelo, steviloVrstic } = require("./baza");
const { pridobiVozila, zacetnaVozila } = require("./viri/evDatabase");
const { pridobiPolnilnice } = require("./viri/osm");
const { pridobiStatistiko, statistikaIzLokalneKopije } = require("./viri/surs");

const URA = 3600 * 1000;

const STOLPCI = {
  vozila: ["id", "znamka", "ime", "baterija_kwh", "doseg_km", "poraba_kwh100km", "hitro_polnjenje_kw", "prikljucek", "cena_eur", "razpolozljivost", "povezava"],
  polnilnice: ["id", "ime", "upravljavec", "kraj", "naslov", "lat", "lon", "ccs", "type2", "chademo", "moc_kw", "placljivo", "odpiralni_cas"],
  statistika: ["leto", "kategorija", "regija", "gorivo", "meritev", "vrednost"],
};

// Opis virov, ki se osvežujejo samodejno
const VIRI = {
  polnilnice: {
    naziv: "OpenStreetMap (polnilnice)",
    tehnologija: "Overpass API (Overpass QL, JSON prek HTTP)",
    interval: 12 * URA,
    tabela: "polnilnice",
    pridobi: pridobiPolnilnice,
  },
  statistika: {
    naziv: "SURS (statistika vozil)",
    tehnologija: "PC-Axis (PxWeb API)",
    interval: 24 * URA,
    tabela: "statistika",
    pridobi: pridobiStatistiko,
    rezerva: statistikaIzLokalneKopije,
  },
  vozila: {
    naziv: "EV Database (katalog vozil)",
    tehnologija: "spletno strganje (Puppeteer)",
    interval: 7 * 24 * URA,
    tabela: "vozila",
    pridobi: () => pridobiVozila(),
    rezerva: zacetnaVozila,
  },
};

const vTeku = new Set();

async function osvezi(ime) {
  const vir = VIRI[ime];
  if (vTeku.has(ime)) return { ime, sporocilo: "Osveževanje že poteka." };
  vTeku.add(ime);
  const zacetek = Date.now();
  console.log(`[osveževanje] ${vir.naziv} ...`);

  try {
    const vrstice = await vir.pridobi();
    if (!vrstice.length) throw new Error("vir ni vrnil nobenega zapisa");
    zamenjajTabelo(vir.tabela, STOLPCI[vir.tabela], vrstice);
    const sporocilo = `Osveženo (${vrstice.length} zapisov, ${Math.round((Date.now() - zacetek) / 1000)} s)`;
    zabeleziVir(ime, true, sporocilo, vrstice.length);
    console.log(`[osveževanje] ${vir.naziv}: ${sporocilo}`);
  } catch (napaka) {
    console.warn(`[osveževanje] ${vir.naziv} ni uspelo: ${napaka.message}`);
    // Če v bazi še ni ničesar, uporabimo rezervne podatke, da aplikacija vseeno deluje
    if (steviloVrstic(vir.tabela) === 0 && vir.rezerva) {
      const vrstice = vir.rezerva();
      zamenjajTabelo(vir.tabela, STOLPCI[vir.tabela], vrstice);
      zabeleziVir(ime, false, `Vir ni dosegljiv (${napaka.message}). Uporabljeni so rezervni podatki.`, vrstice.length);
    } else {
      zabeleziVir(ime, false, `Vir ni dosegljiv (${napaka.message}). Ostajajo zadnji uspešno prejeti podatki.`);
    }
  } finally {
    vTeku.delete(ime);
  }
}

// Osveži vire, ki so prazni ali katerih podatki so starejši od intervala
async function osveziZastarele() {
  for (const ime of Object.keys(VIRI)) {
    const zapis = db.prepare("SELECT zadnja_osvezitev, uspesno FROM viri WHERE ime = ?").get(ime);
    const starost = zapis ? Date.now() - new Date(zapis.zadnja_osvezitev) : Infinity;
    // Po neuspehu poskusimo znova že čez eno uro
    const meja = zapis && !zapis.uspesno ? URA : VIRI[ime].interval;
    if (steviloVrstic(VIRI[ime].tabela) === 0 || starost >= meja) await osvezi(ime);
  }
}

function zazeniOsvezevanje() {
  osveziZastarele();
  setInterval(osveziZastarele, 15 * 60 * 1000); // vsakih 15 minut preverimo, ali je kaj zastarelo
}

module.exports = { VIRI, osvezi, osveziZastarele, zazeniOsvezevanje, vTeku };
