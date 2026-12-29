const $ = (id) => document.getElementById(id);

// ===== Pomožne funkcije =====

function besedilo(s) {
  const el = document.createElement("span");
  el.textContent = s ?? "";
  return el.innerHTML;
}

async function api(url, moznosti = {}) {
  const odgovor = await fetch(url, {
    ...moznosti,
    headers: { "Content-Type": "application/json" },
    body: moznosti.body ? JSON.stringify(moznosti.body) : undefined,
  });
  const podatki = await odgovor.json();
  if (!odgovor.ok) throw new Error(podatki.napaka || `Napaka ${odgovor.status}`);
  return podatki;
}

let toastCasovnik;
function toast(sporocilo) {
  $("toast").textContent = sporocilo;
  $("toast").hidden = false;
  clearTimeout(toastCasovnik);
  toastCasovnik = setTimeout(() => ($("toast").hidden = true), 4000);
}

const cas = (iso) => (iso ? new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z").toLocaleString("sl-SI") : "–");
const minVUre = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const zakasni = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function shranjenoIme() {
  try { return localStorage.getItem("ime") || ""; } catch { return ""; }
}
function shraniIme(ime) {
  try { localStorage.setItem("ime", ime); } catch {}
}

function prikljucki(p) {
  return [p.ccs && `CCS ×${p.ccs}`, p.type2 && `Type 2 ×${p.type2}`, p.chademo && `CHAdeMO ×${p.chademo}`].filter(Boolean).join(", ") || "ni podatka";
}

// ===== Zavihki =====

const naloziZavihek = {};
document.querySelectorAll(".zavihek").forEach((g) =>
  g.addEventListener("click", () => {
    document.querySelectorAll(".zavihek").forEach((x) => x.classList.toggle("aktiven", x === g));
    document.querySelectorAll(".stran").forEach((s) => s.classList.toggle("aktivna", s.id === g.dataset.zavihek));
    naloziZavihek[g.dataset.zavihek]?.();
    setTimeout(() => { zemljevid.invalidateSize(); zemljevidNacrta?.invalidateSize(); }, 50);
  })
);

// ===== Polnilnice =====

const zemljevid = L.map("zemljevid").setView([46.12, 14.82], 8);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(zemljevid);
const sloj = L.layerGroup().addTo(zemljevid);
let izbranaPolnilnica = null;
let mojaVozila = [];

async function naloziKraje() {
  const kraji = await api("/api/kraji");
  $("kraj").innerHTML = `<option value="">Vsi kraji</option>` + kraji.map((k) => `<option value="${besedilo(k.kraj)}">${besedilo(k.kraj)} (${k.stevilo})</option>`).join("");
}

async function naloziPolnilnice() {
  const q = new URLSearchParams({
    isci: $("isciPolnilnico").value, kraj: $("kraj").value, prikljucek: $("prikljucek").value,
    minMoc: $("minMoc").value, priljubljene: $("samoPriljubljene").checked ? "1" : "",
  });
  const seznam = await api(`/api/polnilnice?${q}`);
  $("steviloPolnilnic").textContent = `Najdenih: ${seznam.length}`;

  sloj.clearLayers();
  const meje = [];
  for (const p of seznam) {
    const hitra = p.ccs > 0 || p.chademo > 0;
    const pokvarjena = p.zadnje_stanje === 0;
    L.circleMarker([p.lat, p.lon], {
      radius: hitra ? 7 : 5, weight: 1, fillOpacity: 0.85,
      color: "#fff", fillColor: pokvarjena ? "#a32d2d" : hitra ? "#0f6e56" : "#ef9f27",
    }).bindTooltip(`${p.ime} (${p.kraj})`).on("click", () => izberiPolnilnico(p.id)).addTo(sloj);
    meje.push([p.lat, p.lon]);
  }
  if (meje.length && ($("kraj").value || $("isciPolnilnico").value || $("samoPriljubljene").checked)) zemljevid.fitBounds(meje, { maxZoom: 13, padding: [20, 20] });

  $("tabelaPolnilnic").innerHTML =
    `<tr><th></th><th>Ime</th><th>Kraj</th><th>Upravljavec</th><th>Priključki</th><th>Moč</th><th>Ocena</th></tr>` +
    seznam.slice(0, 500).map((p) => `<tr class="klikljiv" data-id="${p.id}">
      <td>${p.priljubljena ? "★" : ""}</td><td>${besedilo(p.ime)}</td><td>${besedilo(p.kraj)}</td>
      <td>${besedilo(p.upravljavec ?? "–")}</td><td>${prikljucki(p)}</td><td>${p.moc_kw ? p.moc_kw + " kW" : "–"}</td>
      <td>${p.povprecna_ocena ?? "–"}${p.zadnje_stanje === 0 ? ' <span class="znacka rdeca">okvara</span>' : ""}</td></tr>`).join("");
}

$("tabelaPolnilnic").addEventListener("click", (e) => {
  const vrstica = e.target.closest("tr[data-id]");
  if (vrstica) izberiPolnilnico(vrstica.dataset.id);
});

$("isciPolnilnico").addEventListener("input", zakasni(naloziPolnilnice));
for (const id of ["kraj", "prikljucek", "minMoc", "samoPriljubljene"]) $(id).addEventListener("change", naloziPolnilnice);

async function izberiPolnilnico(id) {
  $("podrobnosti").innerHTML = `<p class="opomba">Nalagam ...</p>`;
  const p = await api(`/api/polnilnice/${id}`);
  izbranaPolnilnica = p;
  zemljevid.setView([p.lat, p.lon], Math.max(zemljevid.getZoom(), 12));
  const v = p.vreme;

  $("podrobnosti").innerHTML = `
    <div class="filtri" style="justify-content:space-between">
      <h2 style="margin:0">${besedilo(p.ime)}</h2>
      <button id="gumbPriljubljena" class="drugotni">${p.priljubljena ? "★ Odstrani iz priljubljenih" : "☆ Dodaj med priljubljene"}</button>
    </div>
    <p>${besedilo([p.naslov, p.kraj].filter(Boolean).join(", "))}<br>
      Upravljavec: ${besedilo(p.upravljavec ?? "ni podatka")}<br>
      Priključki: ${prikljucki(p)}, največja moč: ${p.moc_kw ? p.moc_kw + " kW" : "ni podatka"}<br>
      Plačljivo: ${besedilo(p.placljivo ?? "ni podatka")}${p.odpiralni_cas ? `, odprto: ${besedilo(p.odpiralni_cas)}` : ""}</p>
    <p class="opomba">${v ? `Vreme zdaj: ${v.temperatura} °C, ${v.opis}, veter ${v.veter} km/h (Open-Meteo)` : "Vreme trenutno ni na voljo."}</p>

    <div class="simulacija">
      <h3>Simulacija polnjenja (gRPC)</h3>
      <div class="filtri">
        <select id="simVozilo">${mojaVozila.length ? mojaVozila.map((m) => `<option value="${m.vozilo_id}">${besedilo(m.vzdevek)} (${besedilo(m.ime)})</option>`).join("") : `<option value="">Najprej dodaj vozilo v zavihku Vozila</option>`}</select>
        <label class="kljukica">od <input id="simOd" type="number" min="0" max="99" value="20" style="width:70px"> %</label>
        <label class="kljukica">do <input id="simDo" type="number" min="1" max="100" value="80" style="width:70px"> %</label>
        <button id="gumbSimulacija">Začni</button>
      </div>
      <div id="potekSimulacije" hidden>
        <div class="baterija" style="margin-top:10px"><div id="simVrstica"></div><span id="simOdstotek"></span></div>
        <p id="simStevilke" class="opomba"></p>
      </div>
    </div>

    <h3 style="margin-top:14px">Ocene in prijave stanja (${p.ocene.length})</h3>
    <div id="seznamOcen">${p.ocene.map(prikaziOceno).join("") || '<p class="opomba">Še ni ocen.</p>'}</div>
    <form id="obrazecOcene" class="obrazec-ocene">
      <input id="ocenaAvtor" placeholder="Tvoje ime" maxlength="40" value="${besedilo(shranjenoIme())}" required>
      <div class="filtri">
        <select id="ocenaOcena">${[5, 4, 3, 2, 1].map((o) => `<option value="${o}">${"★".repeat(o)}</option>`).join("")}</select>
        <select id="ocenaDeluje"><option value="1">polnilnica deluje</option><option value="0">polnilnica ne deluje</option></select>
      </div>
      <textarea id="ocenaKomentar" rows="2" maxlength="500" placeholder="Komentar (neobvezno)"></textarea>
      <input type="hidden" id="ocenaId">
      <div class="filtri"><button type="submit" id="gumbOcena">Dodaj oceno</button><button type="button" id="preklicOcene" class="drugotni" hidden>Prekliči urejanje</button></div>
    </form>`;

  $("gumbPriljubljena").onclick = async () => {
    await api(`/api/priljubljene/${p.id}`, { method: p.priljubljena ? "DELETE" : "POST" });
    toast(p.priljubljena ? "Odstranjeno iz priljubljenih" : "Dodano med priljubljene");
    izberiPolnilnico(p.id);
    naloziPolnilnice();
  };
  $("gumbSimulacija").onclick = zacniSimulacijo;
  $("obrazecOcene").onsubmit = shraniOceno;
  $("preklicOcene").onclick = () => izberiPolnilnico(p.id);
  $("seznamOcen").onclick = upravljajOceno;
}

function prikaziOceno(o) {
  return `<div class="ocena" data-id="${o.id}">
    ${"★".repeat(o.ocena)}${"☆".repeat(5 - o.ocena)}
    <span class="znacka ${o.deluje ? "zelena" : "rdeca"}">${o.deluje ? "deluje" : "ne deluje"}</span>
    ${besedilo(o.komentar)}<br>
    <small>${besedilo(o.avtor)}, ${cas(o.ustvarjeno)}</small>
    <button class="drugotni" data-uredi='${besedilo(JSON.stringify(o))}' style="padding:2px 8px;font-size:12px">Uredi</button>
    <button class="nevarno" data-brisi="${o.id}" style="padding:2px 8px;font-size:12px">Izbriši</button>
  </div>`;
}

async function shraniOceno(e) {
  e.preventDefault();
  const telo = { avtor: $("ocenaAvtor").value, ocena: $("ocenaOcena").value, deluje: $("ocenaDeluje").value === "1", komentar: $("ocenaKomentar").value };
  try {
    const id = $("ocenaId").value;
    if (id) await api(`/api/ocene/${id}`, { method: "PUT", body: telo });
    else await api(`/api/polnilnice/${izbranaPolnilnica.id}/ocene`, { method: "POST", body: telo });
    shraniIme(telo.avtor);
    toast(id ? "Ocena posodobljena" : "Ocena dodana");
    izberiPolnilnico(izbranaPolnilnica.id);
    naloziPolnilnice();
  } catch (napaka) {
    toast(napaka.message);
  }
}

async function upravljajOceno(e) {
  if (e.target.dataset.brisi) {
    if (!confirm("Izbrišem to oceno?")) return;
    await api(`/api/ocene/${e.target.dataset.brisi}`, { method: "DELETE" });
    toast("Ocena izbrisana");
    izberiPolnilnico(izbranaPolnilnica.id);
    naloziPolnilnice();
  } else if (e.target.dataset.uredi) {
    const o = JSON.parse(e.target.dataset.uredi);
    $("ocenaId").value = o.id;
    $("ocenaAvtor").value = o.avtor;
    $("ocenaOcena").value = o.ocena;
    $("ocenaDeluje").value = o.deluje ? "1" : "0";
    $("ocenaKomentar").value = o.komentar ?? "";
    $("gumbOcena").textContent = "Shrani spremembe";
    $("preklicOcene").hidden = false;
  }
}

let tokSimulacije = null;
function zacniSimulacijo() {
  if (tokSimulacije) {
    tokSimulacije.close();
    tokSimulacije = null;
    $("gumbSimulacija").textContent = "Začni";
    return;
  }
  if (!$("simVozilo").value) return toast("Najprej dodaj vozilo v zavihku Vozila.");
  const q = new URLSearchParams({ polnilnicaId: izbranaPolnilnica.id, voziloId: $("simVozilo").value, od: $("simOd").value, do: $("simDo").value });
  $("potekSimulacije").hidden = false;
  $("gumbSimulacija").textContent = "Ustavi";
  tokSimulacije = new EventSource(`/api/simulacija?${q}`);
  let info = {};
  tokSimulacije.addEventListener("zacetek", (e) => (info = JSON.parse(e.data)));
  tokSimulacije.addEventListener("stanje", (e) => {
    const s = JSON.parse(e.data);
    $("simVrstica").style.width = `${s.napolnjenost}%`;
    $("simOdstotek").textContent = `${s.napolnjenost} %`;
    $("simStevilke").textContent = `minuta ${s.minuta} · ${s.moc_kw} kW · ${s.energija_kwh} kWh · ${s.cena_eur.toFixed(2)} € · še ${s.preostalo_min} min` +
      ` (${info.izmenicno ? "AC" : "DC"}, ocenjena cena ${info.cena} €/kWh)`;
  });
  const konec = (sporocilo) => { tokSimulacije?.close(); tokSimulacije = null; $("gumbSimulacija").textContent = "Začni"; if (sporocilo) toast(sporocilo); };
  tokSimulacije.addEventListener("konec", () => konec("Polnjenje končano"));
  tokSimulacije.addEventListener("napaka", (e) => konec(JSON.parse(e.data).napaka));
  tokSimulacije.onerror = () => konec();
}

// ===== Vozila =====

async function naloziMojaVozila() {
  mojaVozila = await api("/api/moja-vozila");
  $("mojaVozila").innerHTML = mojaVozila.length
    ? mojaVozila.map((m) => `<li data-id="${m.id}">
        <div><strong>${besedilo(m.vzdevek)}</strong> · ${besedilo(m.ime)}<br>
          <small class="opomba">${m.baterija_kwh} kWh · doseg ${m.doseg_km} km · ${m.poraba_kwh100km} kWh/100 km · privzeto ${m.privzeta_napolnjenost} %${m.opomba ? " · " + besedilo(m.opomba) : ""}</small></div>
        <div class="gumbi"><button class="drugotni" data-uredi="${m.id}">Uredi</button><button class="nevarno" data-brisi="${m.id}">Izbriši</button></div>
      </li>`).join("")
    : `<li class="opomba">Še nimaš vozil. Dodaj jih iz kataloga spodaj.</li>`;
  $("nacrtVozilo").innerHTML = mojaVozila.length
    ? mojaVozila.map((m) => `<option value="${m.vozilo_id}" data-napolnjenost="${m.privzeta_napolnjenost}">${besedilo(m.vzdevek)} (${besedilo(m.ime)})</option>`).join("")
    : `<option value="">Najprej dodaj vozilo v zavihku Vozila</option>`;
  $("nacrtVozilo").dispatchEvent(new Event("change"));
}

$("mojaVozila").addEventListener("click", async (e) => {
  const id = e.target.dataset.brisi || e.target.dataset.uredi;
  if (!id) return;
  const m = mojaVozila.find((x) => String(x.id) === id);
  if (e.target.dataset.brisi) {
    if (!confirm(`Izbrišem vozilo "${m.vzdevek}"?`)) return;
    await api(`/api/moja-vozila/${id}`, { method: "DELETE" });
    toast("Vozilo izbrisano");
  } else {
    const vzdevek = prompt("Vzdevek vozila:", m.vzdevek);
    if (vzdevek === null) return;
    const napolnjenost = prompt("Privzeta napolnjenost ob odhodu (%):", m.privzeta_napolnjenost);
    if (napolnjenost === null) return;
    const opomba = prompt("Opomba:", m.opomba ?? "") ?? m.opomba;
    try {
      await api(`/api/moja-vozila/${id}`, { method: "PUT", body: { voziloId: m.vozilo_id, vzdevek, privzetaNapolnjenost: napolnjenost, opomba } });
      toast("Vozilo posodobljeno");
    } catch (napaka) {
      return toast(napaka.message);
    }
  }
  naloziMojaVozila();
});

async function naloziKatalog() {
  const q = new URLSearchParams({ isci: $("isciVozilo").value, prikljucek: $("prikljucekVozila").value, minDoseg: $("minDoseg").value, razvrsti: $("razvrsti").value });
  const vozila = await api(`/api/vozila?${q}`);
  $("tabelaVozil").innerHTML =
    `<tr><th>Vozilo</th><th>Baterija</th><th>Doseg</th><th>Poraba</th><th>Hitro polnjenje</th><th>Priključek</th><th>Cena (DE)</th><th></th></tr>` +
    vozila.map((v) => `<tr>
      <td><a href="${besedilo(v.povezava)}" target="_blank" rel="noopener">${besedilo(v.ime)}</a></td>
      <td>${v.baterija_kwh} kWh</td><td>${v.doseg_km ?? "–"} km</td><td>${v.poraba_kwh100km} kWh/100 km</td>
      <td>${v.hitro_polnjenje_kw ?? "–"} kW</td><td>${besedilo(v.prikljucek ?? "–")}</td>
      <td>${v.cena_eur ? v.cena_eur.toLocaleString("sl-SI") + " €" : "–"}</td>
      <td><button data-dodaj="${v.id}" data-ime="${besedilo(v.ime)}">Dodaj</button></td></tr>`).join("");
}

$("tabelaVozil").addEventListener("click", async (e) => {
  if (!e.target.dataset.dodaj) return;
  const vzdevek = prompt("Vzdevek vozila (npr. Moja Tesla):", e.target.dataset.ime);
  if (vzdevek === null) return;
  try {
    await api("/api/moja-vozila", { method: "POST", body: { voziloId: e.target.dataset.dodaj, vzdevek } });
    toast("Vozilo dodano med moja vozila");
    naloziMojaVozila();
  } catch (napaka) {
    toast(napaka.message);
  }
});

$("isciVozilo").addEventListener("input", zakasni(naloziKatalog));
for (const id of ["prikljucekVozila", "minDoseg", "razvrsti"]) $(id).addEventListener("change", naloziKatalog);
naloziZavihek.vozila = () => { naloziMojaVozila(); naloziKatalog(); };

// ===== Načrt poti =====

let zemljevidNacrta = null;
let slojNacrta = null;

for (const id of ["nacrtNapolnjenost", "nacrtRezerva"]) $(id).addEventListener("input", () => ($(`${id}Izpis`).textContent = `${$(id).value} %`));
$("nacrtVozilo").addEventListener("change", () => {
  const n = $("nacrtVozilo").selectedOptions[0]?.dataset.napolnjenost;
  if (n) { $("nacrtNapolnjenost").value = n; $("nacrtNapolnjenostIzpis").textContent = `${n} %`; }
});

(() => {
  const c = new Date();
  c.setMinutes(0, 0, 0);
  c.setHours(c.getHours() + 1);
  $("nacrtCas").value = new Date(c - c.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
})();

$("obrazecNacrta").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("napakaNacrta").textContent = "";
  if (!$("nacrtVozilo").value) return ($("napakaNacrta").textContent = "Najprej dodaj vozilo v zavihku Vozila.");
  $("gumbNacrt").disabled = true;
  $("gumbNacrt").textContent = "Pridobivam kraje, vreme in razlago ...";
  try {
    const n = await api("/api/nacrt", {
      method: "POST",
      body: {
        voziloId: $("nacrtVozilo").value, zacetek: $("nacrtZacetek").value, cilj: $("nacrtCilj").value,
        napolnjenost: $("nacrtNapolnjenost").value, rezerva: $("nacrtRezerva").value,
        casOdhoda: $("nacrtCas").value ? new Date($("nacrtCas").value).toISOString() : null,
      },
    });
    prikaziNacrt(n);
    naloziNacrte();
  } catch (napaka) {
    $("napakaNacrta").textContent = napaka.message;
  } finally {
    $("gumbNacrt").disabled = false;
    $("gumbNacrt").textContent = "Pripravi načrt";
  }
});

function prikaziNacrt(n) {
  $("rezultatNacrta").hidden = false;
  $("karticeNacrta").innerHTML = `
    <div><span>${n.razdaljaKm} km</span><small>${besedilo(n.zacetek.ime)} → ${besedilo(n.cilj.ime)} (ocena)</small></div>
    <div><span>${minVUre(n.trajanjeVoznjeMin + n.casPolnjenjaMin)}</span><small>skupaj, od tega ${n.casPolnjenjaMin} min polnjenja</small></div>
    <div><span>${n.postanki.length}</span><small>postankov za polnjenje</small></div>
    <div><span>${n.napolnjenostNaCilju ?? "–"} %</span><small>baterija na cilju</small></div>
    <div><span>${n.temperatura} °C</span><small>poraba ${n.porabaKWh100km} kWh/100 km (Open-Meteo)</small></div>`;
  $("opozoriloNacrta").hidden = !n.opozorilo;
  $("opozoriloNacrta").textContent = n.opozorilo ?? "";

  $("postanki").innerHTML = n.postanki.length
    ? n.postanki.map((p) => `<li><strong>${besedilo(p.ime)}</strong> (${besedilo(p.kraj)}${p.mocKW ? `, ${p.mocKW} kW` : ""})<br>
        <small>${p.kmOdZacetka} km od začetka · prihod z ${p.prihodProcent} % · polni do ${p.polnitiDoProcent} % (${p.energijaKWh} kWh) · ~${p.casMin} min</small></li>`).join("")
    : `<li>${n.izvedljiv ? "Polnjenje ni potrebno." : "Ni primernega postanka."}</li>`;

  const r = n.razlaga;
  $("razlaga").innerHTML = r
    ? `<p>${besedilo(r.povzetek)}</p><ul>${r.nasveti.map((x) => `<li>${besedilo(x)}</li>`).join("")}</ul>
       ${r.opozorila.length ? `<p class="opozorilo">${r.opozorila.map(besedilo).join("<br>")}</p>` : ""}<p class="opomba">Model: ${besedilo(r.model)}</p>`
    : `<p class="opomba">Razlaga ni na voljo: ${besedilo(n.razlagaNapaka)}</p>`;

  if (!zemljevidNacrta) {
    zemljevidNacrta = L.map("zemljevidNacrta");
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(zemljevidNacrta);
    slojNacrta = L.layerGroup().addTo(zemljevidNacrta);
  }
  slojNacrta.clearLayers();
  const tocke = [[n.zacetek.lat, n.zacetek.lon], ...n.postanki.map((p) => [p.lat, p.lon]), [n.cilj.lat, n.cilj.lon]];
  L.polyline(tocke, { color: "#0f6e56", weight: 4, dashArray: "6 6" }).addTo(slojNacrta);
  L.marker(tocke[0]).bindTooltip(`Začetek: ${n.zacetek.ime}`).addTo(slojNacrta);
  L.marker(tocke[tocke.length - 1]).bindTooltip(`Cilj: ${n.cilj.ime}`).addTo(slojNacrta);
  n.postanki.forEach((p, i) => L.circleMarker([p.lat, p.lon], { radius: 9, color: "#fff", fillColor: "#ef9f27", fillOpacity: 1 }).bindTooltip(`${i + 1}. ${p.ime}`).addTo(slojNacrta));
  setTimeout(() => { zemljevidNacrta.invalidateSize(); zemljevidNacrta.fitBounds(tocke, { padding: [30, 30] }); }, 50);
}

async function naloziNacrte() {
  const nacrti = await api("/api/nacrti");
  $("shranjeniNacrti").innerHTML = nacrti.length
    ? nacrti.map((n) => `<li><div><strong>${besedilo(n.zacetek)} → ${besedilo(n.cilj)}</strong> · ${besedilo(n.vozilo_ime)}<br><small class="opomba">${cas(n.ustvarjeno)}</small></div>
        <div class="gumbi"><button class="drugotni" data-odpri="${n.id}">Odpri</button><button class="nevarno" data-brisi="${n.id}">Izbriši</button></div></li>`).join("")
    : `<li class="opomba">Še ni shranjenih načrtov.</li>`;
}

$("shranjeniNacrti").addEventListener("click", async (e) => {
  if (e.target.dataset.odpri) prikaziNacrt(await api(`/api/nacrti/${e.target.dataset.odpri}`));
  if (e.target.dataset.brisi) {
    await api(`/api/nacrti/${e.target.dataset.brisi}`, { method: "DELETE" });
    toast("Načrt izbrisan");
    naloziNacrte();
  }
});
naloziZavihek.nacrt = () => { naloziMojaVozila(); naloziNacrte(); };

// ===== Statistika =====

const grafi = {};
function narisi(id, nastavitve) {
  grafi[id]?.destroy();
  grafi[id] = new Chart($(id), nastavitve);
}

async function naloziStatistiko() {
  const q = new URLSearchParams({ regija: $("statRegija").value, meritev: $("statMeritev").value });
  const s = await api(`/api/statistika?${q}`);
  if (!$("statRegija").options.length) {
    $("statRegija").innerHTML = s.regije.map((r) => `<option ${r === s.regija ? "selected" : ""}>${besedilo(r)}</option>`).join("");
    $("statMeritev").innerHTML = s.meritve.map((m) => `<option ${m === s.meritev ? "selected" : ""}>${besedilo(m)}</option>`).join("");
  }
  const zadnji = s.poLetih[s.poLetih.length - 1] ?? {};
  $("karticeStatistike").innerHTML = `
    <div><span>${(zadnji.elektricni ?? 0).toLocaleString("sl-SI")}</span><small>električni osebni avtomobili, ${besedilo(s.meritev.toLowerCase())} (${s.zadnjeLeto ?? "–"})</small></div>
    <div><span>${zadnji.delez ?? "–"} %</span><small>delež vseh osebnih avtomobilov</small></div>
    <div><span>${s.polnilnic.toLocaleString("sl-SI")}</span><small>polnilnic v Sloveniji (OpenStreetMap)</small></div>
    <div><span>${s.polnilnicNa1000 ?? "–"}</span><small>polnilnic na 1000 električnih vozil</small></div>`;

  narisi("grafLeta", {
    type: "line",
    data: {
      labels: s.poLetih.map((x) => x.leto),
      datasets: [
        { label: "Električni pogon", data: s.poLetih.map((x) => x.elektricni), borderColor: "#0f6e56", backgroundColor: "#0f6e56" },
        { label: "Hibridni pogon", data: s.poLetih.map((x) => x.hibridni), borderColor: "#d18a1f", backgroundColor: "#d18a1f" },
      ],
    },
  });
  $("naslovRegije").textContent = `Delež električnih po regijah v letu ${s.zadnjeLeto} (%)`;
  narisi("grafRegije", {
    type: "bar",
    data: { labels: s.poRegijah.map((r) => r.regija), datasets: [{ label: "Delež (%)", data: s.poRegijah.map((r) => r.delez), backgroundColor: "#1d9e75" }] },
    options: { indexAxis: "y", plugins: { legend: { display: false } }, scales: { y: { ticks: { autoSkip: false } } } },
  });
}
for (const id of ["statRegija", "statMeritev"]) $(id).addEventListener("change", naloziStatistiko);
naloziZavihek.statistika = naloziStatistiko;

// ===== Viri =====

let casovnikVirov;
async function naloziVire() {
  const viri = await api("/api/viri");
  $("tabelaVirov").innerHTML =
    `<tr><th>Vir</th><th>Tehnologija</th><th>Osveževanje</th><th>Zadnja osvežitev</th><th>Zapisov</th><th>Stanje</th><th></th></tr>` +
    viri.map((v) => `<tr>
      <td><strong>${besedilo(v.naziv)}</strong></td><td>${besedilo(v.tehnologija)}</td><td>${besedilo(v.interval)}</td>
      <td>${cas(v.zadnja_osvezitev)}</td><td>${v.zapisov ?? "–"}</td>
      <td>${v.vTeku ? '<span class="znacka siva">osvežujem ...</span>' : v.uspesno == null ? '<span class="znacka siva">še ni bilo</span>' : `<span class="znacka ${v.uspesno ? "zelena" : "rdeca"}">${v.uspesno ? "uspešno" : "napaka"}</span>`}
        <br><small class="opomba">${besedilo(v.sporocilo ?? "")}</small></td>
      <td>${v.samodejno ? `<button data-osvezi="${v.ime}" ${v.vTeku ? "disabled" : ""}>Osveži zdaj</button>` : ""}</td></tr>`).join("");
}

$("tabelaVirov").addEventListener("click", async (e) => {
  if (!e.target.dataset.osvezi) return;
  await api(`/api/viri/${e.target.dataset.osvezi}/osvezi`, { method: "POST" });
  toast("Osveževanje se je začelo");
  naloziVire();
});
naloziZavihek.viri = () => { naloziVire(); clearInterval(casovnikVirov); casovnikVirov = setInterval(() => $("viri").classList.contains("aktivna") && naloziVire(), 5000); };
naloziZavihek.polnilnice = () => { naloziKraje(); naloziPolnilnice(); };

// ===== Zagon =====

naloziKraje();
naloziPolnilnice();
naloziMojaVozila();
