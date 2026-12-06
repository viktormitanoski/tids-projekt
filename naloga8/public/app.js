const $ = (id) => document.getElementById(id);
const cakajoci = new Map(); 
let polnilnice = [];

function besedilo(s) {
  const el = document.createElement("span");
  el.textContent = s ?? "";
  return el.innerHTML;
}

const ura = (iso) => new Date(iso).toLocaleTimeString("sl-SI", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const jeRezervirana = (p) => p.rezervacija && new Date(p.rezervacija.do) > new Date();

try {
  $("uporabnik").value = localStorage.getItem("uporabnik") || "";
} catch {}
$("uporabnik").addEventListener("input", () => {
  try {
    localStorage.setItem("uporabnik", $("uporabnik").value);
  } catch {}
});

function prikaziPolnilnice(spremenjenaId) {
  const cakajoceIds = new Set(cakajoci.values());
  $("polnilnice").innerHTML = polnilnice
    .map((p) => {
      const oznaka = !p.deluje
        ? `<span class="oznaka ne-deluje">ne deluje</span>`
        : jeRezervirana(p)
        ? `<span class="oznaka rezervirana">rezervirana do ${ura(p.rezervacija.do).slice(0, 5)} (${besedilo(p.rezervacija.uporabnik)})</span>`
        : `<span class="oznaka deluje">deluje</span>`;
      const caka = cakajoceIds.has(p.id);
      return `<li class="${p.deluje ? "" : "ne-deluje"} ${p.id === spremenjenaId ? "spremenjena" : ""}">
        <div class="vrh">
          <div><strong>${besedilo(p.ime)}</strong>
            <small>${besedilo(p.mesto)} · ${p.prikljucek} · ${p.moc_kw} kW · ${p.cena_kwh.toFixed(2)} €/kWh</small></div>
          ${oznaka}
        </div>
        <div class="gumbi">
          ${p.deluje
            ? `<button data-tip="REZERVACIJA" data-id="${p.id}" ${caka ? "disabled" : ""}>Rezerviraj</button>
               <button data-tip="OKVARA" data-id="${p.id}" ${caka ? "disabled" : ""}>Prijavi okvaro</button>`
            : `<button data-tip="POPRAVILO" data-id="${p.id}" ${caka ? "disabled" : ""}>Prijavi popravilo</button>`}
        </div>
        ${caka ? `<div class="cakanje">Dogodek poslan, čakam na obdelavo ...</div>` : ""}
      </li>`;
    })
    .join("");
}

function dodajObvestilo(o) {
  $("obvestila").querySelector(".prazno")?.remove();
  const li = document.createElement("li");
  li.className = o.raven;
  li.innerHTML = `${besedilo(o.sporocilo)}<small>${ura(o.cas)} · ${besedilo(o.uporabnik || "sistem")} · obdelal ${besedilo(o.obdelal)}</small>`;
  $("obvestila").prepend(li);
  while ($("obvestila").children.length > 20) $("obvestila").lastChild.remove();
}

let toastCasovnik;
function toast(sporocilo) {
  $("toast").textContent = sporocilo;
  $("toast").hidden = false;
  clearTimeout(toastCasovnik);
  toastCasovnik = setTimeout(() => ($("toast").hidden = true), 4000);
}

$("polnilnice").addEventListener("click", async (e) => {
  const gumb = e.target.closest("button");
  if (!gumb) return;

  const uporabnik = $("uporabnik").value.trim();
  if (!uporabnik) {
    $("uporabnik").focus();
    return toast("Najprej vpiši svoje ime.");
  }

  let opis = "";
  if (gumb.dataset.tip === "OKVARA") {
    opis = prompt("Kratek opis okvare (neobvezno):") ?? "";
  }

  try {
    const odgovor = await fetch("/api/dogodek", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tip: gumb.dataset.tip, polnilnicaId: gumb.dataset.id, uporabnik, opis }),
    });
    const r = await odgovor.json();
    if (!odgovor.ok) throw new Error(r.napaka);
    cakajoci.set(r.id, gumb.dataset.id); 
    prikaziPolnilnice();
  } catch (napaka) {
    toast(napaka.message);
  }
});

function poveziObvestila() {
  const vir = new EventSource("/api/obvestila");
  vir.onopen = () => ($("povezava").textContent = "Povezano, obvestila prihajajo sproti.");
  vir.onerror = () => ($("povezava").textContent = "Povezava prekinjena, poskušam znova ...");

  vir.onmessage = (e) => {
    const o = JSON.parse(e.data);
    if (o.polnilnice) polnilnice = o.polnilnice;

    const moje = o.dogodekId && cakajoci.has(o.dogodekId);
    if (moje) cakajoci.delete(o.dogodekId);

    if (o.tip !== "STANJE") {
      dodajObvestilo(o);
      if (moje) toast(o.sporocilo);
    }
    prikaziPolnilnice(o.polnilnica?.id);
  };
}

(async () => {
  const r = await (await fetch("/api/polnilnice")).json();
  polnilnice = r.polnilnice;
  [...r.obvestila].reverse().forEach(dodajObvestilo);
  prikaziPolnilnice();
  poveziObvestila();
})();