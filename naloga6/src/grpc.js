// gRPC: nalaganje datoteke .proto, mikrostoritev za simulacijo polnjenja in odjemalec
const path = require("path");
const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");

const NASLOV = process.env.GRPC_NASLOV || "localhost:50061";
const definicija = protoLoader.loadSync(path.join(__dirname, "..", "proto", "simulacija.proto"), {
  keepCase: true, longs: String, enums: String, defaults: true, oneofs: true,
});
const simulacija = grpc.loadPackageDefinition(definicija).simulacija;

// ===== Model polnjenja =====

// Do 50 % polna moč, nato upada (kot pri pravih vozilih)
function trenutnaMoc(napolnjenost, najvec) {
  if (napolnjenost < 50) return najvec;
  if (napolnjenost < 80) return najvec * (1 - ((napolnjenost - 50) / 30) * 0.5);
  return najvec * (0.5 - ((napolnjenost - 80) / 20) * 0.35);
}

function najvecjaMoc(z) {
  if (z.izmenicno) return Math.min(z.moc_polnilnice_kw || 11, 11); // polnilnik v vozilu
  return Math.min(z.moc_polnilnice_kw || 50, (z.moc_vozila_kw || 50) * 1.4);
}

// Ena minuta polnjenja
function korak(napolnjenost, z) {
  const moc = trenutnaMoc(napolnjenost, najvecjaMoc(z));
  return { moc, napolnjenost: napolnjenost + (moc / 60 / z.baterija_kwh) * 100 };
}

function minuteDo(napolnjenost, cilj, z) {
  let m = 0;
  while (napolnjenost < cilj && m < 2000) {
    napolnjenost = korak(napolnjenost, z).napolnjenost;
    m++;
  }
  return m;
}

function preveri(z) {
  if (!(z.baterija_kwh > 0)) return "Kapaciteta baterije mora biti pozitivna";
  if (z.zacetna_napolnjenost < 0 || z.ciljna_napolnjenost > 100 || z.zacetna_napolnjenost >= z.ciljna_napolnjenost)
    return "Ciljna napolnjenost mora biti višja od začetne (0–100 %)";
  return null;
}

// ===== Strežnik =====

function zazeniStreznik() {
  const streznik = new grpc.Server();
  streznik.addService(simulacija.SimulacijaPolnjenja.service, {
    OceniPolnjenje(call, callback) {
      const z = call.request;
      const napaka = preveri(z);
      if (napaka) return callback({ code: grpc.status.INVALID_ARGUMENT, details: napaka });
      const energija = ((z.ciljna_napolnjenost - z.zacetna_napolnjenost) / 100) * z.baterija_kwh;
      callback(null, {
        minute: minuteDo(z.zacetna_napolnjenost, z.ciljna_napolnjenost, z),
        energija_kwh: Math.round(energija * 100) / 100,
        cena_eur: Math.round(energija * z.cena_kwh * 100) / 100,
      });
    },

    Spremljaj(call) {
      const z = call.request;
      const napaka = preveri(z);
      if (napaka) return call.emit("error", { code: grpc.status.INVALID_ARGUMENT, details: napaka });

      let minuta = 0, napolnjenost = z.zacetna_napolnjenost, energija = 0;
      const casovnik = setInterval(() => {
        const k = korak(napolnjenost, z);
        const nova = Math.min(k.napolnjenost, z.ciljna_napolnjenost);
        energija += ((nova - napolnjenost) / 100) * z.baterija_kwh;
        napolnjenost = nova;
        minuta++;
        const koncano = napolnjenost >= z.ciljna_napolnjenost;
        call.write({
          minuta,
          napolnjenost: Math.round(napolnjenost * 10) / 10,
          moc_kw: Math.round(k.moc * 10) / 10,
          energija_kwh: Math.round(energija * 100) / 100,
          cena_eur: Math.round(energija * z.cena_kwh * 100) / 100,
          preostalo_min: koncano ? 0 : minuteDo(napolnjenost, z.ciljna_napolnjenost, z),
          koncano,
        });
        if (koncano) {
          clearInterval(casovnik);
          call.end();
        }
      }, 500);
      call.on("cancelled", () => clearInterval(casovnik));
    },
  });

  streznik.bindAsync(NASLOV, grpc.ServerCredentials.createInsecure(), (napaka, vrata) => {
    if (napaka) return console.error("gRPC strežnika ni bilo mogoče zagnati:", napaka.message);
    console.log(`[gRPC] Simulacija polnjenja teče na vratih ${vrata}`);
  });
}

// ===== Odjemalec =====

const odjemalec = () => new simulacija.SimulacijaPolnjenja(NASLOV, grpc.credentials.createInsecure());

// Ko datoteko zaženemo neposredno, deluje kot samostojna mikrostoritev
if (require.main === module) zazeniStreznik();

module.exports = { zazeniStreznik, odjemalec, grpc };
