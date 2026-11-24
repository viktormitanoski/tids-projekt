const { OdjemalecCevi } = require("./odjemalecCevi");

const odjemalec = new OdjemalecCevi();
odjemalec.on("stanje", (stanje) => console.log(`[${new Date().toLocaleTimeString()}] stanje: ${stanje}`));

// Vsake 3 sekunde pošljemo PING in izpišemo rezultat ali napako
setInterval(async () => {
  try {
    const odgovor = await odjemalec.zahtevaj("PING");
    console.log(`PING ok: analiz ${odgovor.rezultat.steviloAnaliz}, strežnik teče ${odgovor.rezultat.delujeSekund} s`);
  } catch (napaka) {
    console.log("PING ni uspel:", napaka.message);
  }
}, 3000);

console.log("Odjemalec teče. Zaganjaj in ustavljaj strežniški proces v drugem terminalu. Konec: Ctrl+C");