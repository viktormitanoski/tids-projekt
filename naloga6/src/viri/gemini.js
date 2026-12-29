// VIR 5: Google Gemini (LLM prek uradne knjižnice, odgovor JSON po shemi), kot pri nalogi 4
require("dotenv").config({ quiet: true });
const { GoogleGenAI } = require("@google/genai");

const MODELI = [process.env.GEMINI_MODEL, process.env.GEMINI_MODEL_REZERVA].filter(Boolean);
const ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

const SHEMA = {
  type: "object",
  properties: {
    povzetek: { type: "string", description: "2 do 3 stavki o poti in polnjenju" },
    nasveti: { type: "array", items: { type: "string" }, description: "2 do 4 praktični nasveti za to vožnjo" },
    opozorila: { type: "array", items: { type: "string" }, description: "morebitna opozorila, lahko prazen seznam" },
  },
  required: ["povzetek", "nasveti", "opozorila"],
};

// Razred, v katerega deserializiramo odgovor modela
class RazlagaNacrta {
  constructor(povzetek, nasveti, opozorila, model) {
    this.povzetek = povzetek;
    this.nasveti = nasveti;
    this.opozorila = opozorila;
    this.model = model;
  }

  static izJson(besedilo, model) {
    const o = JSON.parse(besedilo);
    if (typeof o.povzetek !== "string" || !Array.isArray(o.nasveti) || !Array.isArray(o.opozorila)) {
      throw new Error("Odgovor modela nima pričakovane oblike");
    }
    const pocisti = (s) => String(s).trim().replace(/['",]+$/, "");
    return new RazlagaNacrta(pocisti(o.povzetek), o.nasveti.map(pocisti).filter(Boolean), o.opozorila.map(pocisti).filter(Boolean), model);
  }
}

// Dinamičen prompt iz izračunanega načrta in vremena
function sestaviPrompt(n, vreme) {
  const postanki = n.postanki.length
    ? n.postanki.map((p, i) => `${i + 1}. ${p.ime} (${p.kraj}), ${p.kmOdZacetka} km od začetka, prihod z ${p.prihodProcent} %, polnjenje do ${p.polnitiDoProcent} %, ~${p.casMin} min`).join("\n")
    : "brez postankov";
  return `Si pomočnik za voznike električnih vozil v Sloveniji. Spodnji načrt polnjenja je izračunala aplikacija; številk ne spreminjaj in jih ne računaj znova.

Vozilo: ${n.vozilo.ime} (baterija ${n.vozilo.baterijaKWh} kWh, priključek ${n.vozilo.prikljucek ?? "ni znan"})
Pot: ${n.zacetek.ime} → ${n.cilj.ime}, ocenjeno ${n.razdaljaKm} km, ~${n.trajanjeVoznjeMin} min vožnje
Vreme ob odhodu: ${vreme.zacetek.temperatura} °C, ${vreme.zacetek.opis}, veter ${vreme.zacetek.veter} km/h; na cilju ${vreme.cilj.temperatura} °C, ${vreme.cilj.opis}
Poraba ob tej temperaturi: ${n.porabaKWh100km} kWh/100 km
Napolnjenost ob odhodu: ${n.napolnjenost} %, želena rezerva: ${n.rezerva} %
Postanki:
${postanki}
Na cilju: ${n.izvedljiv ? `${n.napolnjenostNaCilju} %` : "načrt ni izvedljiv"}${n.opozorilo ? `\nOpozorilo aplikacije: ${n.opozorilo}` : ""}

Napiši kratek povzetek načrta, 2 do 4 praktične nasvete za to vožnjo glede na vreme in vozilo ter morebitna opozorila. Piši v slovenščini.`;
}

async function razloziNacrt(nacrt, vreme) {
  if (!ai || !MODELI.length) throw new Error("ključ ali model za Gemini ni nastavljen v .env");
  const prompt = sestaviPrompt(nacrt, vreme);
  let zadnja;
  for (const model of MODELI) {
    for (let poskus = 1; poskus <= 2; poskus++) {
      try {
        const odgovor = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: "application/json", responseJsonSchema: SHEMA, temperature: 0.4 },
        });
        return { razlaga: RazlagaNacrta.izJson(odgovor.text, model), prompt };
      } catch (napaka) {
        zadnja = napaka;
        if (![429, 500, 503].includes(napaka.status) && !/UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded/i.test(napaka.message)) break;
        await new Promise((r) => setTimeout(r, poskus * 2000));
      }
    }
  }
  throw zadnja;
}

module.exports = { razloziNacrt, RazlagaNacrta, sestaviPrompt };
