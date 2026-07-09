# Casos de Prueba del Sistema de Riego IoT - Backend (Los más graves)

A continuación se detallan los **dos casos de prueba más críticos** para la lógica del backend local (`telemetryController.js`), estructurados bajo la plantilla del documento oficial del proyecto. Estos cubren los riesgos mayores: riesgo extremo de sequía y riesgo de inundación/encharcamiento.

## Caso de prueba #1
**Tipo de caso**
Lógica de Control Local (Edge Computing) - Acción Crítica por Sequía
**Flujo o condición evaluada**
Recepción de segunda lectura crítica baja consecutiva (< 40%) → activación inmediata de la válvula.
**Precondición (estado inicial)**
El backend ya ha registrado previamente una (1) lectura baja consecutiva para el nodo. El cultivo se encuentra en riesgo de estrés hídrico.
**Acción ejecutada**
Se publica un nuevo payload JSON consecutivo con una humedad promedio crítica del 37% (ej. H1=36%, H2=38%).
**Resultado esperado**
El contador interno llega a 2. El backend intercepta la condición de riesgo vital para las plantas, modifica el campo `Estado_Valvula` a 1 (ABRIR) en el payload y despacha la acción tanto a Firebase como al webhook de n8n para iniciar el riego de emergencia.
**Resultado real (llenar durante o después de la ejecución en clase)**

**Estado ( Cumple / No cumple )**


## Caso de prueba #2
**Tipo de caso**
Protección contra Encharcamiento (Fail-safe)
**Flujo o condición evaluada**
Recepción de lectura de saturación de humedad (> 70%) → cierre inmediato de la válvula.
**Precondición (estado inicial)**
El backend está operando normalmente. La válvula puede estar abierta o cerrada, pero existe un riesgo inminente de inundación del cultivo.
**Acción ejecutada**
Se publica un payload JSON simulando una humedad promedio muy alta, del 77.5% (ej. H1=75%, H2=80%).
**Resultado esperado**
El backend detecta de forma instantánea la saturación (humedad > 70%), reinicia el contador de lecturas bajas a 0 y fuerza inmediatamente el `Estado_Valvula` a 0 (CERRAR) antes de reportar a n8n y Firebase, previniendo así la asfixia radicular y el desperdicio de agua.
**Resultado real (llenar durante o después de la ejecución en clase)**

**Estado ( Cumple / No cumple )**
