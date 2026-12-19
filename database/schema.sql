CREATE TABLE IF NOT EXISTS clientes (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  canal          VARCHAR(20)  NOT NULL,
  id_externo     VARCHAR(64)  NOT NULL,
  nombre         VARCHAR(120) NULL,
  celular        VARCHAR(15)  NULL,
  direccion      VARCHAR(255) NULL,
  creado_en      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_clientes_canal_externo (canal, id_externo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS productos (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sku            VARCHAR(40)   NOT NULL,
  nombre         VARCHAR(150)  NOT NULL,
  descripcion    VARCHAR(500)  NOT NULL,
  precio         DECIMAL(10,2) NOT NULL,
  stock          INT UNSIGNED  NOT NULL DEFAULT 0,
  unidad         VARCHAR(20)   NOT NULL DEFAULT 'unidad',
  palabras_clave VARCHAR(255)  NOT NULL DEFAULT '',
  activo         TINYINT(1)    NOT NULL DEFAULT 1,
  creado_en      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_productos_sku (sku),
  KEY idx_productos_precio (activo, precio),
  FULLTEXT KEY ft_productos (nombre, descripcion, palabras_clave),
  CONSTRAINT chk_productos_precio CHECK (precio >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS preguntas_frecuentes (
  id        INT UNSIGNED PRIMARY KEY,
  categoria VARCHAR(30)  NOT NULL,
  pregunta  VARCHAR(255) NOT NULL,
  respuesta TEXT         NOT NULL,
  activo    TINYINT(1)   NOT NULL DEFAULT 1,
  FULLTEXT KEY ft_faq (pregunta, respuesta)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversaciones (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cliente_id       BIGINT UNSIGNED NOT NULL,
  estado           ENUM('activa','cerrada') NOT NULL DEFAULT 'activa',
  resumen          TEXT NULL,
  resumen_hasta_id BIGINT UNSIGNED NULL,
  pedido_en_curso  JSON NULL,
  iniciada_en      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_actividad DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_conversaciones_cliente (cliente_id, estado, ultima_actividad),
  CONSTRAINT fk_conversaciones_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mensajes (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversacion_id BIGINT UNSIGNED NOT NULL,
  rol             ENUM('usuario','asistente','herramienta') NOT NULL,
  contenido       TEXT NOT NULL,
  metadatos       JSON NULL,
  id_externo      VARCHAR(100) NULL,
  creado_en       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_mensajes_externo (id_externo),
  KEY idx_mensajes_conversacion (conversacion_id, id),
  CONSTRAINT fk_mensajes_conversacion FOREIGN KEY (conversacion_id) REFERENCES conversaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pedidos (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo            VARCHAR(20)  NULL,
  cliente_id        BIGINT UNSIGNED NOT NULL,
  conversacion_id   BIGINT UNSIGNED NULL,
  nombre_contacto   VARCHAR(120) NOT NULL,
  celular_contacto  VARCHAR(15)  NOT NULL,
  direccion_entrega VARCHAR(255) NOT NULL,
  total             DECIMAL(10,2) NOT NULL,
  estado            ENUM('pendiente','confirmado','entregado','cancelado') NOT NULL DEFAULT 'pendiente',
  motivo_cancelacion VARCHAR(255) NULL,
  creado_en         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pedidos_codigo (codigo),
  KEY idx_pedidos_cliente (cliente_id),
  CONSTRAINT fk_pedidos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_pedidos_conversacion FOREIGN KEY (conversacion_id) REFERENCES conversaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pedido_detalle (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pedido_id       BIGINT UNSIGNED NOT NULL,
  producto_id     INT UNSIGNED    NOT NULL,
  cantidad        INT UNSIGNED    NOT NULL,
  precio_unitario DECIMAL(10,2)   NOT NULL,
  subtotal        DECIMAL(10,2)   NOT NULL,
  KEY idx_detalle_pedido (pedido_id),
  CONSTRAINT fk_detalle_pedido   FOREIGN KEY (pedido_id)   REFERENCES pedidos(id),
  CONSTRAINT fk_detalle_producto FOREIGN KEY (producto_id) REFERENCES productos(id),
  CONSTRAINT chk_detalle_cantidad CHECK (cantidad > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consultas_pendientes (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cliente_id      BIGINT UNSIGNED NOT NULL,
  conversacion_id BIGINT UNSIGNED NOT NULL,
  pregunta        TEXT NOT NULL,
  estado          ENUM('pendiente','respondida') NOT NULL DEFAULT 'pendiente',
  creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_consultas_estado (estado),
  CONSTRAINT fk_consultas_cliente      FOREIGN KEY (cliente_id)      REFERENCES clientes(id),
  CONSTRAINT fk_consultas_conversacion FOREIGN KEY (conversacion_id) REFERENCES conversaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS solicitudes (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo          VARCHAR(20) NULL,
  cliente_id      BIGINT UNSIGNED NOT NULL,
  pedido_id       BIGINT UNSIGNED NULL,
  tipo            ENUM('reclamo','devolucion','cambio','otro') NOT NULL,
  descripcion     TEXT NOT NULL,
  estado          ENUM('abierta','en_proceso','cerrada') NOT NULL DEFAULT 'abierta',
  creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_solicitudes_codigo (codigo),
  KEY idx_solicitudes_estado (estado),
  CONSTRAINT fk_solicitudes_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_solicitudes_pedido  FOREIGN KEY (pedido_id)  REFERENCES pedidos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
