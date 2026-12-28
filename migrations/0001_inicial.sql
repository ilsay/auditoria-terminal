CREATE TABLE estudiantes (
  codigo TEXT PRIMARY KEY NOT NULL CHECK (length(codigo) >= 10)
);

CREATE TABLE sesiones (
  id_hash TEXT PRIMARY KEY NOT NULL,
  codigo_estudiante TEXT NOT NULL,
  vence_en INTEGER NOT NULL,
  creada_en INTEGER NOT NULL,
  FOREIGN KEY (codigo_estudiante)
    REFERENCES estudiantes (codigo)
    ON DELETE CASCADE
);

CREATE INDEX sesiones_por_vencimiento ON sesiones (vence_en);

CREATE TABLE progreso (
  codigo_estudiante TEXT NOT NULL,
  mision_id TEXT NOT NULL,
  puntaje INTEGER NOT NULL DEFAULT 100 CHECK (puntaje >= 0),
  pistas_usadas INTEGER NOT NULL DEFAULT 0 CHECK (pistas_usadas >= 0),
  intentos_clave INTEGER NOT NULL DEFAULT 0 CHECK (intentos_clave BETWEEN 0 AND 10),
  clave_encontrada INTEGER NOT NULL DEFAULT 0 CHECK (clave_encontrada IN (0, 1)),
  PRIMARY KEY (codigo_estudiante, mision_id),
  FOREIGN KEY (codigo_estudiante)
    REFERENCES estudiantes (codigo)
    ON DELETE CASCADE
);

CREATE TABLE hallazgos (
  codigo_estudiante TEXT NOT NULL,
  mision_id TEXT NOT NULL,
  condicion TEXT NOT NULL CHECK (length(condicion) <= 2000),
  criterio TEXT NOT NULL CHECK (length(criterio) <= 2000),
  causa TEXT NOT NULL CHECK (length(causa) <= 2000),
  efecto TEXT NOT NULL CHECK (length(efecto) <= 2000),
  recomendacion TEXT NOT NULL CHECK (length(recomendacion) <= 2000),
  creado_en INTEGER NOT NULL,
  PRIMARY KEY (codigo_estudiante, mision_id),
  FOREIGN KEY (codigo_estudiante, mision_id)
    REFERENCES progreso (codigo_estudiante, mision_id)
    ON DELETE CASCADE
);
