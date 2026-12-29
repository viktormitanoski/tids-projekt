# Naloga 6: Integracija podatkov na spletni strani

Spletna aplikacija **Pametni pomočnik za polnjenje električnih vozil**, ki združi podatke iz petih zunanjih virov, jih hrani v podatkovni bazi in uporabniku omogoča iskanje polnilnic, upravljanje lastnih vozil, ocenjevanje polnilnic, načrtovanje poti s polnjenjem, simulacijo polnjenja in pregled statistike.

## Zunanji viri in tehnologije

| # | Vir | Podatki | Tehnologija | Osveževanje |
|---|---|---|---|---|
| 1 | [OpenStreetMap](https://www.openstreetmap.org/) prek [Overpass API](https://overpass-api.de/) | vse polnilnice v Sloveniji: lokacija, upravljavec, priključki, moč | poizvedbeni jezik Overpass QL, odgovor JSON prek HTTP | vsakih 12 ur |
| 2 | [SURS](https://pxweb.stat.si/SiStat/sl), tabela 2222113S | število električnih in hibridnih vozil po letih in regijah | **PC-Axis** (PxWeb API), kot pri nalogi 3 | vsak dan |
| 3 | [EV Database](https://ev-database.org/) | katalog električnih vozil: baterija, doseg, poraba, hitro polnjenje | **spletno strganje** (Puppeteer), kot pri nalogi 2 | vsakih 7 dni |
| 4 | [Open-Meteo](https://open-meteo.com/) | trenutno vreme in urna napoved, geokodiranje krajev | **REST API** (JSON) | ob zahtevi, predpomnilnik 30 min |
| 5 | [Google Gemini](https://ai.google.dev/) | razlaga načrta poti, nasveti glede na vreme in vozilo | **LLM API** z odgovorom JSON po shemi, kot pri nalogi 4 | ob vsakem načrtu |

Poleg tega aplikacija uporablja lastno **gRPC mikrostoritev** (kot pri nalogi 5) za simulacijo polnjenja s pretakanjem s strežnika.

Stanje vseh virov (zadnja osvežitev, uspeh, število zapisov) je vidno v zavihku **Viri podatkov**, kjer lahko vir osvežiš tudi ročno.

### Ažurnost in odpornost

- Ob zagonu aplikacija osveži vse vire, ki so prazni ali zastareli, nato vsakih 15 minut preveri, ali je kakšen vir zastarel.
- Če vir ni dosegljiv, ostanejo v bazi zadnji uspešno prejeti podatki. Če je baza še prazna, se uporabijo rezervni podatki: katalog vozil iz naloge 2 in lokalna kopija datoteke PC-Axis.
- Po neuspešni osvežitvi aplikacija poskusi znova čez eno uro.
- Če Gemini ni na voljo, se načrt poti vseeno izračuna, le brez razlage.

## Podatkovna baza

SQLite (`data/polnjenje.db`), vgrajen v Node.js 22.13 ali novejši (modul `node:sqlite`), zato ni potrebna dodatna namestitev.

| Tabela | Vsebina | Izvor |
|---|---|---|
| `polnilnice` | polnilnice s koordinatami in priključki | OpenStreetMap |
| `vozila` | katalog vozil | EV Database |
| `statistika` | 63.360 vrednosti iz tabele SURS | SURS |
| `vreme` | predpomnilnik vremena po lokacijah | Open-Meteo |
| `viri` | stanje osveževanja posameznega vira | aplikacija |
| `moja_vozila` | uporabnikova vozila (vzdevek, privzeta napolnjenost, opomba) | uporabnik |
| `priljubljene` | priljubljene polnilnice | uporabnik |
| `ocene` | ocene in prijave stanja polnilnic (deluje / ne deluje) | uporabnik |
| `nacrti` | shranjeni načrti poti | aplikacija + uporabnik |

## Funkcionalnosti

**Polnilnice:** zemljevid (Leaflet) in seznam vseh polnilnic v Sloveniji. Iskanje po imenu, upravljavcu ali naslovu ter filtriranje po kraju, priključku, moči in priljubljenih. Ob izbiri polnilnice se prikažejo podrobnosti, trenutno vreme na lokaciji, ocene drugih uporabnikov in simulacija polnjenja. Polnilnico lahko dodaš med priljubljene ter dodaš, urediš ali izbrišeš oceno s prijavo, ali deluje. Polnilnice z zadnjo prijavo okvare so na zemljevidu rdeče.

**Vozila:** iskanje in filtriranje kataloga (priključek, najmanjši doseg, razvrščanje). Vozilo dodaš med svoja vozila, mu določiš vzdevek, privzeto napolnjenost in opombo ter ga urejaš ali brišeš.

**Načrt poti:** izbereš svoje vozilo, začetek, cilj, napolnjenost, rezervo in čas odhoda. Aplikacija:

1. kraja geokodira in pridobi napoved temperature ob odhodu (Open-Meteo)
2. glede na temperaturo prilagodi porabo vozila (EV Database)
3. med polnilnicami ob poti (OpenStreetMap) izbere združljive hitre polnilnice in izračuna postanke, odstotke baterije in čas polnjenja
4. načrt da modelu Gemini, ki napiše povzetek, nasvete in opozorila

Načrt je prikazan na zemljevidu in se shrani. Shranjene načrte lahko odpreš ali izbrišeš. Razdalja je ocenjena iz zračne razdalje (×1,3), zato je načrt orientacijski.

**Statistika:** rast električnih in hibridnih osebnih avtomobilov ter primerjava regij (SURS, Chart.js), s filtroma regije in meritve. Prikazano je tudi število polnilnic na 1000 električnih vozil, kar poveže podatke OSM in SURS.

**Viri podatkov:** stanje vseh virov in ročno osveževanje.

## Arhitektura

```
brskalnik (index.html, app.js, Leaflet, Chart.js)
      │ REST (JSON) in SSE
      ▼
spletni strežnik (Express, streznik.js) ──── SQLite (node:sqlite)
      │
      ├── osvezevanje.js ─► Overpass API (OSM)   ── vsakih 12 ur
      │                  ─► SURS PxWeb (PC-Axis) ── vsak dan
      │                  ─► EV Database (Puppeteer) ── vsakih 7 dni
      ├── Open-Meteo (REST) ── ob zahtevi
      ├── Google Gemini (LLM) ── ob načrtu
      └── gRPC odjemalec ─► gRPC mikrostoritev (grpc.js, ločen proces) ── simulacija s pretakanjem
```

## Struktura projekta

```
naloga6/
├── src/
│   ├── streznik.js        # Express strežnik in REST API
│   ├── baza.js            # SQLite: shema in pomožne funkcije
│   ├── osvezevanje.js     # redno osveževanje virov
│   ├── osveziVse.js       # ročna osvežitev vseh virov (npm run osvezi)
│   ├── nacrtovalec.js     # izračun načrta polnjenja
│   ├── grpc.js            # gRPC mikrostoritev in odjemalec
│   └── viri/
│       ├── osm.js         # OpenStreetMap (Overpass)
│       ├── surs.js        # SURS (PC-Axis)
│       ├── beriPx.js      # razčlenjevanje PC-Axis (iz naloge 3)
│       ├── evDatabase.js  # EV Database (spletno strganje)
│       ├── vreme.js       # Open-Meteo (REST)
│       └── gemini.js      # Google Gemini (LLM)
├── proto/
│   └── simulacija.proto
├── public/                # uporabniški vmesnik
├── data/
│   ├── vozila.json        # rezervni katalog vozil (rezultat naloge 2)
│   └── 2222113S.px        # rezervna kopija tabele SURS
├── .env.example
└── package.json
```

## Namestitev in zagon

Potreben je **Node.js 22.13 ali novejši** (zaradi vgrajenega `node:sqlite`).

```
npm install
```

Kopiraj `.env.example` v `.env` in vpiši ključ Gemini. Brez ključa aplikacija deluje, le načrti so brez razlage.

```
npm start
```

Odpri [http://localhost:8090](http://localhost:8090). gRPC mikrostoritev se zažene samodejno kot ločen proces.

Ob prvem zagonu aplikacija prenese podatke iz vseh virov. Polnilnice in statistika so na voljo v nekaj sekundah, branje kataloga EV Database pa traja nekaj minut (do takrat se uporablja katalog iz naloge 2). Stanje spremljaš v zavihku **Viri podatkov**.

Ob zagonu Node izpiše opozorilo `ExperimentalWarning: SQLite is an experimental feature`. To je pričakovano in ne vpliva na delovanje.

## Uporabljene knjižnice

- [Express](https://expressjs.com/): spletni strežnik
- `node:sqlite` (vgrajen v Node.js): podatkovna baza
- [Puppeteer](https://pptr.dev/): spletno strganje
- [px](https://www.npmjs.com/package/px) in [iconv-lite](https://www.npmjs.com/package/iconv-lite): PC-Axis
- [@google/genai](https://www.npmjs.com/package/@google/genai): Gemini
- [@grpc/grpc-js](https://www.npmjs.com/package/@grpc/grpc-js) in [@grpc/proto-loader](https://www.npmjs.com/package/@grpc/proto-loader): gRPC
- [Leaflet](https://leafletjs.com/): zemljevid
- [Chart.js](https://www.chartjs.org/): grafi

Podatki o polnilnicah: © avtorji OpenStreetMap, licenca ODbL. Vreme: Open-Meteo (CC BY 4.0). Statistika: Statistični urad RS. Katalog vozil: EV Database, uporabljen v študijske namene.
