// Izračun načrta polnjenja; računanje opravi koda, LLM pozneje le razloži rezultat
const { razdaljaKm } = require("./viri/osm");

const FAKTOR_CESTE = 1.3; // cesta je v povprečju ~30 % daljša od zračne razdalje
// Prava cesta se od zračne črte oddalji; upoštevamo pas širine ~15 % zračne razdalje (vsaj 12 km)
const odmikPasu = (zracnaKm) => Math.max(12, zracnaKm * 0.15);
const NAJMANJ_OB_PRIHODU = 10; // % baterije, pod katero ne želimo pasti na postanku
const POLNI_DO_NAJVEC = 80; // nad 80 % je hitro polnjenje počasno
const POVPRECNA_HITROST_KMH = 85;

// Vpliv zunanje temperature na porabo (ogrevanje kabine in baterije, klima)
function faktorTemperature(t) {
  if (t < 0) return 1.35;
  if (t < 10) return 1.2;
  if (t < 20) return 1.05;
  if (t <= 28) return 1;
  return 1.1;
}

// Ali ima polnilnica hitri priključek, ki ga vozilo podpira
function zdruzljiva(p, vozilo) {
  const v = (vozilo.prikljucek || "").toLowerCase();
  if (v.includes("chademo")) return p.chademo > 0;
  if (v.includes("ccs")) return p.ccs > 0;
  return p.ccs > 0 || p.chademo > 0;
}

// Projekcija točke na daljico začetek–cilj v lokalnem koordinatnem sistemu (km)
function projekcija(zacetek, cilj, tocka) {
  const kx = 111.32 * Math.cos((zacetek.lat * Math.PI) / 180);
  const ky = 110.57;
  const bx = (cilj.lon - zacetek.lon) * kx, by = (cilj.lat - zacetek.lat) * ky;
  const px = (tocka.lon - zacetek.lon) * kx, py = (tocka.lat - zacetek.lat) * ky;
  const dolzina2 = bx * bx + by * by || 1;
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / dolzina2));
  return { t, odmikKm: Math.hypot(px - t * bx, py - t * by) };
}

const zaokrozi = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

function izracunajNacrt({ vozilo, zacetek, cilj, napolnjenost, rezerva, temperatura, polnilnice }) {
  const faktor = faktorTemperature(temperatura);
  const porabaKWh100km = vozilo.poraba_kwh100km * faktor;
  const naKm = porabaKWh100km / 100;
  const baterija = vozilo.baterija_kwh;
  const zracna = razdaljaKm(zacetek.lat, zacetek.lon, cilj.lat, cilj.lon);
  const razdalja = zracna * FAKTOR_CESTE;
  const pas = odmikPasu(zracna);

  // Kandidati: združljive hitre polnilnice ob poti, urejene po položaju na poti
  const kandidati = polnilnice
    .filter((p) => zdruzljiva(p, vozilo))
    .map((p) => {
      const { t, odmikKm } = projekcija(zacetek, cilj, p);
      // Obvoz ocenimo zmerno, ker cesta pogosto vodi bližje polnilnici kot zračna črta
      return { ...p, kmOdZacetka: t * razdalja, obvozKm: Math.max(0, odmikKm - 3), odmikKm };
    })
    .filter((p) => p.odmikKm <= pas && p.kmOdZacetka > 5 && p.kmOdZacetka < razdalja - 5)
    .sort((a, b) => a.kmOdZacetka - b.kmOdZacetka);

  const postanki = [];
  let polozaj = 0;
  let energija = (baterija * napolnjenost) / 100;
  const rezervaKWh = (baterija * rezerva) / 100;
  const najmanjKWh = (baterija * NAJMANJ_OB_PRIHODU) / 100;
  let opozorilo = null;

  // Požrešni algoritem: do cilja, če gre; sicer do najbolj oddaljene dosegljive polnilnice
  while (polozaj + (energija - rezervaKWh) / naKm < razdalja) {
    const doseg = polozaj + (energija - najmanjKWh) / naKm;
    const dosegljive = kandidati.filter((p) => p.kmOdZacetka > polozaj + 1 && p.kmOdZacetka + p.obvozKm / 2 <= doseg);
    if (!dosegljive.length) {
      opozorilo =
        postanki.length === 0
          ? "Z izbrano napolnjenostjo ni mogoče doseči nobene združljive hitre polnilnice ob poti. Pred odhodom napolni baterijo."
          : "Po zadnjem postanku ni naslednje dosegljive združljive polnilnice. Načrt ni izvedljiv.";
      break;
    }
    // Med enako oddaljenimi izberemo močnejšo
    const p = dosegljive.reduce((naj, x) =>
      x.kmOdZacetka > naj.kmOdZacetka + 10 || (Math.abs(x.kmOdZacetka - naj.kmOdZacetka) <= 10 && (x.moc_kw ?? 50) > (naj.moc_kw ?? 50)) ? x : naj
    );

    const prihodKWh = energija - (p.kmOdZacetka - polozaj + p.obvozKm / 2) * naKm;
    const potrebnoDoCilja = (razdalja - p.kmOdZacetka + p.obvozKm / 2) * naKm + rezervaKWh;
    const ciljKWh = Math.min(Math.max(potrebnoDoCilja, prihodKWh), (baterija * POLNI_DO_NAJVEC) / 100);
    const dodano = Math.max(0, ciljKWh - prihodKWh);
    const povprecnaMoc = Math.min((p.moc_kw ?? 50) * 0.85, vozilo.hitro_polnjenje_kw || 50);

    postanki.push({
      id: p.id, ime: p.ime, upravljavec: p.upravljavec, kraj: p.kraj, lat: p.lat, lon: p.lon,
      mocKW: p.moc_kw,
      kmOdZacetka: Math.round(p.kmOdZacetka),
      obvozKm: zaokrozi(p.obvozKm),
      prihodProcent: Math.round((prihodKWh / baterija) * 100),
      polnitiDoProcent: Math.round((ciljKWh / baterija) * 100),
      energijaKWh: zaokrozi(dodano),
      casMin: Math.round((dodano / povprecnaMoc) * 60) + 3,
    });

    polozaj = p.kmOdZacetka + p.obvozKm / 2;
    energija = ciljKWh;
    if (dodano < 0.5) {
      opozorilo = "Polnjenje do 80 % ne zadošča več za napredovanje. Načrt ni izvedljiv.";
      break;
    }
  }

  const naCiljuKWh = energija - (razdalja - polozaj) * naKm;
  const casPolnjenja = postanki.reduce((s, p) => s + p.casMin, 0);

  return {
    vozilo: { id: vozilo.id, ime: vozilo.ime, baterijaKWh: baterija, prikljucek: vozilo.prikljucek },
    zacetek, cilj, napolnjenost, rezerva,
    temperatura, faktorTemperature: faktor,
    porabaKWh100km: zaokrozi(porabaKWh100km),
    razdaljaKm: Math.round(razdalja),
    trajanjeVoznjeMin: Math.round((razdalja / POVPRECNA_HITROST_KMH) * 60),
    casPolnjenjaMin: casPolnjenja,
    postanki,
    napolnjenostNaCilju: opozorilo ? null : Math.round((naCiljuKWh / baterija) * 100),
    izvedljiv: !opozorilo,
    opozorilo,
    steviloKandidatov: kandidati.length,
  };
}

module.exports = { izracunajNacrt, faktorTemperature };
