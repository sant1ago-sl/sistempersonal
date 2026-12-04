import { negocio, iot } from '../config.js';

export const hoyLima = (ahora = Date.now()) =>
  new Date(ahora + iot.desfaseHorarioHoras * 3_600_000).toISOString().slice(0, 10);

// Suma meses a 'AAAA-MM-DD'; si el día no existe (31 de febrero) usa el último del mes.
export function sumarMeses(fecha, meses) {
  const [a, m, d] = fecha.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

// Cuotas mensuales; la primera vence el día de inicio. El último céntimo sobrante va al final.
export function planDeCuotas(inicio, montoAnual = negocio.suscripcionAnualCentimos) {
  const n = negocio.cuotasPorSuscripcion;
  const base = Math.floor(montoAnual / n);
  return Array.from({ length: n }, (_, i) => ({
    numero: i + 1,
    vence: sumarMeses(inicio, i),
    monto: i === n - 1 ? montoAnual - base * (n - 1) : base,
  }));
}

export function estadoSuscripcion({ fin, cuotas }, hoy) {
  const atrasadas = cuotas.filter((c) => !c.pagada_en && c.vence < hoy).length;
  const dias = Math.round((Date.parse(fin) - Date.parse(hoy)) / 86_400_000);
  let estado = 'activa';
  if (dias <= 0) estado = 'vencida';
  else if (atrasadas > 0) estado = 'con atraso';
  else if (dias <= negocio.diasAvisoPorVencer) estado = 'por vencer';
  return { estado, atrasadas, diasRestantes: Math.max(dias, 0) };
}

export function crearSuscripcion(db, clienteId, kitId, inicio) {
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO suscripcion (cliente_id, kit_id, inicio, fin, monto_anual) VALUES (?, ?, ?, ?, ?)'
  ).run(clienteId, kitId, inicio, sumarMeses(inicio, 12), negocio.suscripcionAnualCentimos);
  const insertar = db.prepare('INSERT INTO cuota (suscripcion_id, numero, vence, monto) VALUES (?, ?, ?, ?)');
  for (const c of planDeCuotas(inicio)) insertar.run(lastInsertRowid, c.numero, c.vence, c.monto);
  return Number(lastInsertRowid);
}

export function listarSuscripciones(db, clienteId = null, ahora = Date.now()) {
  const filas = db.prepare(
    `SELECT s.*, u.nombre AS cliente, k.serie FROM suscripcion s
     JOIN usuario u ON u.id = s.cliente_id JOIN kit k ON k.id = s.kit_id
     WHERE ?1 IS NULL OR s.cliente_id = ?1 ORDER BY s.id`
  ).all(clienteId);
  const cuotas = db.prepare('SELECT * FROM cuota WHERE suscripcion_id = ? ORDER BY numero');
  return filas.map((s) => {
    const lista = cuotas.all(s.id);
    return { ...s, cuotas: lista, ...estadoSuscripcion({ fin: s.fin, cuotas: lista }, hoyLima(ahora)) };
  });
}
