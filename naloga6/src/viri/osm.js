// VIR 2: OpenStreetMap, polnilnice v Sloveniji prek Overpass API (poizvedbeni jezik Overpass QL, odgovor JSON)
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

const POIZVEDBA = `
[out:json][timeout:90];
area["ISO3166-1"="SI"][admin_level=2]->.si;
nwr["amenity"="charging_station"](area.si);
out center tags;
`;

// Večji kraji za določitev "najbližjega kraja", ker veliko polnilnic v OSM nima naslova
const KRAJI = [
  ["Ljubljana", 46.0569, 14.5058], ["Maribor", 46.5547, 15.6459], ["Celje", 46.2309, 15.2604],
  ["Kranj", 46.2389, 14.3556], ["Koper", 45.5481, 13.7302], ["Velenje", 46.3592, 15.1103],
  ["Novo mesto", 45.8036, 15.1689], ["Ptuj", 46.4201, 15.8697], ["Murska Sobota", 46.6625, 16.1664],
  ["Nova Gorica", 45.9559, 13.6493], ["Slovenj Gradec", 46.5103, 15.0806], ["Jesenice", 46.4363, 14.0526],
  ["Domžale", 46.1378, 14.5936], ["Kamnik", 46.2259, 14.6121], ["Škofja Loka", 46.1655, 14.3064],
  ["Postojna", 45.7744, 14.2153], ["Krško", 45.9590, 15.4917], ["Brežice", 45.9033, 15.5911],
  ["Trbovlje", 46.1550, 15.0533], ["Izola", 45.5397, 13.6604], ["Piran", 45.5283, 13.5683],
  ["Sežana", 45.7092, 13.8733], ["Ajdovščina", 45.8869, 13.9095], ["Idrija", 46.0028, 14.0306],
  ["Bled", 46.3683, 14.1146], ["Radovljica", 46.3442, 14.1744], ["Kočevje", 45.6431, 14.8633],
  ["Črnomelj", 45.5711, 15.1889], ["Slovenska Bistrica", 46.3928, 15.5744], ["Slovenske Konjice", 46.3378, 15.4214],
  ["Ravne na Koroškem", 46.5436, 14.9692], ["Lendava", 46.5631, 16.4519], ["Ljutomer", 46.5208, 16.1975],
  ["Ormož", 46.4114, 16.1544], ["Grosuplje", 45.9556, 14.6589], ["Vrhnika", 45.9625, 14.2936],
  ["Logatec", 45.9147, 14.2253], ["Litija", 46.0583, 14.8225], ["Žalec", 46.2511, 15.1650],
  ["Tolmin", 46.1833, 13.7333], ["Kranjska Gora", 46.4847, 13.7856], ["Lukovica", 46.1683, 14.6911],
];

// Razdalja med dvema točkama v km (haversinova formula)
function razdaljaKm(lat1, lon1, lat2, lon2) {
  const r = (x) => (x * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function najblizjiKraj(lat, lon) {
  let najboljsi = null;
  for (const [ime, klat, klon] of KRAJI) {
    const d = razdaljaKm(lat, lon, klat, klon);
    if (!najboljsi || d < najboljsi.d) najboljsi = { ime, d };
  }
  return najboljsi.ime;
}

// Število priključkov iz oznake OSM (npr. "socket:type2_combo"="2"; "yes" pomeni vsaj enega)
function prikljucki(tags, kljuc) {
  const v = tags[`socket:${kljuc}`];
  if (!v || v === "no") return 0;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? 1 : n;
}

// Največja moč iz oznak, kot so "socket:type2_combo:output"="150 kW" ali "charging_station:output"
function najvecjaMoc(tags) {
  let max = null;
  for (const [k, v] of Object.entries(tags)) {
    if (!/output$/.test(k)) continue;
    for (const del of String(v).split(/[;,]/)) {
      const m = del.match(/([\d.]+)\s*(kW|kva|W)?/i);
      if (!m) continue;
      let kw = Number(m[1]);
      if (/^W$/i.test(m[2] || "") && kw > 1000) kw /= 1000;
      if (kw > 0 && kw < 1000) max = Math.max(max ?? 0, kw);
    }
  }
  return max;
}

// Pretvori en element Overpass (vozlišče ali pot) v vrstico za tabelo polnilnice
function pretvori(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  const ulica = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ");
  return {
    id: `${el.type}-${el.id}`, // npr. node-123456 (brez poševnice, da je primeren za URL)
    ime: t.name || t.brand || t.operator || "Polnilnica",
    upravljavec: t.operator || t.network || t.brand || null,
    kraj: t["addr:city"] || t["addr:place"] || najblizjiKraj(lat, lon),
    naslov: ulica || null,
    lat,
    lon,
    ccs: prikljucki(t, "type2_combo"),
    type2: prikljucki(t, "type2") + prikljucki(t, "type2_cable"),
    chademo: prikljucki(t, "chademo"),
    moc_kw: najvecjaMoc(t),
    placljivo: t.fee || null,
    odpiralni_cas: t.opening_hours || null,
  };
}

async function pridobiPolnilnice() {
  const odgovor = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "tids-projekt-studentski-projekt" },
    body: "data=" + encodeURIComponent(POIZVEDBA),
    signal: AbortSignal.timeout(120000),
  });
  if (!odgovor.ok) throw new Error(`Overpass HTTP ${odgovor.status}`);
  const { elements } = await odgovor.json();
  return elements.map(pretvori).filter(Boolean);
}

module.exports = { pridobiPolnilnice, pretvori, razdaljaKm, najvecjaMoc };
