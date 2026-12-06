const amqp = require("amqplib");

const RABBITMQ_URL = process.env.RABBITMQ_URL || "amqp://localhost:5672";
const VRSTA_DOGODKI = "polnjenje.dogodki"; 
const IZMENJAVA_OBVESTILA = "polnjenje.obvestila"; 

const pocakaj = (ms) => new Promise((r) => setTimeout(r, ms));

async function poveziSe(ime) {
  for (let poskus = 1; ; poskus++) {
    try {
      const povezava = await amqp.connect(RABBITMQ_URL);
      const kanal = await povezava.createChannel();

      await kanal.assertQueue(VRSTA_DOGODKI, { durable: true });
      await kanal.assertExchange(IZMENJAVA_OBVESTILA, "fanout", { durable: false });

      povezava.on("close", () => {
        console.error(`[${ime}] Povezava z RabbitMQ je prekinjena.`);
        process.exit(1);
      });

      console.log(`[${ime}] Povezan z RabbitMQ (${RABBITMQ_URL})`);
      return { povezava, kanal };
    } catch (napaka) {
      console.log(`[${ime}] RabbitMQ ni dosegljiv (poskus ${poskus}): ${napaka.message}. Poskusim znova čez 3 s ...`);
      await pocakaj(3000);
    }
  }
}

const vBuffer = (objekt) => Buffer.from(JSON.stringify(objekt));
const izBufferja = (msg) => JSON.parse(msg.content.toString());

module.exports = { poveziSe, vBuffer, izBufferja, VRSTA_DOGODKI, IZMENJAVA_OBVESTILA };