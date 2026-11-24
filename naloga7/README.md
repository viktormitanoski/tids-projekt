# Naloga 7: Poimenovane cevi

Aplikacija za analizo stroškov polnjenja električnega vozila. Izračun opravi **ločen strežniški proces**, s katerim spletna aplikacija komunicira prek **poimenovane cevi** (named pipe).

## Povezava s projektom

Del projekta **Pametni pomočnik za polnjenje električnih vozil**. Uporablja katalog vozil iz naloge 2 in polnilnice iz nalog 1 in 5.

## Arhitektura

```
brskalnik ──HTTP──► spletna aplikacija ══ poimenovana cev ══► strežniški proces
                    (Express, aplikacija.js)                  (strezniskiProces.js)
                    = odjemalec cevi                           analiza stroškov,
                    katalog vozil                              podatki o polnilnicah
```

Procesa tečeta ločeno in ju zaganjamo vsakega posebej.

| Sistem | Naslov cevi |
|---|---|
| Windows | `\\.\pipe\polnjenje-analiza` |
| Linux, macOS | `/tmp/polnjenje-analiza.sock` (Unix domain socket) |

Node.js poimenovane cevi podpira z vgrajenim modulom `net`, zato dodatne knjižnice niso potrebne.

## Protokol

Vsako sporočilo je JSON v svoji vrstici (konča se z `\n`), ker cev prenaša le tok bajtov. Prejemnik tok razreže po novih vrsticah in sporočila sestavi tudi, če pridejo razdeljena na kose.

**Zahtevek** (aplikacija → strežniški proces):

```json
{ "id": 12, "tip": "ANALIZA", "podatki": { ... } }
```

**Odgovor** (strežniški proces → aplikacija):

```json
{ "id": 12, "ok": true, "rezultat": { ... }, "casObdelaveMs": 1 }
{ "id": 13, "ok": false, "napaka": "mesečni kilometri morajo biti med 1 in 20.000" }
```

`id` poveže odgovor z zahtevkom, zato je lahko hkrati odprtih več zahtevkov.

| Tip | Namen |
|---|---|
| `PING` | stanje strežniškega procesa (število polnilnic in analiz, čas delovanja) |
| `ANALIZA` | izračun mesečnih stroškov polnjenja |

## Podatki

**Aplikacija pošlje:**

- vozilo (ime, poraba v kWh/100 km, kapaciteta baterije) iz kataloga naloge 2
- mesečne kilometre in mesto
- delež polnjenja doma, delež hitrega (DC) polnjenja na javnih polnilnicah, delež polnjenja v nižji tarifi
- domači tarifi (višja in nižja, €/kWh)
- porabo in ceno goriva bencinskega vozila za primerjavo

**Strežniški proces vrne:**

- energijo, ki jo porabi vozilo, in energijo iz omrežja (z izgubami pri polnjenju)
- strošek doma, na javnih polnilnicah, skupaj, na 100 km in letno
- povprečne cene javnih AC in DC polnilnic, izračunane iz njegovih podatkov (le delujoče polnilnice)
- primerjavo z bencinskim vozilom: strošek, mesečni in letni prihranek, izpusti CO₂
- scenarije: mesečni strošek pri 0, 25, 50, 75 in 100 % polnjenja doma ter pri uporabnikovem deležu
- najugodnejše polnilnice v izbranem mestu

Strežniški proces vhodne podatke preveri in neveljaven zahtevek zavrne s seznamom napak.

## Obvladovanje nedosegljivega procesa

Razred `OdjemalecCevi` (`src/odjemalecCevi.js`) poskrbi, da aplikacija deluje tudi, ko strežniški proces ne teče:

- **Samodejno povezovanje:** če proces ne teče, odjemalec poskuša znova s čedalje daljšimi premori (0,5 s, 1 s, 2 s, 4 s, nato vsakih 5 s).
- **Ponovna povezava:** ko se proces ustavi in znova zažene, se odjemalec poveže sam.
- **Vrsta zahtevkov:** zahtevek, poslan med čakanjem na povezavo, počaka in se pošlje takoj, ko je povezava vzpostavljena.
- **Časovna omejitev:** če odgovora ni v 5 sekundah, zahtevek konča z razumljivo napako. Aplikacija nikoli ne obvisi.
- **Prekinjena povezava:** zahtevki, ki čakajo na odgovor, se ob prekinitvi takoj zaključijo z napako.

Na strani:

- oznaka stanja povezave se osvežuje vsaki 2 sekundi
- ko proces ni na voljo, se pokaže obvestilo, obrazec pa ostane uporaben
- gumb med čakanjem pokaže "Računam ..." ali "Čakam na strežniški proces ..."

## Struktura projekta

```
naloga7/
├── src/
│   ├── cev.js               # naslov cevi, pošiljanje in branje sporočil
│   ├── strezniskiProces.js  # strežniški proces (posluša na cevi)
│   ├── analiza.js           # izračun stroškov
│   ├── odjemalecCevi.js     # odjemalec s samodejnim povezovanjem
│   ├── aplikacija.js        # spletna aplikacija (Express)
│   ├── testCevi.js          # preprost preizkus protokola
│   └── testOdjemalca.js     # preizkus ponovnega povezovanja
├── public/
│   ├── index.html
│   ├── app.js
│   └── slog.css
├── data/
│   ├── polnilnice.json      # podatki strežniškega procesa
│   └── vozila.json          # katalog vozil iz naloge 2
└── package.json
```

## Namestitev in zagon

Potreben je Node.js 18 ali novejši.

```
npm install
```

V dveh terminalih (vrstni red ni pomemben):

```
npm run streznik      # strežniški proces na poimenovani cevi
npm run aplikacija    # spletna aplikacija na http://localhost:8080
```

Če so vrata zasedena ali jih ima Windows rezervirana (napaka `EACCES`), aplikacijo zaženi na drugih vratih:

```
$env:PORT=8090; npm run aplikacija
```

Preizkus protokola iz konzole (strežniški proces mora teči):

```
npm test
```

Preizkus ponovnega povezovanja: zaženi `node src/testOdjemalca.js`, nato strežniški proces zaganjaj in ustavljaj.

## Ocene v izračunu

Izgube pri polnjenju (10 % doma, 5 % na javnih polnilnicah) in izpusti CO₂ (0,25 kg/kWh za električno energijo, 2,31 kg/l za bencin) so približne ocene. Cene tarif in goriva vnese uporabnik.

## Uporabljene knjižnice

- `net` (vgrajen v Node.js): poimenovane cevi
- [Express](https://expressjs.com/): spletna aplikacija
- [Chart.js](https://www.chartjs.org/): graf scenarijev