const os = require("os");
const path = require("path");

// Ime poimenovane cevi. Na Windows so cevi v posebnem imenskem prostoru \\.\pipe\,
// na Linuxu/macOS Node namesto tega uporabi datoteko vtičnice (Unix domain socket).
const IME = "polnjenje-analiza";
const POT_CEVI = process.platform === "win32" ? `\\\\.\\pipe\\${IME}` : path.join(os.tmpdir(), `${IME}.sock`);

// Sporočila so JSON, vsako v svoji vrstici (konec = "\n"), da ju lahko iz toka bajtov ločimo
function zapisi(socket, sporocilo) {
  socket.write(JSON.stringify(sporocilo) + "\n");
}

// Iz toka podatkov sestavi cela sporočila; za vsako pokliče obdelaj(sporocilo)
function beriSporocila(socket, obdelaj) {
  let medpomnilnik = "";
  socket.setEncoding("utf-8");
  socket.on("data", (kos) => {
    medpomnilnik += kos;
    let konec;
    while ((konec = medpomnilnik.indexOf("\n")) !== -1) {
      const vrstica = medpomnilnik.slice(0, konec);
      medpomnilnik = medpomnilnik.slice(konec + 1);
      if (!vrstica.trim()) continue;
      try {
        obdelaj(JSON.parse(vrstica));
      } catch (napaka) {
        obdelaj({ napacnoSporocilo: true, napaka: napaka.message });
      }
    }
  });
}

module.exports = { POT_CEVI, zapisi, beriSporocila };