require('dotenv').config();
const mqtt = require('mqtt');

const options = {
    host: process.env.MQTT_HOST,
    port: parseInt(process.env.MQTT_PORT) || 8883,
    protocol: 'mqtts',
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: true
};

console.log('Conectando al broker MQTT...');
const client = mqtt.connect(options);

client.on('connect', () => {
    console.log('Conectado exitosamente. Iniciando simulación...');

    const nodeId = 'esp32_simulado_01';
    const topic = `riego/humedad/${nodeId}`;
    const topicComandos = `riego/comandos/${nodeId}`;

    // 1. Suscribir el simulador para que escuche si le mandan a cerrar/abrir la válvula
    client.subscribe(topicComandos, { qos: 1 }, (err) => {
        if (!err) {
            console.log(`📡 [ESP32 Simulado] Escuchando órdenes en: ${topicComandos}`);
        }
    });

    // 2. Imprimir en pantalla cuando reciba una orden
    client.on('message', (topicReceived, message) => {
        if (topicReceived === topicComandos) {
            console.log('\n========================================');
            console.log(`[ESP32 RECIBIÓ ORDEN DE LA IA]`);
            console.log(`Datos: ${message.toString()}`);
            console.log('========================================\n');
        }
    });
    const randomInRange = (min, max) => Math.random() * (max - min) + min;

    const sendData = () => {
        const payload = {
            node_id: nodeId,
            dispositivo: "Sensor_Jardin_Principal",
            Humedad_Suelo_N1: parseFloat(randomInRange(20, 80).toFixed(2)), 
            Humedad_Suelo_N2: parseFloat(randomInRange(20, 80).toFixed(2)), 
            Estado_Valvula: 0,                                            
            Bateria_Powerbank: parseFloat(randomInRange(3.5, 4.2).toFixed(2)),
            timestamp: new Date().toISOString()
        };

        const message = JSON.stringify(payload);

        client.publish(topic, message, { qos: 1 }, (err) => {
            if (err) {
                console.error('Error al publicar:', err);
            } else {
                console.log(`[Enviado a ${topic}] -> ${message}`);
            }
        });
    };

    sendData(); 
    setInterval(sendData, 5 * 60 * 1000); 
});

client.on('error', (err) => {
    console.error('Error de conexión:', err);
});
