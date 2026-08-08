import network
import time
import ujson
from umqtt.simple import MQTTClient
import espnow
import machine
from machine import Pin, ADC
import asyncio

# --- Configuración WiFi y MQTT ---
NODE_ID = "esp32_principal_01"
WIFI_SSID = "CELERITY_DUARTE"
WIFI_PASSWORD = "JFKA2024JF"
MQTT_CLIENT_ID = NODE_ID
MQTT_HOST = "c0fad480b0c345949f07c2ea3aab5e68.s1.eu.hivemq.cloud"
MQTT_PORT = 8883
MQTT_USER = "jair2003"
MQTT_PASSWORD = "jAMC2003@"
TOPIC_TELEMETRIA = b"riego/humedad/" + NODE_ID.encode('utf-8')
TOPIC_COMANDOS = b"riego/comandos/" + NODE_ID.encode('utf-8')
TOPIC_CONFIRMACION = b"riego/confirmacion/" + NODE_ID.encode('utf-8')

# --- Configuración ESP-NOW ---
MAC_ESP32_SECUNDARIO = b'\x08\xd1\xf9\xe7\x5c\x68'

# --- Configuración de Sensores (ADC) ---
# Sensor de humedad conectado al Pin 34 (ADC1 para evitar conflictos con el Wi-Fi)
adc_humedad = ADC(Pin(34), atten=ADC.ATTN_11DB)
ADC_DRY = 4095
ADC_WET = 2200
UMBRAL_ALTO = 4095
UMBRAL_BAJO = 200

# Variables globales para cliente MQTT
client = None
e = None
wlan = None

def registrar_reset():
    try:
        with open('reset_log.txt', 'a') as f:
            f.write(str(time.time()) + " causa reset: " + str(machine.reset_cause()) + "\n")
    except Exception:
        pass

async def conectar_wifi():
    global wlan
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    if not wlan.isconnected():
        print("Conectando a la red Wi-Fi...")
        wlan.disconnect()
        if e: e.active(False)
        wlan.connect(WIFI_SSID, WIFI_PASSWORD)
        intentos = 0
        while not wlan.isconnected() and intentos < 30:
            await asyncio.sleep(0.5)
            intentos += 1
            
    if wlan.isconnected():
        print("Wi-Fi Conectado. IP:", wlan.ifconfig()[0])
        if e: 
            e.active(True)
            try:
                e.add_peer(MAC_ESP32_SECUNDARIO)
            except OSError:
                pass
        return True
    return False

def mqtt_callback(topic, msg):
    print("\n[SP1 DEBUG] Mensaje MQTT recibido:", topic)
    try:
        payload = ujson.loads(msg)
        if payload.get("comando") == "VALVULA":
            estado = payload.get("estado")
            if estado == 1:
                e.send(MAC_ESP32_SECUNDARIO, b"ABRIR")
            elif estado == 0:
                e.send(MAC_ESP32_SECUNDARIO, b"CERRAR")
    except Exception as err:
        print("[SP1 ERROR]", err)

def conectar_mqtt():
    global client
    client = MQTTClient(
        client_id=MQTT_CLIENT_ID,
        server=MQTT_HOST,
        port=MQTT_PORT,
        user=MQTT_USER,
        password=MQTT_PASSWORD,
        keepalive=60,
        ssl=True,
        ssl_params={"server_hostname": MQTT_HOST}
    )
    client.set_callback(mqtt_callback)
    client.connect(clean_session=True)
    client.subscribe(TOPIC_COMANDOS)
    return client

async def calcular_porcentaje_humedad(adc_pin):
    lectura_cruda = 0
    for _ in range(5):
        lectura_cruda += adc_pin.read()
        await asyncio.sleep_ms(10) # No bloqueante
    adc_actual = int(lectura_cruda / 5)
    rango_calibrado = ADC_DRY - ADC_WET
    if rango_calibrado == 0:
        return 0.0
    fraccion_voltaje = (adc_actual - ADC_WET) / rango_calibrado
    porcentaje_humedad = 100.0 * (1.0 - fraccion_voltaje)
    if porcentaje_humedad < 0: porcentaje_humedad = 0.0
    if porcentaje_humedad > 100: porcentaje_humedad = 100.0
    return porcentaje_humedad

async def task_mqtt_listen():
    while True:
        try:
            client.check_msg()
        except Exception:
            pass
        await asyncio.sleep(0.2)

async def task_espnow_listen():
    while True:
        host, msg = e.recv(0) # 0 para no bloquear
        if msg:
            mensaje_texto = msg.decode('utf-8').strip()
            if "OK" in mensaje_texto:
                try:
                    payload_conf = {
                        "node_id": NODE_ID,
                        "confirmacion": "OK_VALVULA_EJECUTADA",
                        "timestamp": time.time()
                    }
                    client.publish(TOPIC_CONFIRMACION, ujson.dumps(payload_conf).encode('utf-8'), qos=1)
                except Exception:
                    pass
        await asyncio.sleep(0.1)

async def task_telemetry():
    while True:
        porcentaje_h = await calcular_porcentaje_humedad(adc_humedad)
        payload_dict = {
            "node_id": NODE_ID,
            "dispositivo": "ESP32_Fisico",
            "Humedad_Suelo_N1": round(porcentaje_h, 1),
            "Humedad_Suelo_N2": round(porcentaje_h, 1),
            "Estado_Valvula": 0,
            "timestamp": time.time()
        }
        try:
            client.publish(TOPIC_TELEMETRIA, ujson.dumps(payload_dict), qos=1)
        except Exception:
            pass
        await asyncio.sleep(60)

async def task_mqtt_ping():
    while True:
        try:
            client.ping()
        except Exception:
            pass
        await asyncio.sleep(30)

async def main():
    global e
    registrar_reset()
    e = espnow.ESPNow()
    
    conectado = await conectar_wifi()
    if not conectado:
        machine.reset()
        
    try:
        conectar_mqtt()
    except Exception:
        machine.reset()
        
    print("Iniciando tareas concurrentes (uasyncio)...")
    asyncio.create_task(task_mqtt_listen())
    asyncio.create_task(task_espnow_listen())
    asyncio.create_task(task_telemetry())
    asyncio.create_task(task_mqtt_ping())
    
    while True:
        await asyncio.sleep(10)

if __name__ == "__main__":
    asyncio.run(main())