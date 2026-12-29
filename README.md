# Pametni pomočnik za polnjenje električnih vozil

Projekt pri predmetu **Tehnologije integracije in digitalizacije storitev**.

Sistem vozniku električnega vozila pripravi načrt polnjenja za izbrano pot. Povezuje odprte podatke o polnilnicah (Open Charge Map), izračun poti (OpenRouteService), geokodiranje (Nominatim) in obveščanje prek sporočilne vrste (RabbitMQ).

**Avtor:** Viktor Mitanoski

## Naloge

| Naloga | Opis |
|---|---|
| [Naloga 1: XML in JSON](naloga1/) | branje, povezovanje in filtriranje podatkov iz XML ter izvoz v JSON in XML |
| [Naloga 2: Parser](naloga2/) | razčlenjevanje podatkov o električnih vozilih s strani EV Database s Puppeteerjem in shranjevanje v JSON |
| [Naloga 3: Odprti podatki](naloga3/) | vizualizacija odprtih podatkov SURS (PC-Axis) o električnih vozilih s Chart.js |
| [Naloga 4: Uporaba LLM](naloga4/) | načrt polnjenja, ki ga na podlagi vnosa uporabnika pripravi Google Gemini v obliki JSON |
| [Naloga 5: gRPC](naloga5/) | polnilnice in simulacija polnjenja v realnem času prek gRPC s pretakanjem s strežnika |
| [Naloga 6: Integracija podatkov na spletni strani](naloga6/) | spletna aplikacija s podatkovno bazo, ki združuje OpenStreetMap, SURS (PC-Axis), EV Database (strganje), Open-Meteo (REST) in Gemini (LLM) |
| [Naloga 7: Poimenovane cevi](naloga7/) | analiza stroškov polnjenja v ločenem strežniškem procesu, komunikacija prek poimenovane cevi |
| [Naloga 8: Dogodkovno vodilo](naloga8/) | prijave okvar, popravil in rezervacije polnilnic prek RabbitMQ, obvestila v živo v vseh odprtih brskalnikih |


## Tehnologije

- Node.js (JavaScript)
- fast-xml-parser
- Puppeteer
- Google Gemini API (@google/genai)
- gRPC (@grpc/grpc-js, Protocol Buffers)
- SQLite (node:sqlite)
- Leaflet
- Express
- Chart.js
- RabbitMQ (amqplib, Docker)
