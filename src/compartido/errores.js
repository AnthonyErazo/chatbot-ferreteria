export class AppError extends Error {
  constructor(mensaje, { estado = 500, codigo = 'ERROR_INTERNO', detalles } = {}) {
    super(mensaje);
    this.name = this.constructor.name;
    this.estado = estado;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

export class ErrorValidacion extends AppError {
  constructor(mensaje, detalles) {
    super(mensaje, { estado: 400, codigo: 'VALIDACION', detalles });
  }
}

export class ErrorNoAutorizado extends AppError {
  constructor(mensaje = 'No autorizado') {
    super(mensaje, { estado: 401, codigo: 'NO_AUTORIZADO' });
  }
}

export class ErrorNoEncontrado extends AppError {
  constructor(mensaje = 'Recurso no encontrado') {
    super(mensaje, { estado: 404, codigo: 'NO_ENCONTRADO' });
  }
}

export class ErrorNegocio extends AppError {
  constructor(mensaje, detalles) {
    super(mensaje, { estado: 422, codigo: 'REGLA_NEGOCIO', detalles });
  }
}
