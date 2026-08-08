import network
import espnow
import machine
import time

# --- Configuración del pin de la Válvula ---
# Reemplazar con el número de GPIO real conectado al Relé de la válvula.
PIN_VALVULA = 4
valvula = machine.Pin(PIN_VALVULA, machine.Pin.OUT)

# Asegurar que esté apagada inicialmente.
# Nota: Algunos relés se activan en nivel bajo (0) y se apagan en nivel alto (1).
# Ajusta esto dependiendo de la lógica de tu módulo relé.
valvula.value(0)

# 1. Configurar WiFi en modo Station
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
# Nos desconectamos del WiFi ya que NO necesitamos conectarnos a internet.
# Solamente usaremos ESP-NOW para hablar de manera local con el otro ESP32.
wlan.disconnect()

# 2. Inicializar ESP-NOW
e = espnow.ESPNow()
e.active(True)

print("ESP32 Secundario (Control de Válvula) Iniciado.")
print("MAC Address de este ESP32:", wlan.config('mac'))
print("Esperando órdenes desde el ESP32 Principal...")

while True:
    # Bloquear esperando mensajes de ESP-NOW (espera 1000 ms)
    host, msg = e.recv(timeout_ms=1000)

    if msg:
        mensaje = msg.decode('utf-8')
        print(f"Comando recibido: {mensaje} desde {host}")

        if mensaje == "ABRIR":
            print("Ejecutando: Abriendo válvula...")
            valvula.value(1) # Cambia a 0 si tu relé es de lógica inversa

        elif mensaje == "CERRAR":
            print("Ejecutando: Cerrando válvula...")
            valvula.value(0) # Cambia a 1 si tu relé es de lógica inversa
