const amqp = require("amqplib");

const RABBITMQ_URL = process.env.RABBITMQ_URL || "amqp://localhost:5672";

(async () => {
  try {
    const povezava = await amqp.connect(RABBITMQ_URL);
    const kanal = await povezava.createChannel();

    await kanal.assertQueue("testna-vrsta");
    kanal.sendToQueue("testna-vrsta", Buffer.from(JSON.stringify({ sporocilo: "Pozdrav iz naloge 8" })));
    console.log("Sporočilo poslano v testna-vrsta");

    await kanal.consume("testna-vrsta", (msg) => {
      console.log("Prejeto:", JSON.parse(msg.content.toString()));
      kanal.ack(msg);
      setTimeout(() => povezava.close(), 200);
    });
  } catch (napaka) {
    console.error("Povezava z RabbitMQ ni uspela:", napaka.message);
  }
})();