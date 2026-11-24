const $ = (id) => document.getElementById(id);
let vsaVozila = [];
let graf = null;
let povezan = false;

const evri = (x) => x.toLocaleString("sl-SI", { style: "currency", currency: "EUR" });

function besedilo(s) {
  const el = document.createElement("span");
  el.textContent = s;
  return el.innerHTML;
}

async function osveziStanje() {
  try {
    const { stanje, streznik } = await (await fetch("/api/stanje")).json();
    povezan = stanje === "povezan";
    $("stanje").className = `stanje ${povezan ? "povezan" : "povezujem"}`;
    $("stanje").textContent = povezan
      ? `Strežniški proces povezan${streznik ? ` · ${streznik.steviloAnaliz} analiz` : ""}`
      : "Čakam na strežniški proces ...";
  } catch {
    povezan = false;
    $("stanje").className = "stanje povezujem";
    $("stanje").textContent = "Aplikacija ni dosegljiva";
  }
  $("opozoriloStreznik").hidden = povezan;
}

function prikaziVozila(iskanje = "") {
  const niz = iskanje.toLowerCase();
  const izbrano = $("vozilo").value;
  $("vozilo").innerHTML = vsaVozila
    .filter((v) => v.ime.toLowerCase().includes(niz))
    .slice(0, 200)
    .map((v) => `<option value="${v.id}" ${v.id === izbrano ? "selected" : ""}>${besedilo(v.ime)}</option>`)
    .join("");
}

$("iskanjeVozila").addEventListener("input", (e) => prikaziVozila(e.target.value));

for (const id of ["delezDoma", "delezHitro", "delezNizjeTarife"]) {
  $(id).addEventListener("input", () => ($(`${id}Izpis`).textContent = `${$(id).value} %`));
}

function prikaziRezultat(r) {
  $("naslovRezultata").textContent = `Rezultat za ${r.vozilo}`;
  $("skupaj").textContent = evri(r.stroski.skupaj);
  $("na100km").textContent = evri(r.stroski.na100km);
  $("prihranek").textContent = evri(r.primerjavaZBencinom.letniPrihranek);
  $("co2").textContent = `${r.primerjavaZBencinom.co2PrihranekKg} kg`;

  const vrstice = [
    ["Energija, ki jo porabi vozilo", `${r.energija.voziloKWh} kWh`],
    ["Energija iz omrežja (z izgubami)", `${r.energija.izOmrezjaKWh} kWh`],
    ["Strošek polnjenja doma", evri(r.stroski.doma)],
    ["Strošek javnih polnilnic", evri(r.stroski.javno)],
    ["Povprečna cena javnih AC / DC", `${r.ceneJavnihPolnilnic.acKWh} / ${r.ceneJavnihPolnilnic.dcKWh} €/kWh`],
    ["Letni strošek", evri(r.stroski.letno)],
    ["Bencinsko vozilo na mesec", evri(r.primerjavaZBencinom.strosekBencin)],
    ["CO₂ na mesec: električno / bencinsko", `${r.primerjavaZBencinom.co2ElektrikaKg} / ${r.primerjavaZBencinom.co2BencinKg} kg`],
  ];
  $("razclenitev").innerHTML = vrstice.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("");

  if (graf) graf.destroy();
  graf = new Chart($("graf"), {
    type: "bar",
    data: {
      labels: r.scenariji.map((s) => `${s.delezDoma} %`),
      datasets: [
        {
          label: "Mesečni strošek (€)",
          data: r.scenariji.map((s) => s.mesecniStrosek),
          backgroundColor: r.scenariji.map((s) => (s.delezDoma === Number($("delezDoma").value) ? "#0f6e56" : "#9fe1cb")),
        },
      ],
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
  });

  const p = r.priporocenePolnilnice;
  $("naslovPolnilnic").textContent = p.vMestu
    ? `Najugodnejše polnilnice v kraju ${$("mesto").value}`
    : "Najugodnejše polnilnice (v izbranem kraju jih ni, prikazane so vse)";
  $("polnilnice").innerHTML = p.seznam
    .map((x) => `<li><strong>${besedilo(x.ime)}</strong>, ${besedilo(x.mesto)}: ${x.cenaKWh.toFixed(2)} €/kWh, ${x.prikljucek}, ${x.mocKW} kW</li>`)
    .join("");

  $("opomba").textContent =
    `Analizo je izračunal strežniški proces v ${r.casObdelaveMs} ms. Izgube pri polnjenju (10 % doma, 5 % javno) ` +
    `in izpusti CO₂ so ocene.`;

  $("rezultat").hidden = false;
}

$("obrazec").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("napaka").textContent = "";
  if (!$("vozilo").value) return ($("napaka").textContent = "Izberi vozilo s seznama.");

  const polja = ["vozilo", "mesecniKm", "mesto", "delezDoma", "delezHitro", "delezNizjeTarife",
    "tarifaVisja", "tarifaNizja", "bencinPoraba", "bencinCena"];
  const podatki = Object.fromEntries(polja.map((id) => [id === "vozilo" ? "voziloId" : id, $(id).value]));

  $("gumb").disabled = true;
  $("gumb").textContent = povezan ? "Računam ..." : "Čakam na strežniški proces ...";

  try {
    const odgovor = await fetch("/api/analiza", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(podatki),
    });
    const r = await odgovor.json();
    if (!odgovor.ok) throw new Error(r.napaka);
    prikaziRezultat(r);
  } catch (napaka) {
    $("napaka").textContent = napaka.message;
  } finally {
    $("gumb").disabled = false;
    $("gumb").textContent = "Izračunaj";
    osveziStanje();
  }
});

(async () => {
  vsaVozila = await (await fetch("/api/vozila")).json();
  prikaziVozila();
})();
osveziStanje();
setInterval(osveziStanje, 2000);