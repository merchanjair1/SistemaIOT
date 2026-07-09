const mqtt = require('mqtt');
require('dotenv').config();

const options = {
    host: process.env.MQTT_HOST,
    port: parseInt(process.env.MQTT_PORT) || 8883,
    protocol: 'mqtts', 
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: true
};

const client = mqtt.connect(options);

client.on('connect', () => {
    console.log(' Conectado exitosamente a HiveMQ Cloud con TLS/SSL');
        client.subscribe('riego/humedad/+', { qos: 1 }, (err) => {
        if (!err) {
            console.log(' Suscrito al tópico: riego/humedad/+ (QoS 1)');
        } else {
            console.error(' Error al suscribirse al tópico MQTT:', err);
        }
    });

    client.subscribe('riego/confirmacion/+', { qos: 1 }, (err) => {
        if (!err) {
            console.log(' Suscrito al tópico: riego/confirmacion/+ (QoS 1)');
        }
    });
});

client.on('error', (err) => {
    console.error(' Error de conexión en el cliente MQTT:', err);
});

module.exports = client;