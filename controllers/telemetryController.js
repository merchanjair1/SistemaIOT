const axios = require('axios');
const { CodOk } = require('../models/response');
const { db } = require('../config/fireConect');

const UMBRAL_CRITICO_BAJO = 40.0;
const UMBRAL_SATURACION = 70.0;

let contadorLecturasBajas = {};


const registrarTelemetria = async (topic, message) => {
    try {
        const payload = JSON.parse(message.toString());
        const nodeId = payload.node_id;

        if (!nodeId || payload.Humedad_Suelo_N1 === undefined || payload.Humedad_Suelo_N2 === undefined) {
            console.warn('JSON de telemetría recibido con formato inválido.');
            return;
        }

        const humedadSensor1 = payload.Humedad_Suelo_N1; 
        const humedadSensor2 = payload.Humedad_Suelo_N2;
        let estadoValvula = payload.Estado_Valvula || 0; 
        const dispositivo = payload.dispositivo || "Desconocido";
        const timestamp = payload.timestamp || new Date().toISOString();    

       
        const humedadPromedio = (humedadSensor1 + humedadSensor2) / 2;

        console.log(`\n [MQTT - ${nodeId}] H1: ${humedadSensor1}% | H2: ${humedadSensor2}% | Promedio: ${humedadPromedio.toFixed(2)}%`);

        if (humedadPromedio < UMBRAL_CRITICO_BAJO) {
            if (!contadorLecturasBajas[nodeId]) contadorLecturasBajas[nodeId] = 0;
            contadorLecturasBajas[nodeId]++;

            console.log(`Humedad baja detectada en ${nodeId}. Ciclos detectados: ${contadorLecturasBajas[nodeId]}/2`);

            if (contadorLecturasBajas[nodeId] >= 2) {
                console.log(` CRÍTICO: 2 lecturas bajas consecutivas. ACCIÓN -> ABRIR VÁLVULA.`);
                estadoValvula = 1; 
            }
        } else if (humedadPromedio > UMBRAL_SATURACION) {
            console.log(`SATURACIÓN: Humedad mayor al 70%. ACCIÓN -> CERRAR VÁLVULA DE INMEDIATO.`);
            contadorLecturasBajas[nodeId] = 0; 
            estadoValvula = 0; 
        } else {
            contadorLecturasBajas[nodeId] = 0;
        }

        const payloadHaciaN8n = {
            node_id: nodeId,
            dispositivo: dispositivo,
            Humedad_Suelo_N1: humedadSensor1,
            Humedad_Suelo_N2: humedadSensor2,
            Estado_Valvula: estadoValvula, 
            timestamp: timestamp
        };

        const logSistema = new CodOk("Telemetría procesada localmente con éxito", payloadHaciaN8n);
        console.log("LOG SERVER:", JSON.stringify(logSistema, null, 2));

        if (db) {
            try {
                await db.collection('history').add({
                    ...payloadHaciaN8n,
                    timestamp: new Date()
                });
                console.log("Datos de telemetría guardados en Firebase Firestore exitosamente.");
            } catch (fbError) {
                console.error("Error guardando en Firebase Firestore:", fbError.message);
            }
        }

        console.log(`Despachando JSON procesado hacia el webhook de n8n...`);
        await axios.post(process.env.N8N_WEBHOOK_URL, payloadHaciaN8n, {
            headers: { 'Content-Type': 'application/json' }
        });
        console.log(`Transmisión completada exitosamente.`);

    } catch (error) {
        console.error('Error crítico en el procesamiento de telemetría:', error.message);
    }
};

const registrarConfirmacion = async (topic, message) => {
    try {
        const payload = JSON.parse(message.toString());
        const nodeId = payload.node_id;
        const confirmacion = payload.confirmacion;
        const timestamp = payload.timestamp || new Date().toISOString();

        if (!nodeId || !confirmacion) {
            console.warn('JSON de confirmación recibido con formato inválido.');
            return;
        }

        console.log(`\n [MQTT - CONFIRMACIÓN] Nodo: ${nodeId} | Estado: ${confirmacion}`);

        const payloadConfirmacion = {
            node_id: nodeId,
            tipo_evento: "CONFIRMACION_VALVULA",
            estado: confirmacion,
            timestamp: timestamp
        };

        if (db) {
            try {
                // Guardar en una colección separada (o en 'history' si lo prefieres)
                await db.collection('valve_confirmations').add({
                    ...payloadConfirmacion,
                    fecha_registro: new Date()
                });
                console.log(" Confirmación de válvula guardada en Firebase Firestore exitosamente.");
            } catch (fbError) {
                console.error(" Error guardando confirmación en Firebase:", fbError.message);
            }
        }
        
        // Enviar también al webhook de n8n para flujos automatizados de alertas
        // COMENTADO PARA EVITAR BUCLE INFINITO: n8n lee la confirmación como si fuera telemetría,
        // no encuentra la humedad y envía de vuelta un comando de CERRAR.
        /*
        if (process.env.N8N_WEBHOOK_URL) {
            console.log(` Despachando confirmación hacia el webhook de n8n...`);
            await axios.post(process.env.N8N_WEBHOOK_URL, payloadConfirmacion, {
                headers: { 'Content-Type': 'application/json' }
            });
            console.log(` Transmisión de confirmación completada exitosamente.`);
        }
        */

    } catch (error) {
        console.error(' Error crítico procesando la confirmación:', error.message);
    }
};

module.exports = { registrarTelemetria, registrarConfirmacion };