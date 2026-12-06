const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { poveziSe, vBuffer, izBufferja, VRSTA_DOGODKI, IZMENJAVA_OBVESTILA } = require("./rabbit");

const IME = process.env.IME || "obdelava";
const ZAMIK_OBDELAVE_MS = 1500; 
const TRAJANJE_REZERVACIJE_MIN = Number(process.env.REZERVACIJA_MIN || 15);

const polnilnice = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "polnilnice.json"), "utf-8"));
for (const p of polnilnice) p.rezervacija = null; 

const pocakaj = (ms) => new Promise((r) => setTimeout(r, ms));
const jeRezervirana = (p) => p.rezervacija && new Date(p.rezervacija.do) > new Date();

function poisciAlternativo(p) {
  const kandidati = polnilnice.filter((x) => x.id !== p.id && x.mesto === p.mesto && x.deluje && !jeRezervirana(x));
  return kandidati.find((x) => x.prikljucek === p.prikljucek) || kandidati[0] || null;
}

function obdelaj(dogodek) {
  const p = polnilnice.find((x) => x.id === dogodek.polnilnicaId);
  if (!p) {
    return { tip: "NAPAKA", raven: "napaka", sporocilo: `Polnilnica ${dogodek.polnilnicaId} ne obstaja.` };
  }

  switch (dogodek.tip) {
    case "OKVARA": {
      if (!p.deluje) {
        return { tip: "ZE_PRIJAVLJENO", raven: "info", polnilnica: p, sporocilo: `Okvara polnilnice ${p.ime} je že prijavljena.` };
      }
      p.deluje = false;
      const preklicana = jeRezervirana(p) ? p.rezervacija.uporabnik : null;
      p.rezervacija = null;
      const alternativa = poisciAlternativo(p);
      return {
        tip: "POLNILNICA_NE_DELUJE",
        raven: "opozorilo",
        polnilnica: p,
        alternativa,
        sporocilo:
          `${p.ime} (${p.mesto}) ne deluje${dogodek.opis ? `: ${dogodek.opis}` : ""}. ` +
          (alternativa ? `Najbližja delujoča alternativa: ${alternativa.ime}.` : "V tem kraju ni druge proste polnilnice.") +
          (preklicana ? ` Rezervacija uporabnika ${preklicana} je preklicana.` : ""),
      };
    }

    case "POPRAVILO": {
      if (p.deluje) {
        return { tip: "ZE_DELUJE", raven: "info", polnilnica: p, sporocilo: `${p.ime} že deluje.` };
      }
      p.deluje = true;
      return { tip: "POLNILNICA_DELUJE", raven: "uspeh", polnilnica: p, sporocilo: `${p.ime} (${p.mesto}) spet deluje.` };
    }

    case "REZERVACIJA": {
      if (!p.deluje) {
        return {
          tip: "REZERVACIJA_ZAVRNJENA",
          raven: "napaka",
          polnilnica: p,
          alternativa: poisciAlternativo(p),
          sporocilo: `Rezervacija ni mogoča: ${p.ime} ne deluje.`,
        };
      }
      if (jeRezervirana(p)) {
        return {
          tip: "REZERVACIJA_ZAVRNJENA",
          raven: "napaka",
          polnilnica: p,
          alternativa: poisciAlternativo(p),
          sporocilo: `Rezervacija ni mogoča: ${p.ime} je že rezerviral uporabnik ${p.rezervacija.uporabnik}.`,
        };
      }
      const doCasa = new Date(Date.now() + TRAJANJE_REZERVACIJE_MIN * 60000);
      p.rezervacija = { uporabnik: dogodek.uporabnik, do: doCasa.toISOString() };
      return {
        tip: "REZERVACIJA_POTRJENA",
        raven: "uspeh",
        polnilnica: p,
        sporocilo: `${dogodek.uporabnik} je rezerviral ${p.ime} do ${doCasa.toLocaleTimeString("sl-SI", { hour: "2-digit", minute: "2-digit" })}.`,
      };
    }

    default:
      return { tip: "NAPAKA", raven: "napaka", sporocilo: `Neznan tip dogodka: ${dogodek.tip}` };
  }
}

(async () => {
  const { kanal } = await poveziSe(IME);

  const objavi = (obvestilo) => {
    kanal.publish(
      IZMENJAVA_OBVESTILA,
      "", 
      vBuffer({ id: randomUUID(), cas: new Date().toISOString(), obdelal: IME, ...obvestilo, polnilnice })
    );
  };

  objavi({ tip: "STANJE", raven: "info", sporocilo: `Storitev ${IME} je pripravljena.` });

  setInterval(() => {
    for (const p of polnilnice) {
      if (p.rezervacija && !jeRezervirana(p)) {
        const uporabnik = p.rezervacija.uporabnik;
        p.rezervacija = null;
        objavi({ tip: "REZERVACIJA_POTEKLA", raven: "info", polnilnica: p, sporocilo: `Rezervacija ${p.ime} (${uporabnik}) je potekla.` });
      }
    }
  }, 60000);

  kanal.prefetch(1);

  console.log(`[${IME}] Čakam na dogodke v vrsti ${VRSTA_DOGODKI} ...`);

  await kanal.consume(VRSTA_DOGODKI, async (msg) => {
    let dogodek;
    try {
      dogodek = izBufferja(msg);
    } catch {
      console.log(`[${IME}] Neveljavno sporočilo, zavrženo`);
      return kanal.nack(msg, false, false); 
    }

    console.log(`[${IME}] Prejet dogodek ${dogodek.tip} za ${dogodek.polnilnicaId} (${dogodek.uporabnik})`);
    await pocakaj(ZAMIK_OBDELAVE_MS);

    const obvestilo = obdelaj(dogodek);
    objavi({ ...obvestilo, dogodekId: dogodek.id, uporabnik: dogodek.uporabnik });
    console.log(`[${IME}] Objavljeno obvestilo ${obvestilo.tip}: ${obvestilo.sporocilo}`);

    kanal.ack(msg); 
  });
})();