ALTER TABLE progreso ADD COLUMN estado TEXT NOT NULL DEFAULT '{}';
ALTER TABLE progreso ADD COLUMN autorizacion_aceptada_en INTEGER;
