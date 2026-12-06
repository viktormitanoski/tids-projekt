const { randomUUID } = require("crypto");
const { poveziSe, vBuffer, izBufferja, VRSTA_DOGODKI, IZMENJAVA_OBVESTILA } = require("./rabbit");

(async () => {
  const { kanal } = await poveziSe("test");

  const { queue } = await kanal.assertQueue("", { exclusive: true });
  await kanal.bindQueue(queue, IZMENJAVA_OBVESTILA, "");
  await kanal.consume(queue, (msg) => {
    const o = izBufferja(msg);
    if (o.tip !== "STANJE") console.log(`OBVESTILO [${o.raven}] ${o.tip}: ${o.sporocilo}`);
  }, { noAck: true });

  const dogodki = [
    { tip: "OKVARA", polnilnicaId: "P01", uporabnik: "Ana", opis: "zaslon ne deluje" },
    { tip: "REZERVACIJA", polnilnicaId: "P01", uporabnik: "Bor" },
    { tip: "REZERVACIJA", polnilnicaId: "P12", uporabnik: "Bor" },
    { tip: "REZERVACIJA", polnilnicaId: "P12", uporabnik: "Ana" },
    { tip: "POPRAVILO", polnilnicaId: "P01", uporabnik: "Ana" },
  ];
  for (const d of dogodki) {
    kanal.sendToQueue(VRSTA_DOGODKI, vBuffer({ id: randomUUID(), cas: new Date().toISOString(), ...d }), { persistent: true });
    console.log(`POSLANO: ${d.tip} ${d.polnilnicaId} (${d.uporabnik})`);
  }

  setTimeout(() => process.exit(0), dogodki.length * 1600 + 2000);
})();