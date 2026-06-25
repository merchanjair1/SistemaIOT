const express = require('express');
const router = express.Router();
const { CodOk, CodError } = require('../models/response');


router.post('/n8n', (req, res) => {
    try {
        const data = req.body;
        console.log("========================================");
        console.log("Datos recibidos desde n8n en el Webhook");
        console.log("Payload:", JSON.stringify(data, null, 2));
        console.log("========================================");
        
        res.status(200).json(new CodOk("Datos recibidos correctamente desde n8n", data));
    } catch (error) {
        console.error("Error procesando el webhook de n8n:", error.message);
        res.status(500).json(new CodError(500, "Error interno procesando webhook de n8n", error.message));
    }
});

module.exports = router;
