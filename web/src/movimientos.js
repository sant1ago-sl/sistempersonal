// Caja: un movimiento por cada cobro o pago. Montos en céntimos, sin IGV.
// La referencia evita registrar dos veces lo mismo. Devuelve 1 si se insertó.
export function registrarMovimiento(db, { fecha, tipo, categoria, concepto, monto, clienteId = null, referencia = null }) {
  return Number(db.prepare(
    `INSERT OR IGNORE INTO movimiento (fecha, tipo, categoria, concepto, monto, cliente_id, referencia)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(fecha, tipo, categoria, concepto, monto, clienteId, referencia).changes);
}
