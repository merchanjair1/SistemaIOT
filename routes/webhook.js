const express = require('express');
const router = express.Router();
const { CodOk, CodError } = require('../models/response');
const mqttClient = require('../config/mqtt'); 

router.post('/n8n', (req, res) => {
    try {
        const data = req.body;
        console.log("========================================");
        console.log("Datos recibidos desde n8n en el Webhook");
        console.log("Payload:", JSON.stringify(data, null, 2));
        console.log("========================================");
        
        // 1. Identificar el ESP32 (ahora viene como 'sensor_id' desde la IA)
        let nodeId = data.node_id || data.sensor_id || 'esp32_principal_01';
        if (nodeId === 'ESP32_Fisico') {
            nodeId = 'esp32_principal_01'; // Corrige si la IA confunde el ID con el nombre del dispositivo
        }
        
        // 2. Extraer y traducir la decisión de la IA
        let comandoFinal = undefined;
        const decisionIA = data.decision;

        if (decisionIA !== undefined) {
            // Convertimos la decisión a mayúsculas para evitar errores (ej. "Abrir" -> "ABRIR")
            const decisionStr = String(decisionIA).toUpperCase();
            
            if (decisionStr.includes("ABRIR") || decisionStr === "1" || decisionStr === "TRUE") {
                comandoFinal = 1;
            } else if (decisionStr.includes("CERRAR") || decisionStr === "0" || decisionStr === "FALSE") {
                comandoFinal = 0;
            } else {
                console.log(`[Aviso] La IA decidió "${decisionIA}", lo cual no requiere mover la válvula.`);
            }
        } else {
            // Por si usas el formato viejo de n8n
            let estadoValvula = data.estado_valvula !== undefined ? data.estado_valvula : data.Estado_Valvula;
            if (estadoValvula !== undefined) {
                comandoFinal = (estadoValvula === 1 || estadoValvula === "1" || estadoValvula === true) ? 1 : 0;
            }
        }

        // 3. Si hay una orden concreta de abrir/cerrar, la enviamos al ESP32 por MQTT
        if (comandoFinal !== undefined) {
            const topicComando = `riego/comandos/${nodeId}`;
            const payloadMqtt = JSON.stringify({
                comando: "VALVULA",
                estado: comandoFinal,
                razon: data.razon || "Decisión de IA / Manual"
            });

            mqttClient.publish(topicComando, payloadMqtt, { qos: 1 }, (err) => {
                if (err) {
                    console.error("Error enviando comando MQTT al ESP32:", err);
                } else {
                    console.log(`[MQTT Enviado al ESP32] Tópico: ${topicComando} -> Payload: ${payloadMqtt}`);
                }
            });
        } else {
            console.log("Aviso: El mensaje de n8n no incluía orden para la válvula.");
        }

        res.status(200).json(new CodOk("Datos recibidos y comando enviado al ESP32", data));
    } catch (error) {
        console.error("Error procesando el webhook de n8n:", error.message);
        res.status(500).json(new CodError(500, "Error interno procesando webhook de n8n", error.message));
    }
});

module.exports = router;
