const IZGUBE_DOMA = 0.1; // pri polnjenju doma se ~10 % energije izgubi
const IZGUBE_JAVNO = 0.05;
const CO2_ELEKTRIKA_KG_KWH = 0.25; // ocena za slovensko mešanico virov
const CO2_BENCIN_KG_L = 2.31;

const zaokrozi = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const povprecje = (seznam) => seznam.reduce((a, b) => a + b, 0) / seznam.length;

function preveri(p) {
  const napake = [];
  if (!p.vozilo?.ime) napake.push("manjka vozilo");
  if (!(p.vozilo?.porabaKWh100km > 0)) napake.push("poraba vozila mora biti pozitivna");
  if (!(p.mesecniKm > 0 && p.mesecniKm <= 20000)) napake.push("mesečni kilometri morajo biti med 1 in 20.000");
  for (const kljuc of ["delezDoma", "delezHitro", "delezNizjeTarife"]) {
    if (!(p[kljuc] >= 0 && p[kljuc] <= 100)) napake.push(`${kljuc} mora biti med 0 in 100`);
  }
  if (!(p.tarifa?.visjaKWh > 0 && p.tarifa?.nizjaKWh > 0)) napake.push("tarifi morata biti pozitivni");
  if (!(p.bencin?.porabaL100km > 0 && p.bencin?.cenaL > 0)) napake.push("podatki o bencinskem vozilu niso veljavni");
  if (napake.length) throw new Error(napake.join("; "));
}

// Mesečni strošek za podan delež polnjenja doma
function izracunajStrosek(p, delezDoma, ceneJavno) {
  const energijaVozilo = (p.mesecniKm * p.vozilo.porabaKWh100km) / 100;
  const cenaDoma =
    (p.delezNizjeTarife / 100) * p.tarifa.nizjaKWh + (1 - p.delezNizjeTarife / 100) * p.tarifa.visjaKWh;

  const energijaDoma = energijaVozilo * (delezDoma / 100) * (1 + IZGUBE_DOMA);
  const energijaJavno = energijaVozilo * (1 - delezDoma / 100) * (1 + IZGUBE_JAVNO);
  const energijaHitro = energijaJavno * (p.delezHitro / 100);
  const energijaPocasi = energijaJavno - energijaHitro;

  const strosekDoma = energijaDoma * cenaDoma;
  const strosekJavno = energijaHitro * ceneJavno.dc + energijaPocasi * ceneJavno.ac;

  return {
    energijaVoziloKWh: energijaVozilo,
    energijaIzOmrezjaKWh: energijaDoma + energijaJavno,
    strosekDoma,
    strosekJavno,
    skupaj: strosekDoma + strosekJavno,
  };
}

function analiziraj(p, polnilnice) {
  preveri(p);

  // Cene javnih polnilnic iz podatkov strežnika (le delujoče)
  const delujoce = polnilnice.filter((x) => x.deluje);
  const ac = delujoce.filter((x) => x.prikljucek === "TYPE2");
  const dc = delujoce.filter((x) => x.prikljucek !== "TYPE2");
  const ceneJavno = {
    ac: ac.length ? povprecje(ac.map((x) => x.cena_kwh)) : 0.4,
    dc: dc.length ? povprecje(dc.map((x) => x.cena_kwh)) : 0.6,
  };

  const s = izracunajStrosek(p, p.delezDoma, ceneJavno);

  // Primerjava z bencinskim vozilom
  const litri = (p.mesecniKm * p.bencin.porabaL100km) / 100;
  const strosekBencin = litri * p.bencin.cenaL;
  const co2Elektrika = s.energijaIzOmrezjaKWh * CO2_ELEKTRIKA_KG_KWH;
  const co2Bencin = litri * CO2_BENCIN_KG_L;

  // Scenariji: kako se strošek spreminja z deležem polnjenja doma
  const delezi = [...new Set([0, 25, 50, 75, 100, p.delezDoma])].sort((a, b) => a - b);
  const scenariji = delezi.map((d) => ({
    delezDoma: d,
    mesecniStrosek: zaokrozi(izracunajStrosek(p, d, ceneJavno).skupaj),
  }));

  // Najugodnejše delujoče polnilnice (najprej v izbranem mestu, če jih tam ni, povsod)
  const vMestu = p.mesto ? delujoce.filter((x) => x.mesto.toLowerCase() === p.mesto.toLowerCase()) : [];
  const kandidati = vMestu.length ? vMestu : delujoce;
  const priporocene = [...kandidati]
    .sort((a, b) => a.cena_kwh - b.cena_kwh)
    .slice(0, 3)
    .map((x) => ({ id: x.id, ime: x.ime, mesto: x.mesto, prikljucek: x.prikljucek, mocKW: x.moc_kw, cenaKWh: x.cena_kwh }));

  return {
    vozilo: p.vozilo.ime,
    energija: {
      voziloKWh: zaokrozi(s.energijaVoziloKWh, 1),
      izOmrezjaKWh: zaokrozi(s.energijaIzOmrezjaKWh, 1),
    },
    stroski: {
      doma: zaokrozi(s.strosekDoma),
      javno: zaokrozi(s.strosekJavno),
      skupaj: zaokrozi(s.skupaj),
      na100km: zaokrozi((s.skupaj / p.mesecniKm) * 100),
      letno: zaokrozi(s.skupaj * 12, 0),
    },
    ceneJavnihPolnilnic: { acKWh: zaokrozi(ceneJavno.ac, 3), dcKWh: zaokrozi(ceneJavno.dc, 3) },
    primerjavaZBencinom: {
      strosekBencin: zaokrozi(strosekBencin),
      mesecniPrihranek: zaokrozi(strosekBencin - s.skupaj),
      letniPrihranek: zaokrozi((strosekBencin - s.skupaj) * 12, 0),
      co2ElektrikaKg: zaokrozi(co2Elektrika, 1),
      co2BencinKg: zaokrozi(co2Bencin, 1),
      co2PrihranekKg: zaokrozi(co2Bencin - co2Elektrika, 1),
    },
    scenariji,
    priporocenePolnilnice: { vMestu: vMestu.length > 0, seznam: priporocene },
  };
}

module.exports = { analiziraj };