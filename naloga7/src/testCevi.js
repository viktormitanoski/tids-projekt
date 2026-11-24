const net = require("net");
const { POT_CEVI, zapisi, beriSporocila } = require("./cev");

const socket = net.connect(POT_CEVI, () => {
  console.log("Povezan na cev", POT_CEVI);

  zapisi(socket, { id: 1, tip: "PING" });
  zapisi(socket, {
    id: 2,
    tip: "ANALIZA",
    podatki: {
      vozilo: { ime: "Tesla Model 3 RWD", porabaKWh100km: 13.3 },
      mesecniKm: 1500,
      mesto: "Maribor",
      delezDoma: 70,
      delezHitro: 50,
      delezNizjeTarife: 60,
      tarifa: { visjaKWh: 0.13, nizjaKWh: 0.09 },
      bencin: { porabaL100km: 6.5, cenaL: 1.45 },
    },
  });
  zapisi(socket, { id: 3, tip: "ANALIZA", podatki: { mesecniKm: -5 } }); 
});

let prejetih = 0;
beriSporocila(socket, (odgovor) => {
  console.log(`\nOdgovor na zahtevek ${odgovor.id}:`);
  console.dir(odgovor, { depth: null });
  if (++prejetih === 3) socket.end();
});

socket.on("error", (napaka) => console.error("Povezava ni uspela:", napaka.message));