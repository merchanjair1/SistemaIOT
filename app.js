var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
require('dotenv').config();

var mqttClient = require('./config/mqtt');
var { registrarTelemetria, registrarConfirmacion } = require('./controllers/telemetryController');
const { CodError } = require('./models/response');
var app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'jade');

app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

mqttClient.on('message', function(topic, message) {
  console.log(`\n==========================================`);
  console.log(`[DEBUG BACKEND] Mensaje MQTT crudo recibido en tópico: ${topic}`);
  
  if (topic.startsWith('riego/humedad/')) {
    console.log(`[DEBUG BACKEND] -> Redirigiendo a registro de telemetría...`);
    registrarTelemetria(topic, message);
  } else if (topic.startsWith('riego/confirmacion/')) {
    console.log(`[DEBUG BACKEND] -> Redirigiendo a registro de confirmación de válvula...`);
    registrarConfirmacion(topic, message);
  } else if (topic.startsWith('riego/comandos/')) {
    console.log(`[DEBUG BACKEND] -> Este tópico es un comando enviado hacia el SP1. El backend solo lo ve como eco.`);
  } else {
    console.log(`[DEBUG BACKEND] -> Tópico desconocido. Ignorando.`);
  }
});

// Importar y montar rutas de webhooks (ej. para n8n)
var webhookRouter = require('./routes/webhook');
app.use('/api/webhook', webhookRouter);

app.use(function(req, res, next) {
  res.status(404).json(
    new CodError(404, "Endpoint Inexistente (Not Found)", `La ruta HTTP '${req.originalUrl}' no se encuentra registrada en este backend.`)
  );
});

app.use(function(err, req, res, next) {
  const status = err.status || 500;
  
  res.status(status).json(
    new CodError(status, "Falla crítica interna en el backend de control", err.message)
  );
});

module.exports = app;