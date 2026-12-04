import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iot } from '../config.js';

const tablaUsuario = (nombre) => `
CREATE TABLE IF NOT EXISTS ${nombre} (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, correo TEXT NOT NULL UNIQUE,
  clave TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('cliente','admin','instalador')),
  estado TEXT NOT NULL DEFAULT 'activo'
);`;

const esquema = `
${tablaUsuario('usuario')}
CREATE TABLE IF NOT EXISTS sesion (
  token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuario(id), expira INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kit (
  id INTEGER PRIMARY KEY, serie TEXT NOT NULL UNIQUE, codigo_activacion TEXT NOT NULL,
  cliente_id INTEGER REFERENCES usuario(id), fecha_instalacion TEXT,
  estado TEXT NOT NULL DEFAULT 'disponible'
);
CREATE TABLE IF NOT EXISTS estacion (
  id INTEGER PRIMARY KEY, kit_id INTEGER NOT NULL REFERENCES kit(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('soldadura','iot','multimetro','simulador','camara')),
  nombre TEXT NOT NULL, dispositivo_id TEXT UNIQUE, clave_hash TEXT, ultimo_reporte INTEGER, activa INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS suscripcion (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES usuario(id),
  kit_id INTEGER NOT NULL UNIQUE REFERENCES kit(id),
  inicio TEXT NOT NULL, fin TEXT NOT NULL, monto_anual INTEGER NOT NULL,
  cobro_automatico INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cuota (
  id INTEGER PRIMARY KEY, suscripcion_id INTEGER NOT NULL REFERENCES suscripcion(id),
  numero INTEGER NOT NULL, vence TEXT NOT NULL, monto INTEGER NOT NULL, pagada_en TEXT,
  UNIQUE (suscripcion_id, numero)
);
CREATE TABLE IF NOT EXISTS movimiento (
  id INTEGER PRIMARY KEY, fecha TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('ingreso','egreso')),
  categoria TEXT NOT NULL, concepto TEXT NOT NULL, monto INTEGER NOT NULL,
  cliente_id INTEGER REFERENCES usuario(id), referencia TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS lectura (
  id INTEGER PRIMARY KEY, estacion_id INTEGER NOT NULL REFERENCES estacion(id),
  sensor TEXT NOT NULL, valor REAL NOT NULL, fecha INTEGER NOT NULL,
  UNIQUE (estacion_id, sensor, fecha)
);
CREATE TABLE IF NOT EXISTS descarte (
  id INTEGER PRIMARY KEY, estacion_id INTEGER NOT NULL REFERENCES estacion(id),
  lectura TEXT NOT NULL, motivo TEXT NOT NULL, fecha INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS metrica (
  id INTEGER PRIMARY KEY, estacion_id INTEGER NOT NULL REFERENCES estacion(id),
  sensor TEXT NOT NULL, ventana INTEGER NOT NULL, inicio INTEGER NOT NULL,
  promedio REAL, minimo REAL, maximo REAL, desviacion REAL,
  lecturas INTEGER NOT NULL, pct_fuera REAL, completa INTEGER NOT NULL,
  UNIQUE (estacion_id, sensor, ventana, inicio)
);
CREATE TABLE IF NOT EXISTS regla (
  id INTEGER PRIMARY KEY, sensor TEXT NOT NULL, umbral_min REAL, umbral_max REAL,
  consecutivas INTEGER NOT NULL, severidad TEXT NOT NULL, UNIQUE (sensor, severidad)
);
CREATE TABLE IF NOT EXISTS estado_regla (
  estacion_id INTEGER NOT NULL, regla_id INTEGER NOT NULL,
  fuera INTEGER NOT NULL, dentro INTEGER NOT NULL, ultima_fecha INTEGER NOT NULL,
  PRIMARY KEY (estacion_id, regla_id)
);
-- Orden de instalación: el cliente ya pagó y un técnico debe instalar y activar los equipos.
CREATE TABLE IF NOT EXISTS orden (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES usuario(id),
  kit_id INTEGER NOT NULL UNIQUE REFERENCES kit(id), direccion TEXT NOT NULL,
  cobro_automatico INTEGER NOT NULL DEFAULT 1,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en curso','completada')),
  tecnico_id INTEGER REFERENCES usuario(id),
  creada_en INTEGER NOT NULL, tomada_en INTEGER, completada_en INTEGER
);
CREATE TABLE IF NOT EXISTS alerta (
  id INTEGER PRIMARY KEY, estacion_id INTEGER NOT NULL REFERENCES estacion(id),
  regla_id INTEGER NOT NULL REFERENCES regla(id), severidad TEXT NOT NULL,
  mensaje TEXT NOT NULL, valor REAL NOT NULL, fecha INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'abierta', cerrada_en INTEGER, atendida_en INTEGER
);
`;

// Bases creadas antes de existir el rol instalador: SQLite no cambia un CHECK, así que se reconstruye la tabla.
function migrarUsuarios(db) {
  const tabla = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'usuario'`).get();
  if (!tabla || tabla.sql.includes("'instalador'")) return;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaccion(db, () => {
      db.exec(tablaUsuario('usuario_nueva'));
      db.exec('INSERT INTO usuario_nueva (id, nombre, correo, clave, rol, estado) SELECT id, nombre, correo, clave, rol, estado FROM usuario');
      db.exec('DROP TABLE usuario');
      db.exec('ALTER TABLE usuario_nueva RENAME TO usuario');
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// En el servidor de la nube la carpeta se indica con DB_PATH; si no, junto al programa (sin depender de desde dónde se arranque).
export const rutaBase = () => process.env.DB_PATH ?? fileURLToPath(new URL('../data/sistempersonal.db', import.meta.url));

export function abrirBase(ruta = rutaBase()) {
  if (ruta !== ':memory:') mkdirSync(dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = ${process.env.DB_JOURNAL ?? 'WAL'};`);
  migrarUsuarios(db);
  db.exec(esquema);
  const insertar = db.prepare(
    'INSERT OR IGNORE INTO regla (sensor, umbral_min, umbral_max, consecutivas, severidad) VALUES (?, ?, ?, ?, ?)'
  );
  for (const r of iot.reglasIniciales) insertar.run(r.sensor, r.umbralMin, r.umbralMax, r.consecutivas, r.severidad);
  return db;
}

export function transaccion(db, fn) {
  db.exec('BEGIN');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function aplicarRetencion(db, ahora = Date.now()) {
  const dia = 86_400_000;
  const r = iot.retencionDias;
  db.prepare('DELETE FROM lectura WHERE fecha < ?').run(ahora - r.cruda * dia);
  db.prepare('DELETE FROM metrica WHERE ventana = 60 AND inicio < ?').run(ahora - r.ventana60 * dia);
  db.prepare('DELETE FROM metrica WHERE ventana = 3600 AND inicio < ?').run(ahora - r.ventana3600 * dia);
  db.prepare('DELETE FROM sesion WHERE expira < ?').run(ahora);
}
