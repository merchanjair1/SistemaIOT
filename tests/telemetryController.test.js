const { registrarTelemetria } = require('../controllers/telemetryController');
const axios = require('axios');

// Hacemos mock de las dependencias externas (axios y firebase)
jest.mock('axios');
jest.mock('../config/fireConect', () => ({
    db: {
        collection: jest.fn().mockReturnThis(),
        add: jest.fn().mockResolvedValue(true)
    }
}));

describe('Pruebas del Controlador de Telemetría (Todos los Casos de Prueba)', () => {
    
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('Caso #1: Humedad Crítica Baja (1ra vez) -> Registra pero NO abre válvula', async () => {
        const topic = 'riego/humedad/esp32_01';
        
        const payload1 = {
            node_id: "esp32_01",
            dispositivo: "Sensor_Test",
            Humedad_Suelo_N1: 35,
            Humedad_Suelo_N2: 39, // Promedio 37%
            Estado_Valvula: 0,
            Bateria_Powerbank: 4.0
        };

        await registrarTelemetria(topic, JSON.stringify(payload1));

        // Verificamos que se envía al webhook con válvula en 0
        const payloadEnviado = axios.post.mock.calls[0][1];
        expect(payloadEnviado.Estado_Valvula).toBe(0);
    });

    test('Caso #2: Humedad Crítica Baja (2da vez consecutiva) -> ABRIR válvula', async () => {
        const topic = 'riego/humedad/esp32_02';
        
        const payload = {
            node_id: "esp32_02", // Usamos otro nodo para que el contador sea independiente
            dispositivo: "Sensor_Test",
            Humedad_Suelo_N1: 36,
            Humedad_Suelo_N2: 38, // Promedio 37%
            Estado_Valvula: 0,
            Bateria_Powerbank: 4.0
        };

        // Primera vez
        await registrarTelemetria(topic, JSON.stringify(payload));
        // Segunda vez consecutiva
        await registrarTelemetria(topic, JSON.stringify(payload));

        // En la segunda llamada, el estado debe haber cambiado a 1 (ABRIR)
        const payloadEnviado = axios.post.mock.calls[1][1];
        expect(payloadEnviado.Estado_Valvula).toBe(1);
    });

    test('Caso #3: Protección contra Encharcamiento -> CERRAR válvula inmediato', async () => {
        const topic = 'riego/humedad/esp32_03';
        
        const payloadSaturacion = {
            node_id: "esp32_03",
            dispositivo: "Sensor_Test",
            Humedad_Suelo_N1: 75,
            Humedad_Suelo_N2: 80, // Promedio 77.5%
            Estado_Valvula: 1, // Válvula venía abierta
            Bateria_Powerbank: 4.0
        };

        await registrarTelemetria(topic, JSON.stringify(payloadSaturacion));

        // Debe forzar inmediatamente la válvula a 0 (CERRAR)
        const payloadEnviado = axios.post.mock.calls[0][1];
        expect(payloadEnviado.Estado_Valvula).toBe(0);
    });

    test('Caso #4: Estabilización (Rango Normal) -> Mantiene estado', async () => {
        const topic = 'riego/humedad/esp32_04';
        
        const payloadNormal = {
            node_id: "esp32_04",
            dispositivo: "Sensor_Test",
            Humedad_Suelo_N1: 50,
            Humedad_Suelo_N2: 50, // Promedio 50% (rango seguro)
            Estado_Valvula: 0,
            Bateria_Powerbank: 4.0
        };

        await registrarTelemetria(topic, JSON.stringify(payloadNormal));

        // El estado de la válvula no debe alterarse
        const payloadEnviado = axios.post.mock.calls[0][1];
        expect(payloadEnviado.Estado_Valvula).toBe(0); 
    });

    test('Caso #5: Datos Corruptos -> Rechaza procesamiento', async () => {
        const topic = 'riego/humedad/esp32_05';
        
        // Payload incompleto (faltan campos de humedad y node_id)
        const payloadInvalido = {
            dispositivo: "Sensor_Test"
        };

        await registrarTelemetria(topic, JSON.stringify(payloadInvalido));

        // Verificamos que al ser inválido, el backend aborta antes de enviarlo a n8n y Firebase
        expect(axios.post).not.toHaveBeenCalled();
    });
});
