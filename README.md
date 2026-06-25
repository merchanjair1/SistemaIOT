# 🌿 Sistema de Riego Inteligente (IoT + IA + Telegram)

Este proyecto es el backend de un **Sistema de Riego Automatizado** que integra simulación de hardware IoT (ESP32), mensajería MQTT, almacenamiento en la nube con Firebase Firestore, y un flujo de trabajo inteligente mediante **n8n**, **Google Gemini (IA)** y notificaciones por **Telegram**.

---

## 🛠️ Tecnologías y Arquitectura

- **Node.js y Express**: Motor del backend para procesar datos y exponer (si se requiere) endpoints.
- **MQTT (HiveMQ Cloud)**: Protocolo de mensajería ligero usado para recibir telemetría de los sensores IoT.
- **Firebase Firestore**: Base de datos NoSQL donde se guarda el historial de lecturas de los sensores.
- **n8n**: Plataforma de automatización de flujos de trabajo (Workflow).
- **Google Gemini (IA)**: Modelo de lenguaje que toma decisiones avanzadas basadas en los datos del sensor.
- **Telegram Bot API**: Utilizado para notificar al usuario sobre las decisiones tomadas y el estado del cultivo.

---

## 🔄 Flujo del Sistema de Riego (Paso a Paso)

El flujo de los datos desde que son leídos hasta que el usuario es notificado funciona de la siguiente manera:

### 1. Simulación del Sensor IoT (ESP32)
El script `simulate_esp32.js` actúa como nuestro dispositivo IoT en campo.
- Cada 5 minutos, genera lecturas aleatorias de **dos sensores de humedad del suelo (N1 y N2)** y el voltaje de la **batería**.
- Empaqueta estos datos en un JSON y los publica (envía) a un broker MQTT (HiveMQ) bajo el tópico: `riego/humedad/esp32_simulado_01`.

### 2. Recepción y Procesamiento Local (Backend Node.js)
El backend (`app.js` y `telemetryController.js`) está constantemente escuchando los mensajes MQTT de los sensores. Al llegar un mensaje:
- **Promedio:** Calcula el promedio de humedad entre el Sensor N1 y N2.
- **Reglas Locales de Seguridad:**
  - Si la humedad promedio es **menor al 30%** durante 2 lecturas consecutivas, abre la válvula automáticamente para evitar sequedad crítica.
  - Si la humedad promedio es **mayor al 70%** (saturación de agua), cierra la válvula inmediatamente.
- **Almacenamiento:** Guarda toda la lectura en una colección llamada `history` en **Firebase Firestore**.
- **Envío a n8n:** Reenvía el paquete de datos mediante una petición HTTP POST hacia un **Webhook de n8n** para un análisis más profundo.

### 3. Análisis Inteligente y Notificación (Flujo en n8n)
El archivo `Sistema de Riego con IA + Telegram.json` contiene el flujo que se ejecuta en n8n:
1. **Webhook:** Recibe los datos del backend.
2. **Agente IA (Google Gemini):** Un modelo de IA analiza los datos (humedad, batería, etc.) bajo reglas agronómicas estrictas (ej. si la batería es <10%, cierra la válvula por seguridad; si la humedad está entre 35-50% y hace calor, abre la válvula con urgencia media).
3. **Parseo de Datos:** Se formatea la respuesta de la IA (Decisión: ABRIR/CERRAR, Urgencia, y Razón).
4. **Notificación por Telegram:** Se envía un mensaje formateado (con emojis y detalles del sensor) a un Bot de Telegram para que el agricultor/usuario esté al tanto de las acciones tomadas por la IA.
5. **Respuesta HTTP:** Devuelve un status `ok` de regreso al backend.

---

## 🚀 Cómo Ejecutar el Proyecto Localmente

### Requisitos Previos
1. Tener instalado [Node.js](https://nodejs.org/).
2. Configurar el archivo `.env` en la raíz del proyecto con las siguientes variables:
   ```env
   # Configuración MQTT (HiveMQ)
   MQTT_HOST=tu_host_mqtt
   MQTT_PORT=8883
   MQTT_USER=tu_usuario
   MQTT_PASSWORD=tu_password

   # Configuración de Firebase
   FIREBASE_PROJECT_ID=tu_project_id
   FIREBASE_PRIVATE_KEY="tu_private_key"
   FIREBASE_CLIENT_EMAIL=tu_client_email

   # Configuración n8n
   N8N_WEBHOOK_URL=tu_url_del_webhook_de_n8n
   ```

### Pasos de Instalación y Ejecución

1. **Instalar dependencias:**
   Abre una terminal en la carpeta del proyecto y ejecuta:
   ```bash
   npm install
   ```

2. **Iniciar el Backend (Procesador MQTT y Web):**
   En una terminal ejecuta:
   ```bash
   npm start
   ```
   *(El backend se conectará a Firebase, a MQTT y se quedará a la espera de datos).*

3. **Iniciar la simulación del ESP32:**
   Abre una **segunda terminal** en la misma carpeta y ejecuta:
   ```bash
   node simulate_esp32.js
   ```
   *(Esto comenzará a generar datos falsos de humedad cada 5 minutos y los enviará al backend).*

---

## 📂 Estructura Principal del Proyecto

- `simulate_esp32.js`: Script de simulación del hardware IoT.
- `app.js`: Configuración principal de la aplicación Express y listener MQTT.
- `bin/www`: Punto de entrada que arranca el servidor web.
- `controllers/telemetryController.js`: Contiene la lógica de evaluación de humedad, guardado en Firebase y llamada a n8n.
- `config/mqtt.js`: Configuración y conexión al cliente MQTT.
- `config/fireConect.js`: Conexión a la base de datos Firestore.
- `Sistema de Riego con IA + Telegram.json`: Workflow exportado de n8n, listo para ser importado en tu instancia de n8n.
