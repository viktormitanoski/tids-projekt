const fs = require("fs");
const path = require("path");
const express = require("express");
const { randomUUID } = require("crypto");
const { poveziSe, vBuffer, izBufferja, VRSTA_DOGODKI, IZMENJAVA_OBVESTILA } = require("./rabbit");

const PORT = process.env.PORT || 8080;
const TIPI_DOGODKOV = ["OKVARA", "POPRAVILO", "REZERVACIJA"];

let polnilnice = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "polnilnice.json"), "utf-8"));
const zadnjaObvestila = []; 
const odjemalci = new Set(); 

function razposlji(obvestilo) {
  const vrstica = `data: ${JSON.stringify(obvestilo)}\n\n`;
  for (const res of odjemalci) res.write(vrstica);
}

(async () => {
  const { kanal } = await poveziSe("aplikacija");

  const { queue } = await kanal.assertQueue("", { exclusive: true });
  await kanal.bindQueue(queue, IZMENJAVA_OBVESTILA, "");
  await kanal.consume(
    queue,
    (msg) => {
      const obvestilo = izBufferja(msg);
      if (obvestilo.polnilnice) polnilnice = obvestilo.polnilnice;
      if (obvestilo.tip !== "STANJE") {
        zadnjaObvestila.unshift(obvestilo);
        zadnjaObvestila.splice(20);
      }
      console.log(`Obvestilo ${obvestilo.tip} → ${odjemalci.size} brskalnikov`);
      razposlji(obvestilo);
    },
    { noAck: true }
  );

  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, "..", "public")));

  app.get("/api/polnilnice", (req, res) => res.json({ polnilnice, obvestila: zadnjaObvestila }));

  app.post("/api/dogodek", (req, res) => {
    const { tip, polnilnicaId, uporabnik, opis } = req.body;
    if (!TIPI_DOGODKOV.includes(tip)) return res.status(400).json({ napaka: "Neznan tip dogodka." });
    if (!polnilnice.some((p) => p.id === polnilnicaId)) return res.status(400).json({ napaka: "Neznana polnilnica." });
    if (!String(uporabnik || "").trim()) return res.status(400).json({ napaka: "Vpiši svoje ime." });

    const dogodek = {
      id: randomUUID(),
      cas: new Date().toISOString(),
      tip,
      polnilnicaId,
      uporabnik: String(uporabnik).trim().slice(0, 30),
      opis: String(opis || "").trim().slice(0, 100),
    };
    kanal.sendToQueue(VRSTA_DOGODKI, vBuffer(dogodek), { persistent: true });
    console.log(`Dogodek ${tip} za ${polnilnicaId} (${dogodek.uporabnik}) poslan v vrsto`);
    res.status(202).json({ id: dogodek.id }); 
  });

  app.get("/api/obvestila", (req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": povezano\n\n");
    odjemalci.add(res);
    req.on("close", () => odjemalci.delete(res));
  });

  const streznik = app.listen(PORT, (napaka) => {
    if (!napaka) console.log(`Aplikacija teče na http://localhost:${PORT}`);
  });
  streznik.on("error", (napaka) => {
    console.error(`Spletnega strežnika ni bilo mogoče zagnati na vratih ${PORT}: ${napaka.code}`);
    console.error("Poskusi druga vrata, npr.:  $env:PORT=8090; node src/aplikacija.js");
    process.exit(1);
  });
})();