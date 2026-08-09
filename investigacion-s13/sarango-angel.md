# Investigación Individual — Semana 13

**Nombre completo:** Ángel Sarango
**Proyecto:** Humedad del Suelo (Sistema de Riego Inteligente — repositorio `SistemaIOT`)

> Nota metodológica: los fragmentos de código citados abajo pertenecen al firmware y al backend reales del grupo (carpeta `esp32_micropython/` y archivos `app.js`, `config/mqtt.js`, `controllers/telemetryController.js`, `routes/webhook.js`). El análisis, las conclusiones y la propuesta de reescritura son de mi autoría individual, elaborados sin coordinar la respuesta con mis compañeros de equipo.

---

## 1. ESP32 vs Raspberry Pi

El pipeline de Humedad del Suelo, tal como está descrito en `src/data/proyecto.js` del repositorio de la landing page y confirmado en el firmware real, no necesita en ningún punto actual un procesamiento más pesado que leer un sensor capacitivo, empaquetar un JSON y publicarlo por MQTT. La tarea del ESP32 en `main_node_sp1.py` se reduce a esto:

```python
async def calcular_porcentaje_humedad(adc_pin):
    lectura_cruda = 0
    for _ in range(5):
        lectura_cruda += adc_pin.read()
        await asyncio.sleep_ms(10)
    adc_actual = int(lectura_cruda / 5)
    ...
```

Cinco lecturas de un ADC de 12 bits, un promedio, una regla de tres y un `ujson.dumps()`. Según el *ESP32 Series Datasheet v5.3* de Espressif, el chip trae **520 KB de SRAM interna** y un procesador Xtensa LX6 de doble núcleo a 240 MHz — órdenes de magnitud más de lo que este cálculo necesita, que cabe cómodamente en unos pocos cientos de bytes de variables. Además, el mismo datasheet lista explícitamente **"Smart Agriculture"** y **"Generic Low-power IoT Sensor Hubs"** dentro de la sección "Applications" como casos de uso previstos para el chip, y documenta un consumo de **10 µA en modo Deep-sleep**, un régimen que el ESP32 puede alternar con los ciclos de publicación de 60 segundos que usa `task_telemetry()`.

La Raspberry Pi 4 Model B, en cambio, según la ficha técnica oficial de raspberrypi.com, requiere entre 1 y 8 GB de RAM LPDDR4, un procesador quad-core Cortex-A72 a 1.8 GHz, y una fuente de alimentación de 5V/3A por USB-C — un presupuesto de energía y de costo pensado para correr un sistema operativo Linux completo, no para leer un ADC cada minuto. Aplicando la tabla de criterios (RAM necesaria, consumo energético, costo por nodo) al caso real del proyecto: la carga de trabajo del nodo (ADC + JSON + MQTT + relevo ESP-NOW hacia la electroválvula) es órdenes de magnitud menor que la capacidad mínima de una Raspberry Pi, mientras que el consumo en reposo del ESP32 es literalmente seis órdenes de magnitud menor (µA vs. Watts) — un factor crítico porque el nodo se alimenta con powerbanks, según el bloque "Resource" del mismo `proyecto.js`. Poner una Raspberry Pi ahí no añadiría capacidad útil; solo multiplicaría el consumo y el costo por nodo sin necesidad.

Donde sí cambiaría el argumento es exactamente en el escenario que plantea la consigna: la decisión de riego. Hoy esa decisión **no se toma en el ESP32 ni en una Raspberry Pi local** — se delega a n8n en la nube. Esto se ve directamente en `routes/webhook.js`, donde el backend recibe la decisión ya calculada:

```javascript
const decisionIA = data.decision;
if (decisionIA !== undefined) {
    const decisionStr = String(decisionIA).toUpperCase();
    if (decisionStr.includes("ABRIR") || decisionStr === "1" || decisionStr === "TRUE") {
        comandoFinal = 1;
    } ...
```

y se confirma en `proyecto.js`: *"Arquitectura IoT: Nivel 3 — Decisión delegada a la nube"*. Si el equipo quisiera que el riego siguiera funcionando aunque el enlace a internet del campo se caiga (un riesgo real para un nodo remoto, como se discute en el tema 3), tendría sentido mover ese modelo de predicción de una nube externa a un Raspberry Pi local en la finca: correr ahí un modelo ligero entrenado con el histórico de Firestore, con acceso a suficiente RAM para cargar los pesos del modelo y un runtime de Python completo (algo que MicroPython y 520 KB de SRAM no pueden ofrecer). Ese es precisamente el escenario de "predicción de riego con un modelo de IA" que menciona la consigna, y es la única razón técnica real, dentro de este proyecto, para justificar el salto de un ESP32 a una Raspberry Pi.

**Fuente primaria:** Espressif Systems, *ESP32 Series Datasheet, Version 5.3*, sección "Applications" y "Power Management" — https://documentation.espressif.com/esp32_datasheet_en.pdf
**Fuente primaria adicional:** Raspberry Pi Ltd, *Raspberry Pi 4 Model B — Especificaciones técnicas* — https://www.raspberrypi.com/products/raspberry-pi-4-model-b/specifications/

---

## 2. Concurrencia con uasyncio

Este es el tema donde el firmware del grupo muestra, literalmente, las dos versiones de la misma historia: una reescrita ya con `uasyncio` y otra que todavía depende de `time.sleep()` bloqueante. Encontré ambas conviviendo en `esp32_micropython/`.

La versión síncrona, `demostracion.py`, tiene un bucle principal que hace *todo* en serie — revisar MQTT, revisar ESP-NOW, calcular humedad, publicar telemetría y hacer ping — detrás de un único `time.sleep(0.5)`:

```python
while True:
    wdt.feed()
    try:
        if client:
            client.check_msg()
        host, msg = e.recv(0)
        ...
        if time.time() - ultima_lectura > 10:
            porcentaje_h = calcular_porcentaje_humedad(adc_humedad)
            ...
        if time.time() - ultimo_ping > 30:
            if client:
                client.ping()
            ultimo_ping = time.time()
        time.sleep(0.5)
    except OSError as error:
        conectar_wifi_backoff()
```

El problema no es tanto el `time.sleep(0.5)` en sí (medio segundo es poco), sino lo que pasa dentro de `conectar_wifi_backoff()`, que este mismo archivo usa para reconectar cuando cae el WiFi:

```python
while time.time() - inicio < tiempo_espera:
    wdt.feed()
    time.sleep(0.5)
    if wlan.isconnected():
        ...
tiempo_espera = min(tiempo_espera * 2, max_espera)
```

Ese backoff exponencial crece hasta 32 segundos por intento, y **todo ese tiempo el ESP32 está bloqueado ahí adentro** — no puede llamar a `client.check_msg()`, así que no puede ver un comando MQTT entrante. Si en ese momento alguien manda `/close` desde Telegram (que viaja Telegram → n8n → `routes/webhook.js` → `mqttClient.publish` hacia el tópico `riego/comandos/esp32_principal_01`), ese comando llega al broker, pero el ESP32 no lo recogerá hasta que termine el ciclo de backoff completo. Es exactamente el comando remoto que se "podría perder" (o, más precisamente, quedar retenido peligrosamente) que pide la consigna: si la razón de cerrar la válvula era evitar un encharcamiento, ese retraso de hasta 32 segundos deja de ser cosmético.

La buena noticia es que el equipo ya resolvió este problema — pero en un archivo distinto, `main_node_sp1.py`, que **no tiene ni un solo `time.sleep()`** en su lógica de ejecución. Ahí la lectura del sensor, la escucha de comandos MQTT, la escucha de confirmaciones ESP-NOW y el ping de keepalive corren como tareas independientes:

```python
asyncio.create_task(task_mqtt_listen())
asyncio.create_task(task_espnow_listen())
asyncio.create_task(task_telemetry())
asyncio.create_task(task_mqtt_ping())
```

`task_mqtt_listen()` corre cada 0.2 s sin importar qué esté haciendo `task_telemetry()` (que espera con `await asyncio.sleep(60)`, no con `time.sleep(60)`), así que un comando de válvula se procesa casi de inmediato aunque el nodo esté a mitad de una lectura de humedad. Según la documentación oficial de MicroPython, `asyncio.sleep()` "is a coroutine" que permite que el *event loop* ejecute otras tareas mientras espera, mientras que `time.sleep()` es una llamada bloqueante que detiene toda la ejecución — que es exactamente la diferencia de comportamiento que observo entre estos dos archivos.

El hallazgo real, entonces, no es "falta migrar a uasyncio" — ya está hecho en `main_node_sp1.py` — sino que **la migración a async se llevó por delante el Watchdog Timer y el backoff exponencial** que sí existen en `demostracion.py` (`main_node_sp1.py` no importa `WDT` en absoluto). Mi propuesta sería fusionar ambos archivos: mantener las cuatro tareas asíncronas de `main_node_sp1.py` y añadir una quinta tarea dedicada solo a alimentar el watchdog y a reconectar con backoff sin bloquear las demás:

```python
async def task_watchdog(wdt):
    while True:
        wdt.feed()
        await asyncio.sleep(1)

async def conectar_wifi_backoff_async():
    tiempo_espera = 2
    while not wlan.isconnected():
        wlan.connect(WIFI_SSID, WIFI_PASSWORD)
        await asyncio.sleep(tiempo_espera)   # no bloquea las demás tareas
        tiempo_espera = min(tiempo_espera * 2, 32)
```

Con esto, incluso durante una reconexión de 32 segundos, `task_mqtt_listen()` seguiría corriendo tan pronto el socket vuelva a estar disponible, en vez de quedar congelada detrás del mismo `while` que bloquea todo lo demás.

**Fuente primaria:** MicroPython Documentation, *"asyncio — asynchronous I/O scheduler"* — https://docs.micropython.org/en/latest/library/asyncio.html

---

## 3. Observabilidad

El caso planteado (un nodo a 30 km, sin datos nuevos en el dashboard durante dos horas) obliga a decidir entre dos hipótesis muy distintas: *"el nodo sigue vivo pero algo en el camino perdió el dato"* o *"el nodo dejó de funcionar"*. La razón por la que hay que investigar primero cuál de las dos preguntas responder — y no simplemente revisar el ESP32 físicamente — es que el pipeline real de este proyecto tiene **siete saltos** entre el sensor y el dashboard, y cada uno puede fallar de forma silenciosa sin que el ESP32 se entere.

Reconstruí la cadena completa a partir del código del backend:

1. ESP32 lee el ADC y publica en `riego/humedad/{node_id}` vía MQTT/TLS, QoS 1 (`main_node_sp1.py`, `task_telemetry()`).
2. El broker HiveMQ Cloud recibe el mensaje.
3. El backend Node.js está suscrito (`config/mqtt.js`, `client.subscribe('riego/humedad/+', ...)`) y dispara el evento `message`, enrutado en `app.js`:

```javascript
mqttClient.on('message', function(topic, message) {
  if (topic.startsWith('riego/humedad/')) {
    registrarTelemetria(topic, message);
  } ...
```

4. `registrarTelemetria()` (en `controllers/telemetryController.js`) guarda el dato en Firestore **y luego** hace `axios.post` hacia el webhook de n8n.
5. n8n evalúa la decisión de riego (posiblemente con un modelo de IA) y responde por HTTP a `routes/webhook.js` (`/api/webhook/n8n`).
6. El backend publica el comando de vuelta en `riego/comandos/{node_id}`.
7. El ESP32 lo recibe por `mqtt_callback()` y lo reenvía por ESP-NOW al nodo de la electroválvula, que confirma con "OK".

Aquí está el detalle que más me importa como hallazgo propio: en `telemetryController.js`, el `await db.collection('history').add(...)` ocurre **antes** que el `await axios.post(process.env.N8N_WEBHOOK_URL, ...)`, y ambos están envueltos en un único `try/catch` genérico que solo hace `console.error`. Eso significa que si el dashboard lee de Firestore, un silencio de dos horas ahí **descarta automáticamente** una falla de n8n o del webhook (el dato ya se guardó antes de llegar a esa línea) y apunta hacia algo anterior: el ESP32 no publicó, el broker no lo entregó, o el backend Node.js no está corriendo o no está suscrito. Sin poder ver esto en el código, alguien perdería tiempo depurando n8n cuando el problema está tres saltos antes.

Con trazas de extremo a extremo al estilo OpenTelemetry, la pregunta que le haría al sistema para descartar cada punto no sería "¿está vivo el ESP32?" sino: **¿hasta qué span llegó el último trace_id generado, y dónde se detiene la cadena?** Según la documentación oficial de OpenTelemetry, un *trace* "represents the path of a request through your application" y cada *span* dentro de él tiene un `trace_id` compartido que permite correlacionar operaciones "regardless of where Spans are generated" — es decir, aunque ocurran en el ESP32, en el broker MQTT y en el backend Node.js como sistemas completamente distintos. Hoy este proyecto no tiene eso: cada salto solo deja un `console.log` local (`[DEBUG BACKEND]`, `[SP1 DEBUG]`), sin ningún identificador que los conecte entre sí — reconstruir la cadena, como acabo de hacer yo a mano leyendo cuatro archivos distintos, es exactamente el trabajo que una traza distribuida automatizaría.

En la práctica, instrumentaría así: un `trace_id` generado en el ESP32 e incluido dentro del JSON de telemetría (ya que MQTT no propaga contexto de trazas de forma nativa como sí lo hace HTTP con `traceparent`, así que hay que inyectarlo manualmente en el payload, tal como recomiendan las convenciones semánticas de mensajería de OpenTelemetry). Luego, para descartar cada punto, la pregunta concreta sería:

- **¿Existe un span de "MQTT publish" con ese trace_id?** Si no, el problema está en el ESP32 o en su conexión WiFi (nodo "muerto" o desconectado).
- **¿Existe un span de "MQTT broker delivery"?** Si el publish existe pero este no, el problema es de red/broker entre el nodo y HiveMQ (dato perdido en el camino).
- **¿Existe un span de "backend ingestion" (`registrarTelemetria`)?** Si no, el backend Node.js está caído o la suscripción MQTT falló silenciosamente.
- **¿Existe un span de "Firestore write" cerrado con éxito?** Si sí, el dato llegó completo y el problema real está en el dashboard/frontend, no en el pipeline de datos.

Esa secuencia de preguntas es la que en dos minutos le diría a alguien si vale la pena manejar 30 km hasta el nodo, o si el problema está sentado en un servidor.

**Fuente primaria:** OpenTelemetry Authors, *"Traces"* — Concepts, OpenTelemetry Documentation — https://opentelemetry.io/docs/concepts/signals/traces/
