const net = require("net");
const { EventEmitter } = require("events");
const { POT_CEVI, zapisi, beriSporocila } = require("./cev");

const CASOVNA_OMEJITEV_MS = 5000; 
const NAJKRAJSI_PREMOR_MS = 500;
const NAJDALJSI_PREMOR_MS = 5000;

// Odjemalec poimenovane cevi, ki se sam (ponovno) povezuje in uskladi odgovore z zahtevki
class OdjemalecCevi extends EventEmitter {
  constructor(pot = POT_CEVI) {
    super();
    this.pot = pot;
    this.socket = null;
    this.stanje = "povezujem";
    this.naslednjiId = 1;
    this.odprti = new Map(); // id -> { resolve, reject, casovnik }  (poslani, čakajo odgovor)
    this.vrsta = []; // zahtevki, ki čakajo na povezavo
    this.premor = NAJKRAJSI_PREMOR_MS;
    this.poskusov = 0;
    this.poveziSe();
  }

  nastaviStanje(novo) {
    if (this.stanje !== novo) {
      this.stanje = novo;
      this.emit("stanje", novo);
    }
  }

  poveziSe() {
    this.poskusov++;
    const socket = net.connect(this.pot);

    socket.on("connect", () => {
      this.socket = socket;
      this.premor = NAJKRAJSI_PREMOR_MS;
      this.poskusov = 0;
      this.nastaviStanje("povezan");
      for (const zahtevek of this.vrsta.splice(0)) this.poslji(zahtevek);
    });

    beriSporocila(socket, (odgovor) => {
      const odprt = this.odprti.get(odgovor.id);
      if (!odprt) return; 
      clearTimeout(odprt.casovnik);
      this.odprti.delete(odgovor.id);
      odgovor.ok ? odprt.resolve(odgovor) : odprt.reject(new Error(odgovor.napaka));
    });

    socket.on("error", () => {});

    socket.on("close", () => {
      this.socket = null;
      this.nastaviStanje("povezujem");
      for (const [id, odprt] of this.odprti) {
        clearTimeout(odprt.casovnik);
        odprt.reject(new Error("Povezava s strežniškim procesom je bila prekinjena"));
        this.odprti.delete(id);
      }
      setTimeout(() => this.poveziSe(), this.premor);
      this.premor = Math.min(this.premor * 2, NAJDALJSI_PREMOR_MS);
    });
  }

  poslji(zahtevek) {
    this.odprti.set(zahtevek.id, zahtevek.cakanje);
    zapisi(this.socket, { id: zahtevek.id, tip: zahtevek.tip, podatki: zahtevek.podatki });
  }

  // Pošlje zahtevek in vrne Promise z odgovorom; če povezave ni, zahtevek počaka v vrsti
  zahtevaj(tip, podatki) {
    return new Promise((resolve, reject) => {
      const id = this.naslednjiId++;
      const casovnik = setTimeout(() => {
        this.odprti.delete(id);
        this.vrsta = this.vrsta.filter((z) => z.id !== id);
        reject(new Error("Strežniški proces se ni odzval pravočasno. Ali je zagnan?"));
      }, CASOVNA_OMEJITEV_MS);

      const zahtevek = { id, tip, podatki, cakanje: { resolve, reject, casovnik } };
      this.stanje === "povezan" ? this.poslji(zahtevek) : this.vrsta.push(zahtevek);
    });
  }
}

module.exports = { OdjemalecCevi };