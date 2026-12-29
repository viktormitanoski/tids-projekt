// VIR 3: Open-Meteo, vremenska napoved in geokodiranje (REST, JSON, brez ključa)
const { db } = require("../baza");

const VELJAVNOST_MIN = 30; // vreme za isto lokacijo osvežimo največ vsakih 30 minut

// Opis vremena po kodah WMO, ki jih uporablja Open-Meteo
function opisVremena(koda) {
  if (koda === 0) return "jasno";
  if (koda <= 3) return "delno oblačno";
  if (koda <= 48) return "megla";
  if (koda <= 67) return "dež";
  if (koda <= 77) return "sneg";
  if (koda <= 82) return "plohe";
  if (koda <= 86) return "snežne plohe";
  return "nevihte";
}

// Trenutno vreme in urna napoved za 2 dni; rezultat hranimo v bazi
async function pridobiVreme(lat, lon) {
  const kljuc = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const shranjeno = db.prepare("SELECT podatki, pridobljeno FROM vreme WHERE kljuc = ?").get(kljuc);
  if (shranjeno && Date.now() - new Date(shranjeno.pridobljeno) < VELJAVNOST_MIN * 60000) {
    return { ...JSON.parse(shranjeno.podatki), izPredpomnilnika: true };
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,wind_speed_10m,precipitation,weather_code` +
    `&hourly=temperature_2m&forecast_days=2&timezone=Europe%2FLjubljana`;
  const odgovor = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!odgovor.ok) throw new Error(`Open-Meteo HTTP ${odgovor.status}`);
  const p = await odgovor.json();

  const vreme = {
    temperatura: p.current.temperature_2m,
    veter: p.current.wind_speed_10m,
    padavine: p.current.precipitation,
    opis: opisVremena(p.current.weather_code),
    cas: p.current.time,
    urna: p.hourly.time.map((cas, i) => ({ cas, temperatura: p.hourly.temperature_2m[i] })),
  };
  const zdaj = new Date().toISOString();
  db.prepare(
    "INSERT INTO vreme (kljuc, podatki, pridobljeno) VALUES (?, ?, ?) ON CONFLICT(kljuc) DO UPDATE SET podatki = excluded.podatki, pridobljeno = excluded.pridobljeno"
  ).run(kljuc, JSON.stringify(vreme), zdaj);
  return { ...vreme, izPredpomnilnika: false };
}

// Temperatura ob danem času iz urne napovedi (ali trenutna, če je čas izven napovedi)
function temperaturaOb(vreme, casIso) {
  const ura = casIso.slice(0, 13); // "2026-12-29T14"
  return vreme.urna.find((u) => u.cas.startsWith(ura))?.temperatura ?? vreme.temperatura;
}

// Naslov ali kraj v koordinate
async function geokodiraj(ime) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(ime)}&count=1&language=sl`;
  const odgovor = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!odgovor.ok) throw new Error(`Geokodiranje HTTP ${odgovor.status}`);
  const { results } = await odgovor.json();
  if (!results?.length) throw new Error(`Kraja "${ime}" ni bilo mogoče najti`);
  const r = results[0];
  return { ime: r.name, drzava: r.country, lat: r.latitude, lon: r.longitude };
}

module.exports = { pridobiVreme, temperaturaOb, geokodiraj };
