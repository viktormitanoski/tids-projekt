# Naloga 8: Dogodkovno vodilo

Spletna aplikacija, v kateri uporabniki prijavljajo okvare in popravila polnilnic ter rezervirajo polnilnice. Komponente komunicirajo prek **RabbitMQ** kot dogodkovnega vodila: klik v brskalniku sproži dogodek, ločena storitev ga asinhrono obdela, obvestilo o rezultatu pa se brez osveževanja strani prikaže v **vseh odprtih brskalnikih**.

## Povezava s projektom

Del projekta **Pametni pomočnik za polnjenje električnih vozil**. To je obveščanje o spremembah stanja polnilnic iz prvotnega načrta projekta (dogodek "polnilnica ne deluje" prek sporočilne vrste).

## Arhitektura

```
brskalnik ──klik──► spletna aplikacija ──► [vrsta: polnjenje.dogodki] ──► storitev za obdelavo
    ▲               (aplikacija.js)        delovna vrsta (direct)          (storitevObdelave.js)
    │                                                                              │
    └── SSE ── spletna aplikacija ◄── [izmenjava: polnjenje.obvestila] ◄── objavi ──┘
                                      fanout (vsi naročniki)
```

| Način komunikacije | Kje | Namen |
|---|---|---|
| **delovna vrsta** (`sendToQueue`, `prefetch(1)`, `ack`) | aplikacija → storitev za obdelavo | vsak dogodek obdela natanko en delavec. Več zagnanih delavcev si delo razdeli (uravnoteženje obremenitve). |
| **fanout izmenjava** (objava/naročnina) | storitev → aplikacije | vsako obvestilo prejmejo vsi naročniki. Vsaka aplikacija ima lastno začasno vrsto. |

Pošiljatelj ne ve, kdo bo dogodek obdelal, prejemnik pa ne, od kod je prišel.

## Dogodki in obvestila

**Dogodek** (aplikacija → vrsta `polnjenje.dogodki`):

```json
{ "id": "uuid", "cas": "2026-12-06T19:30:00.000Z", "tip": "OKVARA", "polnilnicaId": "P01", "uporabnik": "Ana", "opis": "zaslon ne deluje" }
```

| Tip dogodka | Obdelava |
|---|---|
| `OKVARA` | polnilnica postane nedelujoča, morebitna rezervacija se prekliče, poišče se nadomestna polnilnica v istem kraju |
| `POPRAVILO` | polnilnica spet deluje |
| `REZERVACIJA` | rezervacija za 15 minut, če polnilnica deluje in ni že rezervirana; sicer zavrnitev s predlogom nadomestne |

**Obvestilo** (storitev → izmenjava `polnjenje.obvestila`) vsebuje tip (npr. `POLNILNICA_NE_DELUJE`, `REZERVACIJA_POTRJENA`, `REZERVACIJA_ZAVRNJENA`, `REZERVACIJA_POTEKLA`), raven (uspeh, opozorilo, napaka, info), besedilo za uporabnika, ID dogodka in celoten seznam polnilnic, da se vse aplikacije uskladijo s trenutnim stanjem.

## Asinhronost in zanesljivost

- Spletna aplikacija dogodek le pošlje v vrsto in takoj vrne **202 Accepted**. Na strani piše "Dogodek poslan, čakam na obdelavo", rezultat pa pride kasneje prek SSE.
- Vrsta je trajna, sporočila pa so obstojna. Če storitev za obdelavo ne teče, dogodki počakajo v vrsti in se obdelajo, ko jo zaženeš.
- Storitev potrdi dogodek (`ack`) šele po obdelavi. Če se med obdelavo ustavi, RabbitMQ dogodek preda drugemu delavcu.
- Če RabbitMQ še ne teče, se komponente poskušajo povezati vsake 3 sekunde.

## Struktura projekta

```
naloga8/
├── src/
│   ├── rabbit.js            # povezava z RabbitMQ, imena vrste in izmenjave
│   ├── storitevObdelave.js  # prejemnik dogodkov in pošiljatelj obvestil
│   ├── aplikacija.js        # spletna aplikacija (Express, SSE)
│   ├── testPovezave.js      # preizkus povezave z RabbitMQ
│   └── testDogodkov.js      # preizkus dogodkov in obvestil iz konzole
├── public/
│   ├── index.html
│   ├── app.js
│   └── slog.css
├── data/
│   └── polnilnice.json
└── package.json
```

## Namestitev in zagon

### 1. RabbitMQ (Docker)

```
docker run -d --name rabbitmq -p 5672:5672 -p 15672:15672 rabbitmq:3-management
```

Nadzorna plošča: [http://localhost:15672](http://localhost:15672) (uporabnik `guest`, geslo `guest`).

Kasneje ga zaženeš z `docker start rabbitmq`. Če Windows javi, da vrata niso na voljo, v PowerShellu kot skrbnik zaženi `net stop winnat`, nato ukaz za Docker in na koncu `net start winnat`.

### 2. Aplikacija

```
npm install
```

V dveh terminalih:

```
node src/storitevObdelave.js
node src/aplikacija.js
```

Odpri [http://localhost:8080](http://localhost:8080). Če so vrata zasedena, aplikacijo zaženi na drugih, npr. `$env:PORT=8090; node src/aplikacija.js`.

### Preizkusi

- **Dva brskalnika:** stran odpri v dveh brskalnikih z različnima imenoma. Ko v enem prijaviš okvaro, se obvestilo prikaže v obeh.
- **Storitev ne teče:** ustavi `storitevObdelave.js` in klikni nekaj gumbov. Dogodki čakajo v vrsti (vidno v nadzorni plošči pod **Queues and Streams**). Ko storitev znova zaženeš, jih obdela.
- **Uravnoteženje obremenitve:** zaženi dva delavca (`$env:IME="delavec-1"; node src/storitevObdelave.js` in v drugem terminalu `delavec-2`) in pošlji več dogodkov. Oba delavca prevzemata dogodke. Ker ima vsak delavec stanje polnilnic v svojem pomnilniku, je ta preizkus namenjen le prikazu porazdelitve dela.
- **Konzola:** `node src/testDogodkov.js` pošlje pet dogodkov in izpiše prejeta obvestila.

## Uporabljene knjižnice

- [amqplib](https://www.npmjs.com/package/amqplib): povezava z RabbitMQ (AMQP)
- [Express](https://expressjs.com/): spletna aplikacija