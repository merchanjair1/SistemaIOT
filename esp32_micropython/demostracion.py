import espnow
from machine import ADC, WDT, Pin
import machine
import network
import time
import ujson
from umqtt.simple import MQTTClient

# --- Configuración WiFi y MQTT ---
NODE_ID = "esp32_principal_01"
WIFI_SSID = "Jair"
WIFI_PASSWORD = "1234jair"
MQTT_CLIENT_ID = NODE_ID
MQTT_HOST = "c0fad480b0c345949f07c2ea3aab5e68.s1.eu.hivemq.cloud"
MQTT_PORT = 8883
MQTT_USER = "jair2003"
MQTT_PASSWORD = "jAMC2003@"

TOPIC_TELEMETRIA = b"riego/humedad/" + NODE_ID.encode("utf-8")
TOPIC_COMANDOS = b"riego/comandos/" + NODE_ID.encode("utf-8")
TOPIC_CONFIRMACION = b"riego/confirmacion/" + NODE_ID.encode("utf-8")

# --- Configuración ESP-NOW ---
MAC_ESP32_SECUNDARIO = b"\x08\xd1\xf9\xe7\x5c\x68"

# --- Configuración de Sensores (ADC) ---
adc_humedad = ADC(Pin(35), atten=ADC.ATTN_11DB)
ADC_DRY = 4095
ADC_WET = 2200
UMBRAL_ALTO = 4095
UMBRAL_BAJO = 200

# --- Inicialización de Hardware y Red ---
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
e = espnow.ESPNow()

# --- INICIALIZACIÓN WATCHDOG TIMER ---
# Configurado a 8000 ms (8 segundos). Si el código se bloquea, el ESP32 se reinicia.
wdt = WDT(timeout=8000)
print("[WDT] Watchdog Timer inicializado correctamente (Timeout: 8s).")


def registrar_reset():
    try:
        with open("reset_log.txt", "a") as f:
            f.write(
                str(time.time())
                + " causa reset: "
                + str(machine.reset_cause())
                + "\n"
            )
    except Exception as err:
        print("No se pudo escribir reset_log.txt:", err)


def conectar_wifi_backoff():
    """Conecta a la red WiFi implementando Backoff Exponencial y reseteo seguro de interfaz."""
    if wlan.isconnected():
        return True

    print("\n[WiFi] Iniciando secuencia de conexión / reconexión...")

    # Reinicio preventivo de la interfaz para evitar 'Wifi Internal State Error'
    try:
        e.active(False)  # Desactivar ESP-NOW temporalmente
        wlan.disconnect()
        wlan.active(False)
        time.sleep_ms(200)
        wlan.active(True)
    except Exception:
        pass

    intentos = 0
    tiempo_espera = 2  # Tiempo inicial de espera en segundos
    max_espera = 32  # Límite máximo de retardo entre reintentos

    while not wlan.isconnected():
        intentos += 1
        print(
            f"[WiFi Backoff] Intento #{intentos} - Conectando a '{WIFI_SSID}'. Reintento en {tiempo_espera}s..."
        )

        try:
            wlan.connect(WIFI_SSID, WIFI_PASSWORD)
        except OSError as err:
            print(f"[WiFi AVISO] Reiniciando driver por estado interno: {err}")
            wlan.active(False)
            time.sleep_ms(100)
            wlan.active(True)

        # Espera activa refrescando el WDT para evitar un reset por tiempo excesivo
        inicio = time.time()
        while time.time() - inicio < tiempo_espera:
            wdt.feed()  # Refrescar perro guardián
            time.sleep(0.5)

            if wlan.isconnected():
                print(
                    f"[WiFi] ¡Conexión exitosa! IP asignada: {wlan.ifconfig()[0]}\n"
                )
                e.active(True)
                try:
                    e.add_peer(MAC_ESP32_SECUNDARIO)
                except OSError:
                    pass
                return True

        # Duplicar el tiempo de espera para el próximo intento (Backoff Exponencial)
        tiempo_espera = min(tiempo_espera * 2, max_espera)

    return False


def mqtt_callback(topic, msg):
    print("\n==========================================")
    print("[SP1 DEBUG] Mensaje MQTT recibido en el tema:", topic)
    try:
        payload = ujson.loads(msg)
        print("[SP1 DEBUG] Payload decodificado:", payload)
        if payload.get("comando") == "VALVULA":
            estado = payload.get("estado")
            print(
                f"[SP1 DEBUG] Comando VÁLVULA detectado. Estado solicitado: {estado}"
            )
            try:
                if estado == 1:
                    print(
                        "[SP1 DEBUG] -> Enviando instrucción 'ABRIR' por ESP-NOW a SP2..."
                    )
                    exito = e.send(MAC_ESP32_SECUNDARIO, b"ABRIR")
                    print("[SP1 DEBUG] -> Resultado ESP-NOW (ABRIR):", exito)
                elif estado == 0:
                    print(
                        "[SP1 DEBUG] -> Enviando instrucción 'CERRAR' por ESP-NOW a SP2..."
                    )
                    exito = e.send(MAC_ESP32_SECUNDARIO, b"CERRAR")
                    print("[SP1 DEBUG] -> Resultado ESP-NOW (CERRAR):", exito)
            except Exception as e_err:
                print(
                    "[SP1 AVISO] SP2 no disponible en ESP-NOW (Capturado para demo):",
                    e_err,
                )
        else:
            print(
                "[SP1 DEBUG] El mensaje no contenía un comando de VÁLVULA conocido."
            )
    except Exception as err:
        print("[SP1 ERROR] Error procesando el mensaje MQTT:", err)


def conectar_mqtt():
    wdt.feed()
    client = MQTTClient(
        client_id=MQTT_CLIENT_ID,
        server=MQTT_HOST,
        port=MQTT_PORT,
        user=MQTT_USER,
        password=MQTT_PASSWORD,
        keepalive=60,
        ssl=True,
        ssl_params={"server_hostname": MQTT_HOST},
    )
    client.set_callback(mqtt_callback)
    client.connect(clean_session=True)
    client.subscribe(TOPIC_COMANDOS)
    print("Conectado a MQTT exitosamente. Suscrito a:", TOPIC_COMANDOS)
    return client


def calcular_porcentaje_humedad(adc_pin):
    lectura_cruda = 0
    for _ in range(5):
        lectura_cruda += adc_pin.read()
        time.sleep_ms(10)
    adc_actual = int(lectura_cruda / 5)

    if adc_actual >= UMBRAL_ALTO:
        print(
            f"[AVISO] ADC: {adc_actual} -> Tierra completamente seca o sensor al aire."
        )
    elif adc_actual <= UMBRAL_BAJO:
        print(
            f"[ALERTA] ADC: {adc_actual} -> POSIBLE CORTOCIRCUITO EN EL SUELO"
        )

    rango_calibrado = ADC_DRY - ADC_WET
    if rango_calibrado == 0:
        return 0.0

    fraccion_voltaje = (adc_actual - ADC_WET) / rango_calibrado
    porcentaje_humedad = 100.0 * (1.0 - fraccion_voltaje)

    if porcentaje_humedad < 0:
        porcentaje_humedad = 0.0
    if porcentaje_humedad > 100:
        porcentaje_humedad = 100.0
    return porcentaje_humedad


def main():
    registrar_reset()

    if not conectar_wifi_backoff():
        print(
            "Fallo crítico: Imposible conectar a la red. El Watchdog reiniciará el dispositivo..."
        )
        while True:
            pass  # Forzar inactividad para activación del WDT

    client = None
    try:
        client = conectar_mqtt()
    except Exception as err:
        print("Fallo crítico conectando a MQTT:", err)

    ultima_lectura = time.time()
    ultimo_ping = time.time()

    print("\n--- MONITOREO CONTINUO ACTIVO (WDT PROTECTED) ---")

    while True:
        # 0. ALIMENTAR EL WATCHDOG TIMER
        wdt.feed()

        try:
            # 1. Escuchar comandos MQTT
            if client:
                client.check_msg()

            # 2. Escuchar confirmaciones por ESP-NOW
            host, msg = e.recv(0)
            if msg:
                mensaje_texto = msg.decode("utf-8").strip()
                print("ESP-NOW Recibido:", msg)
                print("Texto decodificado:", mensaje_texto)
                if "OK" in mensaje_texto:
                    try:
                        payload_conf = {
                            "node_id": NODE_ID,
                            "confirmacion": "OK_VALVULA_EJECUTADA",
                            "timestamp": time.time(),
                        }
                        payload_str = ujson.dumps(payload_conf)
                        if client:
                            client.publish(
                                TOPIC_CONFIRMACION,
                                payload_str.encode("utf-8"),
                                qos=1,
                            )
                            print(
                                "[MQTT] Confirmación de válvula enviada al backend."
                            )
                    except Exception as err:
                        print("Error publicando confirmación MQTT:", err)

            # 3. Enviar telemetría cada 10 segundos
            if time.time() - ultima_lectura > 10:
                porcentaje_h = calcular_porcentaje_humedad(adc_humedad)
                payload_dict = {
                    "node_id": NODE_ID,
                    "dispositivo": "ESP32_Fisico",
                    "Humedad_Suelo_N1": round(porcentaje_h, 1),
                    "Humedad_Suelo_N2": round(porcentaje_h, 1),
                    "Estado_Valvula": 0,
                    "timestamp": time.time(),
                }
                if client:
                    client.publish(
                        TOPIC_TELEMETRIA, ujson.dumps(payload_dict), qos=1
                    )
                    print(
                        f"[TELEMETRÍA] Humedad: {porcentaje_h:.1f}% -> Publicado en HiveMQ Cloud."
                    )
                ultima_lectura = time.time()

            # 4. Mantener viva la conexión MQTT (PING cada 30s)
            if time.time() - ultimo_ping > 30:
                if client:
                    client.ping()
                ultimo_ping = time.time()

            time.sleep(0.5)

        except OSError as error:
            print(
                "\n[ERROR] Pérdida de red o falla de socket detectada:", error
            )

            # 1. Reestablecer la conexión Wi-Fi con Backoff Exponencial
            conectar_wifi_backoff()

            # 2. Reconexión limpia de MQTT
            print("Reintentando sesión con el broker MQTT...")
            try:
                if client:
                    try:
                        client.disconnect()
                    except Exception:
                        pass
                client = conectar_mqtt()
            except Exception as err:
                print("Error al reconectar MQTT:", err)


if __name__ == "__main__":
    main()