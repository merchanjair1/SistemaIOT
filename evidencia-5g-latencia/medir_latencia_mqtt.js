// Carga las variables del archivo .env (MQTT_HOST, MQTT_USER, etc.) hacia process.env.
// Se hace en la primera línea porque 'options' de abajo depende de que ya existan.
require('dotenv').config();
const mqtt = require('mqtt');   // Cliente MQTT: mismo protocolo que usa el ESP32 para publicar
const fs = require('fs');       // Para escribir el archivo CSV con la evidencia medida
const path = require('path');   // Para construir la ruta del CSV sin importar desde dónde se ejecute el script

// Credenciales y configuración de conexión al broker HiveMQ Cloud.
// Son las MISMAS credenciales que usa config/mqtt.js en el backend real:
// este script escucha el mismo broker, no uno de prueba aparte.
const options = {
    host: process.env.MQTT_HOST,
    port: parseInt(process.env.MQTT_PORT) || 8883,
    protocol: 'mqtts',                    // mqtts = MQTT sobre TLS/SSL (conexión cifrada, puerto 8883)
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: true              // Valida el certificado del broker, evita conexiones falsificadas
};
// Tópicos a escuchar: '+' es un comodín de un solo nivel en MQTT.
// riego/humedad/+ recibe mensajes de CUALQUIER nodo (ej. riego/humedad/esp32_principal_01).
const TOPICS = ['riego/humedad/+', 'riego/confirmacion/+'];

// Archivo donde se acumula cada medición como evidencia real, no solo en consola.
const LOG_FILE = path.join(__dirname, 'latencia_evidencia.csv');

// Si el CSV no existe todavía, se crea con la cabecera de columnas.
// Si ya existe (ejecuciones anteriores), NO se sobreescribe: se sigue acumulando data real.
if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, 'topic,node_id,envio_ms,recepcion_ms,delta_ms\n');
}
// El ESP32 real (main_node_sp1.py, línea ~150) envía "timestamp": time.time(),
// que es un NÚMERO en segundos (epoch Unix).
// El simulador (simulate_esp32.js, línea ~48) envía "timestamp": new Date().toISOString(),
// que es un TEXTO tipo "2026-08-13T10:00:00.000Z".
// Sin esta función, restar un número de segundos contra un texto de fecha da NaN
// o un delta gigante sin sentido. normalizarAMs() convierte AMBOS formatos a
// milisegundos antes de que se calcule cualquier resta.
function normalizarAMs(timestampOriginal) {
    if (typeof timestampOriginal === 'number') {
        return timestampOriginal * 1000; // segundos -> milisegundos
    }
    return new Date(timestampOriginal).getTime(); // string ISO -> milisegundos
}

// Se abre la conexión con el broker usando las opciones definidas arriba.
const client = mqtt.connect(options);

// Evento que se dispara UNA vez, cuando la conexión TLS con el broker queda establecida.
client.on('connect', () => {
    console.log('Conectado al broker MQTT. Midiendo latencia real riego/humedad...');
    // Se suscribe a cada tópico con QoS 1 (al menos una entrega garantizada).
    TOPICS.forEach((topic) => client.subscribe(topic, { qos: 1 }));
});

// Evento que se dispara CADA VEZ que llega un mensaje de un tópico suscrito.
// Aquí es donde realmente se mide la latencia.
client.on('message', (topic, message) => {
    // Primera línea del callback: se captura el momento de recepción ANTES de
    // hacer cualquier otra cosa (parseo, validación), para que ese procesamiento
    // no se sume por error al tiempo de red que se quiere medir.
    const recepcionMs = Date.now();

    let payload;
    try {
        payload = JSON.parse(message.toString()); // El payload MQTT llega como Buffer, se convierte a texto y luego a objeto
    } catch (err) {
        console.warn(`[${topic}] mensaje no es JSON válido, se descarta.`);
        return; // Corta la ejecución: sin JSON válido no hay timestamp que medir
    }

    if (!payload.timestamp) {
        console.warn(`[${topic}] mensaje sin timestamp, no se puede medir latencia.`);
        return; // Protege contra mensajes viejos o de otros nodos que no incluyan el campo
    }
    const envioMs = normalizarAMs(payload.timestamp); // Momento en que el ESP32 publicó el dato
    const deltaMs = recepcionMs - envioMs;             // Latencia real de extremo a extremo, en milisegundos

    console.log(`[${topic}] node_id=${payload.node_id || 'desconocido'} delta=${deltaMs} ms`);

    // Cada medición se agrega como una nueva línea al CSV (append, no overwrite),
    // así el archivo se convierte en el historial real usado en la sección 5
    // (aplicación al proyecto con datos medidos, no hipotéticos).
    fs.appendFileSync(
        LOG_FILE,
        `${topic},${payload.node_id || ''},${envioMs},${recepcionMs},${deltaMs}\n`
    );
});

// Si la conexión falla (credenciales incorrectas, sin red, broker caído), se registra
// el error en vez de dejar que el proceso truene sin explicación.
client.on('error', (err) => {
    console.error('Error de conexión MQTT:', err.message);
});
