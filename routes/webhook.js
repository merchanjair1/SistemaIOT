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
        
        const nodeId = data.node_id || 'esp32_simulado_01';
        let estadoValvula = data.estado_valvula;
        
        if (estadoValvula === undefined) {
             estadoValvula = data.Estado_Valvula !== undefined ? data.Estado_Valvula : data.valvula;
        }

        if (estadoValvula !== undefined) {
            const comandoValvula = (estadoValvula === 1 || estadoValvula === "1" || estadoValvula === true) ? 1 : 0;
            
            const topicComando = `riego/comandos/${nodeId}`;
            const payloadMqtt = JSON.stringify({
                comando: "VALVULA",
                estado: comandoValvula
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
