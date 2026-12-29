// Ročno osveževanje vseh virov iz ukazne vrstice:  npm run osvezi
const { VIRI, osvezi } = require("./osvezevanje");

(async () => {
  for (const ime of Object.keys(VIRI)) await osvezi(ime);
  process.exit(0);
})();
