- **Nombre:** Jair Alejandro Merchán Cambizaca
- **Nombre del proyecto:** Sistema de Riego Automatizado IoT para Control de Humedad del Suelo

---

### 1. ESP32 vs. Raspberry Pi

Para el desarrollo actual del Sistema de Riego Automatizado, la elección del microcontrolador ESP32 frente a una computadora monoplaca como la Raspberry Pi se justifica ampliamente en términos de costo, eficiencia energética y requisitos de hardware. El sensor de humedad capacitivo v1.2 entrega una señal analógica que el ESP32 puede leer nativamente mediante sus conversores analógico-digital (ADC) incorporados. Por el contrario, la Raspberry Pi carece de pines ADC nativos, lo que obligaría a incorporar hardware adicional (como un ADS1115) encareciendo y complejizando innecesariamente el circuito. Asimismo, el control de la electroválvula de 12V mediante un módulo relé exige tiempos de respuesta rápidos y operaciones en tiempo real para las cuales un sistema operativo de propósito general (como Raspberry Pi OS) puede introducir latencias indeseadas, mientras que el firmware de MicroPython en un ESP32 garantiza una ejecución directa y sin interrupciones (Espressif Systems, 2024).

| Criterio Técnico | ESP32 | Raspberry Pi | Veredicto para el Sistema Actual |
| --- | --- | --- | --- |
| **Entradas Analógicas (ADC)** | Nativas (ej. ADC1 en GPIO34) | Inexistentes (requiere hardware externo) | **ESP32** (Lectura directa del sensor) |
| **Consumo Energético** | Muy bajo (ideal para baterías/solares) | Alto (requiere fuente dedicada > 2A) | **ESP32** (Eficiencia en despliegue) |
| **Sistema Operativo** | No requiere (RTOS/MicroPython baremetal)| Completo (Linux), sujeto a corrupción SD | **ESP32** (Mayor fiabilidad en campo) |
| **Costo** | ~$4 USD | > $35 USD | **ESP32** (Escalabilidad económica) |

Sin embargo, existe un escenario futuro donde migrar o incorporar una Raspberry Pi como pasarela (gateway) o nodo Edge (Edge Computing) sería imperativo. Si el sistema evoluciona para integrar predicción avanzada de riego utilizando modelos de Inteligencia Artificial (IA) o Deep Learning ejecutados localmente para inferir la evapotranspiración basada en series temporales complejas de datos meteorológicos locales, el ESP32 resultaría insuficiente. Estos modelos predictivos típicamente requieren entornos de ejecución pesados (como TensorFlow Lite avanzado, PyTorch o scikit-learn) y sobrepasan drásticamente los 520 KB de SRAM disponibles en el ESP32. En ese contexto, la Raspberry Pi actuaría como un orquestador que concentra los datos de múltiples nodos ESP32, ejecuta el modelo de IA localmente para evitar latencias o dependencias de la nube, y toma decisiones de riego predictivas de alto nivel.

### 2. Concurrencia con uasyncio

Tras la revisión del firmware del nodo principal (`main_node_sp1.py`) y del nodo secundario de la válvula (`valve_node_sp2.py`), se constató que el código original empleaba retardos sincrónicos y bloqueantes mediante funciones como `time.sleep_ms(10)` y `time.sleep(0.5)`. En este estado, el microcontrolador quedaba congelado sin procesar otros eventos del sistema mientras esperaba que transcurriera el tiempo establecido. En un entorno IoT crítico, si el procesador está bloqueado en el sleep y llega un comando crítico MQTT como `APAGAR_ELECTROVALVULA` o `STOP_EMERGENCY`, el cliente MQTT no puede procesar la cola de red de forma inmediata y el comando podría perderse, descartarse por timeout, o ejecutarse con un retraso inaceptable, provocando desperdicio de agua o daños por inundación.

El fragmento de código **INCORRECTO / anterior** se veía de la siguiente manera:
```python
    while True:
        time.sleep(0.5)
        client.check_msg()
```

Para solventar esta problemática, se reescribió la arquitectura del firmware implementando el módulo `uasyncio` (MicroPython v1.22) (MicroPython Documentation, 2024). Ahora, las tareas de lectura de sensores, escucha de comandos MQTT, recepción de ESP-NOW y envío de telemetría se ejecutan de manera concurrente mediante `asyncio.create_task()`. Esto permite que mientras una tarea espera, el procesador ceda el control (yield) a otras tareas que requieran atención inmediata, garantizando que el sistema sea reactivo a comandos de emergencia.

El fragmento de código **CORRECTO / actualizado** se implementó así:
```python
async def task_mqtt_listen():
    while True:
        try:
            client.check_msg()
        except Exception:
            pass
        await asyncio.sleep(0.2)

async def main():
    asyncio.create_task(task_mqtt_listen())
    asyncio.create_task(task_espnow_listen())
    asyncio.create_task(task_telemetry())
    
    while True:
        await asyncio.sleep(10)

if __name__ == "__main__":
    asyncio.run(main())
```

### 3. Observabilidad

En un escenario de despliegue donde el nodo de riego está ubicado a 30 km de distancia y se detecta una ausencia de datos en el dashboard durante 2 horas, la primera pregunta diagnóstica debe ser "¿El dato se perdió en el camino?" en lugar de asumir inmediatamente que el nodo "está muerto". Viajar 30 km representa un alto costo operativo (OpEx) en términos de tiempo, combustible y personal. Es altamente probable que el hardware esté funcionando correctamente pero exista un fallo en la cadena de comunicación, como una caída del broker MQTT, problemas de enrutamiento en la red celular/Wi-Fi, o bloqueos en la base de datos de ingesta. Desplazarse sin un diagnóstico previo podría resultar en un viaje inútil si el problema radica en la nube y no en el campo.

Por esta razón, un diagnóstico moderno exige la implementación de trazas distribuidas de extremo a extremo (End-to-End Tracing). Revisar únicamente los logs locales del ESP32 no resuelve el problema porque el dato atraviesa múltiples saltos: Sensor -> ESP32 -> Red -> Broker MQTT -> Ingesta -> Base de Datos -> Dashboard. Al inyectar un identificador único global (TraceID) desde el momento en que el ESP32 genera la lectura, y propagarlo (por ejemplo, mediante el estándar de contexto W3C) a cada componente de la arquitectura (SpanID), es posible visualizar exactamente en qué microservicio o nodo de red se estancó o descartó el paquete de telemetría, permitiendo aislar el fallo sin desplazamientos físicos (OpenTelemetry, 2024).

---

### Nota de Autor sobre el uso de IA

En la elaboración del informe y la reestructuración del código del proyecto, se utilizó Gemini para analizar exhaustivamente el código base tras la inspección inicial, la IA permitió identificar los cuellos de botella generados por retardos bloqueantes en el flujo principal y facilitó la refactorización del codigo 

---

### Referencias Bibliográficas

- Espressif Systems. (2024). *ESP32 Series Datasheet*. Recuperado de https://www.espressif.com/
- MicroPython Documentation. (2024). *uasyncio — asynchronous I/O scheduler*. Recuperado de https://docs.micropython.org/en/latest/library/uasyncio.html
- OpenTelemetry. (2024). *What is OpenTelemetry? Tracing and Context Propagation*. Recuperado de https://opentelemetry.io/docs/

---

