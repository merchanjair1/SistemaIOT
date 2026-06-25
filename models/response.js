class CodOk {
    constructor(mensaje, datos = null) {
        this.status = "COD_OK";
        this.code = 200;
        this.message = mensaje;
        if (datos) {
            this.data = datos;
        }
        this.timestamp = new Date().toISOString();
    }
}


class CodError {
    constructor(codigoHttp, mensajeError, detalles = null) {
        this.status = "COD_ERROR";
        this.code = codigoHttp || 500
        this.message = mensajeError;
        if (detalles) {
            this.details = detalles;
        }
        this.timestamp = new Date().toISOString();
    }
}

module.exports = {
    CodOk,
    CodError
};
