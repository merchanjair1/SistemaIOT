import network
import espnow
import machine
import asyncio

PIN_VALVULA = 4
valvula = machine.Pin(PIN_VALVULA, machine.Pin.OUT)
LOGICA_INVERSA = True  

def controlar_valvula(abrir: bool):
    if abrir:
        estado_pin = 0 if LOGICA_INVERSA else 1
        valvula.value(estado_pin)
        print(f"[RELÉ] Válvula ABIERTA (GPIO {PIN_VALVULA} = {estado_pin})")
    else:
        estado_pin = 1 if LOGICA_INVERSA else 0
        valvula.value(estado_pin)
        print(f"[RELÉ] Válvula CERRADA (GPIO {PIN_VALVULA} = {estado_pin})")

controlar_valvula(abrir=False)

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.disconnect()

WIFI_SSID = "PERALTA"
print(f"Buscando red '{WIFI_SSID}' para sincronizar el canal...")
redes = wlan.scan()
canal = 1
for red in redes:
    if red[0].decode('utf-8') == WIFI_SSID:
        canal = red[2]
        break
wlan.config(channel=canal)
print(f"Canal radiofónico fijado en: {canal}")

e = espnow.ESPNow()
e.active(True)

async def main():
    print("ESP32 Secundario (Válvula) listo.")
    print("Esperando órdenes ('1', '0', 'ABRIR' o 'CERRAR')...")
    
    while True:
        # Uso de recv(0) con uasyncio para evitar bloqueos
        host, msg = e.recv(0)
        if msg:
            try:
                mensaje = msg.decode('utf-8').strip()
                if mensaje == "ABRIR" or mensaje == "1":
                    controlar_valvula(True)
                    e.send(host, b"OK")
                elif mensaje == "CERRAR" or mensaje == "0":
                    controlar_valvula(False)
                    e.send(host, b"OK")
            except Exception as ex:
                print("Error decodificando el mensaje:", ex)
        
        await asyncio.sleep(0.1)

if __name__ == "__main__":
    asyncio.run(main())
