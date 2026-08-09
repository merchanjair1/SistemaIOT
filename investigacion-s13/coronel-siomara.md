# Investigación individual - Semana 13

**Nombre:** Desireé Siomara Coronel González  
**Proyecto:** Sistema de Riego Automatizado IoT para Control de Humedad del Suelo

## 1. ESP32 vs Raspberry Pi

Para el funcionamiento actual del proyecto considero que el ESP32 es suficiente ya que las principales tareas consisten en obtener la lectura del sensor capacitivo de humedad y controlar la electroválvula según las condiciones establecidas de modo que no se requiere la capacidad de procesamiento que ofrece una Raspberry Pi, además el ESP32 dispone de entradas analógicas que permiten trabajar directamente con la señal del sensor y su consumo energético es menor, por ende resulta más apropiado para un nodo IoT que debe permanecer funcionando durante largos periodos.

| Criterio | ESP32 | Raspberry Pi | Elección |
| --- | --- | --- | --- |
| Memoria | Limitada, pero suficiente | Mayor capacidad | ESP32 |
| Consumo | Bajo | Mayor | ESP32 |
| Lectura analógica | ADC integrado | Requiere componente externo | ESP32 |
| Procesamiento | Adecuado para sensores y control | Adecuado para tareas más exigentes | ESP32 |
| Costo | Menor | Mayor | ESP32 |

En una futura ampliación sí sería útil incorporar una Raspberry Pi, por ejemplo si se implementara un modelo de IA que utilice datos históricos de humedad y otras variables para predecir cuándo se debe realizar el riego ya que este tipo de procesamiento demandaría mayores recursos, de manera que el ESP32 podría continuar obteniendo las mediciones mientras la Raspberry Pi se encarga del análisis más complejo.

---

## 2. Concurrencia con uasyncio

Al revisar el firmware actual del proyecto comprobé que la lectura del sensor y la recepción de comandos ya se encuentran separadas mediante tareas asíncronas, ya que en `main_node_sp1.py` se utiliza `asyncio.create_task()` para ejecutar de manera independiente la escucha de MQTT, la recepción mediante ESP-NOW, el envío de telemetría y el mantenimiento de la conexión, de modo que el ESP32 puede continuar atendiendo otras actividades mientras una tarea se encuentra en espera.

Un fragmento del firmware actual donde se observa esta separación es el siguiente:

```python
asyncio.create_task(task_mqtt_listen())
asyncio.create_task(task_espnow_listen())
asyncio.create_task(task_telemetry())
asyncio.create_task(task_mqtt_ping())

while True:
    await asyncio.sleep(10)
```

Además, la tarea encargada de revisar los mensajes MQTT utiliza una espera no bloqueante de manera que puede comprobar periódicamente si existe un nuevo comando para la electroválvula:

```python
async def task_mqtt_listen():
    while True:
        try:
            client.check_msg()
        except Exception:
            pass

        await asyncio.sleep(0.2)
```

Por otro lado, el nodo secundario `valve_node_sp2.py` también utiliza `uasyncio` ya que recibe las órdenes mediante `recv(0)` y realiza una espera con `await asyncio.sleep(0.1)`, por ende en el firmware actual no encontré un `time.sleep()` bloqueante dentro de los ciclos principales que sea necesario reemplazar, de manera que comandos como `ABRIR` o `CERRAR` pueden ser atendidos mientras el nodo continúa ejecutando las demás tareas del sistema.

## 3. Observabilidad

Si el nodo se encuentra a 30 km y durante dos horas no aparecen nuevas mediciones en el dashboard, primero intentaría responder “¿el nodo sigue vivo?” ya que conocer si el ESP32 continúa generando y enviando información permite separar un problema del dispositivo de uno relacionado con la comunicación, sin embargo comprobar únicamente el ESP32 no sería suficiente porque una lectura pasa por diferentes componentes antes de llegar al usuario de modo que el dato podría haberse generado correctamente y perderse posteriormente en la red, el broker MQTT, el backend o antes de visualizarse en el dashboard

Por esta razón utilizaría una traza de extremo a extremo asociada a cada medición de manera que se pueda seguir el recorrido ESP32 → red → MQTT → backend → dashboard, además mediante un identificador de traza y diferentes spans sería posible conocer hasta qué etapa llegó la información y cuánto tiempo tomó cada operación, por ende la observabilidad permitiría distinguir si realmente dejó de funcionar el nodo o si los datos se interrumpieron en otro punto del sistema sin necesidad de revisar únicamente el dispositivo en campo

---

### Nota de autor sobre el uso de IA

Para desarrollar esta investigación utilicé inteligencia artificial como apoyo para comprender mejor los conceptos de concurrencia, selección de hardware y observabilidad, sin embargo no tomé sus respuestas como única fuente ya que revisé la información con documentación oficial antes de incorporarla al análisis de manera que para la comparación del ESP32 consulté información técnica de Espressif y confirmó que el microcontrolador dispone de los recursos necesarios para trabajar con las entradas utilizadas por el proyecto, además para la propuesta de concurrencia verifiqué en la documentación de MicroPython el funcionamiento de asyncio, create_task, sleep y gather, por otro lado consulté la documentación oficial de OpenTelemetry para comprobar cómo las trazas y los spans permiten seguir operaciones entre distintos componentes, por ende la IA fue utilizada principalmente para orientar y organizar el análisis mientras que las afirmaciones técnicas fueron contrastadas con fuentes primarias.
---

## Fuentes Primarias

- Espressif Systems, ESP32 Series Datasheet.  
  https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf
- MicroPython, asyncio — asynchronous I/O scheduler.  
  https://docs.micropython.org/en/latest/library/asyncio.html
- OpenTelemetry, Traces. (2026, January 14).
  https://opentelemetry.io/docs/concepts/signals/traces/
