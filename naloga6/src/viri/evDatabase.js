// VIR 1: EV Database, spletno strganje (Puppeteer), kot pri nalogi 2
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const URL = "https://ev-database.org/";
const ZACETNI_PODATKI = path.join(__dirname, "..", "..", "data", "vozila.json");

function vStevilo(besedilo) {
  if (!besedilo) return null;
  const stevilo = besedilo.replace(/,/g, "").match(/\d+(\.\d+)?/);
  return stevilo ? Number(stevilo[0]) : null;
}

// Surove podatke s strani pretvori v vrstico za tabelo vozila
function pocisti(v) {
  const porabaWhKm = vStevilo(v.poraba);
  return {
    id: v.id,
    znamka: v.znamka,
    ime: v.ime,
    povezava: v.povezava ? `https://ev-database.org${v.povezava}` : null,
    baterija_kwh: vStevilo(v.baterija),
    doseg_km: vStevilo(v.doseg),
    poraba_kwh100km: porabaWhKm !== null ? porabaWhKm / 10 : null,
    hitro_polnjenje_kw: vStevilo(v.hitroPolnjenje),
    prikljucek: v.prikljucek,
    cena_eur: vStevilo(v.cena),
    razpolozljivost: v.razpolozljivost,
  };
}

async function preberiStran(page) {
  return page.$$eval(".list-item", (kartice) =>
    kartice.map((k) => {
      const t = (s) => k.querySelector(s)?.textContent.trim() ?? null;
      return {
        id: t(".id"),
        znamka: t("a.title span:first-child"),
        ime: t("a.title .hidden"),
        povezava: k.querySelector("a.title")?.getAttribute("href") ?? null,
        baterija: t(".battery"),
        doseg: t(".erange_real"),
        poraba: t(".efficiency"),
        hitroPolnjenje: t(".fastcharge_speed"),
        prikljucek: t('[class^="plug-"]'),
        cena: t(".country_de"),
        razpolozljivost: t(".availability"),
      };
    })
  );
}

// Prebere vse strani seznama vozil
async function pridobiVozila(maxStrani = null) {
  const brskalnik = await puppeteer.launch({ headless: true });
  try {
    const page = await brskalnik.newPage();
    await page.goto(URL, { waitUntil: "networkidle2", timeout: 60000 });
    await page.waitForSelector(".list-item");

    const vozila = new Map();
    for (let stran = 1; ; stran++) {
      const surova = await preberiStran(page);
      for (const v of surova) if (v.id) vozila.set(v.id, pocisti(v));
      if (maxStrani && stran >= maxStrani) break;

      const gumb = await page.$('button[data-type="next"]:not(.jplist-disabled)');
      if (!gumb) break;
      const prviId = surova[0]?.id;
      await gumb.evaluate((b) => b.click());
      await page.waitForFunction(
        (staro) => document.querySelector(".list-item .id")?.textContent.trim() !== staro,
        { timeout: 10000 },
        prviId
      );
    }
    return [...vozila.values()];
  } finally {
    await brskalnik.close();
  }
}

// Začetni podatki (rezultat naloge 2), da aplikacija deluje že ob prvem zagonu
function zacetnaVozila() {
  const { vozila } = JSON.parse(fs.readFileSync(ZACETNI_PODATKI, "utf-8"));
  return vozila.map((v) => ({
    id: v.id,
    znamka: v.znamka,
    ime: v.ime,
    povezava: v.povezava,
    baterija_kwh: v.baterijaKWh,
    doseg_km: v.dosegKm,
    poraba_kwh100km: v.porabaKWh100km,
    hitro_polnjenje_kw: v.hitroPolnjenjeKW,
    prikljucek: v.prikljucek,
    cena_eur: v.cenaDeEur,
    razpolozljivost: v.razpolozljivost,
  }));
}

module.exports = { pridobiVozila, zacetnaVozila };
