// Software de la empresa: caja, clientes, cobranza, equipos y automatizaciones.
// A propósito no expone lecturas, alertas ni cámaras: eso es solo del cliente.
import { costosFijosAnuales, iot, modeloFinanciero, negocio } from '../config.js';
import { transaccion } from './db.js';
import { ErrorHttp, crearKit, estaConectada, quitarAlarmas } from './servicios.js';
import { crearOrden, listarOrdenes } from './instalaciones.js';
import { hoyLima, listarSuscripciones, sumarMeses } from './suscripciones.js';
import { registrarMovimiento } from './movimientos.js';

// ---------- cobros ----------
function cobrar(db, cuotaId, fecha) {
  const c = db.prepare(
    `SELECT c.id, c.numero, c.monto, c.pagada_en, s.cliente_id, k.serie FROM cuota c
     JOIN suscripcion s ON s.id = c.suscripcion_id JOIN kit k ON k.id = s.kit_id WHERE c.id = ?`
  ).get(cuotaId);
  if (!c || c.pagada_en) throw new ErrorHttp(409, 'La cuota no existe o ya estaba pagada');
  db.prepare('UPDATE cuota SET pagada_en = ? WHERE id = ?').run(fecha, cuotaId);
  registrarMovimiento(db, {
    fecha, tipo: 'ingreso', categoria: 'Suscripción', concepto: `Cuota ${c.numero} · kit ${c.serie}`,
    monto: c.monto, clienteId: c.cliente_id, referencia: `cuota:${c.id}`,
  });
}

export const pagarCuota = (db, cuotaId, fecha = hoyLima()) => transaccion(db, () => cobrar(db, cuotaId, fecha));

// ---------- automatizaciones ----------
// Registra solo: los costos fijos de cada mes desde la primera instalación y las cuotas vencidas
// de quienes tienen cobro automático (simulado: no mueve dinero). Se puede repetir sin duplicar.
export function automatizar(db, hoy = hoyLima()) {
  return transaccion(db, () => {
    let cuotas = 0;
    for (const c of db.prepare(
      `SELECT c.id, c.vence FROM cuota c JOIN suscripcion s ON s.id = c.suscripcion_id
       WHERE s.cobro_automatico = 1 AND c.pagada_en IS NULL AND c.vence <= ? ORDER BY c.vence`
    ).all(hoy)) {
      cobrar(db, c.id, c.vence);
      cuotas++;
    }

    let costos = 0;
    const primera = db.prepare('SELECT MIN(fecha_instalacion) AS f FROM kit').get().f;
    for (let inicio = primera && `${primera.slice(0, 7)}-01`; inicio && inicio <= hoy; inicio = sumarMeses(inicio, 1)) {
      const mes = inicio.slice(0, 7);
      const activos = db.prepare(
        'SELECT COUNT(DISTINCT cliente_id) AS n FROM suscripcion WHERE substr(inicio, 1, 7) <= ? AND fin > ?'
      ).get(mes, inicio).n;
      const lista = Object.entries(costosFijosAnuales).map(([nombre, anual]) => [nombre, Math.round((anual * 100) / 12)]);
      lista.push(['Nube, servidores y alertas', activos * negocio.costoNubePorClienteMesCentimos]);
      for (const [nombre, monto] of lista) {
        if (monto > 0) {
          costos += registrarMovimiento(db, {
            fecha: inicio, tipo: 'egreso', categoria: 'Costo mensual', concepto: `${nombre} (${mes})`,
            monto, referencia: `fijo:${mes}:${nombre}`,
          });
        }
      }
    }
    return { cuotas, costos };
  });
}

function siguienteSerie(db) {
  const numeros = db.prepare('SELECT serie FROM kit').all().map((k) => Number(/^SP-(\d+)$/.exec(k.serie)?.[1] ?? 0));
  return `SP-${String(Math.max(0, ...numeros) + 1).padStart(4, '0')}`;
}

export const registrarKitDeStock = (db) => crearKit(db, siguienteSerie(db));

// Alta en un paso: cuenta del cliente, kit reservado (usa uno de stock si hay), pago inicial y orden de
// instalación. La suscripción empieza cuando el técnico termina de instalar y activar los equipos.
export function altaCompleta(db, { nombre, correo, direccion, cobroAutomatico = true }) {
  const libre = db.prepare(`SELECT id, serie FROM kit WHERE cliente_id IS NULL ORDER BY serie LIMIT 1`).get();
  const kit = libre ?? registrarKitDeStock(db);
  return crearOrden(db, { nombre, correo, direccion, cobroAutomatico: Boolean(cobroAutomatico), kit });
}

export function cambiarCobroAutomatico(db, clienteId, activo) {
  if (typeof activo !== 'boolean') throw new ErrorHttp(400, 'Indica si el cobro es automático');
  const r = db.prepare('UPDATE suscripcion SET cobro_automatico = ? WHERE cliente_id = ?').run(activo ? 1 : 0, clienteId);
  if (r.changes === 0) throw new ErrorHttp(404, 'El cliente no tiene suscripción');
  automatizar(db);
}

export function registrarEgreso(db, { fecha, categoria, concepto, monto }) {
  const centimos = Math.round(Number(monto) * 100);
  categoria = String(categoria ?? '').trim();
  concepto = String(concepto ?? '').trim();
  fecha = String(fecha ?? '');
  if (!categoria || !concepto) throw new ErrorHttp(400, 'Falta la categoría o el concepto');
  if (!Number.isSafeInteger(centimos) || centimos <= 0) throw new ErrorHttp(400, 'El monto debe ser mayor que cero');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) throw new ErrorHttp(400, 'Fecha no válida');
  registrarMovimiento(db, { fecha, tipo: 'egreso', categoria, concepto, monto: centimos });
}

// ---------- equipos ----------
// Apagar un equipo: deja de enviar, se cierran sus alarmas y el cliente lo ve apagado.
export function activarSensor(db, estacionId, activa, simulador) {
  if (typeof activa !== 'boolean') throw new ErrorHttp(400, 'Indica si el equipo queda encendido');
  const r = db.prepare('UPDATE estacion SET activa = ? WHERE id = ? AND dispositivo_id IS NOT NULL')
    .run(activa ? 1 : 0, estacionId);
  if (r.changes === 0) throw new ErrorHttp(404, 'Equipo no encontrado');
  simulador?.restablecer(estacionId);
  if (!activa) quitarAlarmas(db, estacionId);
}

export function activarEquiposDeCliente(db, clienteId, activa, simulador) {
  const ids = db.prepare(
    `SELECT e.id FROM estacion e JOIN kit k ON k.id = e.kit_id WHERE k.cliente_id = ? AND e.dispositivo_id IS NOT NULL`
  ).all(clienteId);
  if (!ids.length) throw new ErrorHttp(404, 'El cliente no tiene equipos');
  for (const { id } of ids) activarSensor(db, id, activa, simulador);
}

// ---------- tablero: una sola fuente para todas las pantallas ----------
const NOMBRES_TIPO = { iot: 'Estación IoT', simulador: 'Simulador médico', camara: 'Cámara' };
const suma = (lista, campo = 'monto') => lista.reduce((a, x) => a + x[campo], 0);

export function tablero(db, ahora = Date.now()) {
  const hoy = hoyLima(ahora);
  const mesActual = hoy.slice(0, 7);
  const suscripciones = listarSuscripciones(db, null, ahora);
  const movimientos = db.prepare(
    `SELECT m.id, m.fecha, m.tipo, m.categoria, m.concepto, m.monto, m.cliente_id, u.nombre AS cliente
     FROM movimiento m LEFT JOIN usuario u ON u.id = m.cliente_id ORDER BY m.fecha DESC, m.id DESC`
  ).all();
  const equipos = db.prepare(
    `SELECT e.id, e.nombre, e.tipo, e.activa, e.ultimo_reporte, k.serie, k.cliente_id, u.nombre AS cliente
     FROM estacion e JOIN kit k ON k.id = e.kit_id JOIN usuario u ON u.id = k.cliente_id
     WHERE e.dispositivo_id IS NOT NULL AND k.estado = 'instalado' ORDER BY k.serie, e.tipo, e.nombre`
  ).all().map(({ ultimo_reporte, ...e }) => ({
    ...e, estado: !e.activa ? 'apagado' : estaConectada(ultimo_reporte, ahora) ? 'en línea' : 'sin señal',
  }));
  const kits = db.prepare(
    `SELECT k.id, k.serie, k.codigo_activacion, k.fecha_instalacion, k.estado, k.cliente_id, u.nombre AS cliente
     FROM kit k LEFT JOIN usuario u ON u.id = k.cliente_id ORDER BY k.serie`
  ).all();

  const pendientes = suscripciones.flatMap((s) => s.cuotas.filter((c) => !c.pagada_en).map((c) => ({
    id: c.id, numero: c.numero, vence: c.vence, monto: c.monto, clienteId: s.cliente_id, cliente: s.cliente,
    serie: s.serie, automatico: Boolean(s.cobro_automatico), atrasada: c.vence < hoy,
  }))).sort((a, b) => a.vence.localeCompare(b.vence));

  const ordenes = listarOrdenes(db, { conContacto: true }, ahora);
  const clientes = db.prepare(`SELECT id, nombre, correo, estado FROM usuario WHERE rol = 'cliente' ORDER BY nombre`).all()
    .map((c) => {
      const suyas = suscripciones.filter((s) => s.cliente_id === c.id);
      const deuda = pendientes.filter((p) => p.clienteId === c.id);
      const peor = ['con atraso', 'vencida', 'por vencer', 'activa'].find((e) => suyas.some((s) => s.estado === e));
      const suyos = equipos.filter((e) => e.cliente_id === c.id);
      return {
        ...c,
        kits: kits.filter((k) => k.cliente_id === c.id).map((k) => k.serie),
        suscripcion: peor ?? (ordenes.some((o) => o.cliente_id === c.id && o.estado !== 'completada') ? 'instalación pendiente' : 'sin kit'),
        automatico: suyas.length > 0 && suyas.every((s) => s.cobro_automatico),
        equipos: suyos.length,
        encendidos: suyos.filter((e) => e.activa).length,
        pagado: suma(movimientos.filter((m) => m.cliente_id === c.id && m.tipo === 'ingreso')),
        pendiente: suma(deuda),
        atrasado: suma(deuda.filter((p) => p.atrasada)),
        alta: kits.filter((k) => k.cliente_id === c.id).map((k) => k.fecha_instalacion).sort()[0] ?? null,
      };
    });

  const meses = [...new Set([...movimientos.map((m) => m.fecha.slice(0, 7)), mesActual])].sort();
  let acumulado = 0;
  const porMes = meses.map((mes) => {
    const del = movimientos.filter((m) => m.fecha.startsWith(mes));
    const ingresos = suma(del.filter((m) => m.tipo === 'ingreso'));
    const egresos = suma(del.filter((m) => m.tipo === 'egreso'));
    acumulado += ingresos - egresos;
    const cuotasDelMes = suscripciones.flatMap((s) => s.cuotas).filter((c) => c.vence.startsWith(mes));
    return {
      mes, ingresos, egresos, saldo: ingresos - egresos, acumulado,
      clientesNuevos: clientes.filter((c) => c.alta?.startsWith(mes)).length,
      cuotasEsperadas: suma(cuotasDelMes),
      cuotasCobradas: suma(cuotasDelMes.filter((c) => c.pagada_en)),
    };
  });

  const porCategoria = (tipo) => Object.entries(movimientos.filter((m) => m.tipo === tipo)
    .reduce((a, m) => ({ ...a, [m.categoria]: (a[m.categoria] ?? 0) + m.monto }), {}))
    .map(([categoria, monto]) => ({ categoria, monto })).sort((a, b) => b.monto - a.monto);

  const activas = suscripciones.filter((s) => s.fin > hoy);
  const vencidas = suscripciones.flatMap((s) => s.cuotas).filter((c) => c.vence <= hoy);
  return {
    resumen: {
      clientes: clientes.length,
      clientesActivos: new Set(activas.map((s) => s.cliente_id)).size,
      ingresoRecurrente: Math.round(suma(activas, 'monto_anual') / 12),
      cobradoMes: porMes.find((m) => m.mes === mesActual).ingresos,
      atrasado: suma(pendientes.filter((p) => p.atrasada)),
      porCobrar: suma(pendientes),
      ingresos: suma(movimientos.filter((m) => m.tipo === 'ingreso')),
      egresos: suma(movimientos.filter((m) => m.tipo === 'egreso')),
      cobranza: vencidas.length ? Math.round((vencidas.filter((c) => c.pagada_en).length / vencidas.length) * 100) : 100,
      equipos: equipos.length,
      equiposEncendidos: equipos.filter((e) => e.activa).length,
      sinSenal: equipos.filter((e) => e.estado === 'sin señal').length,
      puntoEquilibrio: modeloFinanciero.puntoEquilibrio,
    },
    porMes,
    ingresosPorCategoria: porCategoria('ingreso'),
    egresosPorCategoria: porCategoria('egreso'),
    suscripcionesPorEstado: ['activa', 'por vencer', 'con atraso', 'vencida']
      .map((estado) => ({ estado, total: suscripciones.filter((s) => s.estado === estado).length })),
    equiposPorTipo: Object.keys(NOMBRES_TIPO).map((tipo) => {
      const del = equipos.filter((e) => e.tipo === tipo);
      return {
        tipo: NOMBRES_TIPO[tipo],
        instalados: del.length,
        enLinea: del.filter((e) => e.estado === 'en línea').length,
        apagados: del.filter((e) => e.estado === 'apagado').length,
        sinSenal: del.filter((e) => e.estado === 'sin señal').length,
      };
    }),
    clientes,
    ordenes,
    instaladores: db.prepare(`SELECT id, nombre, correo, estado FROM usuario WHERE rol = 'instalador' ORDER BY nombre`).all(),
    pendientes,
    movimientos: movimientos.slice(0, 300),
    kits,
    equipos,
    reglas: db.prepare('SELECT * FROM regla ORDER BY sensor, severidad').all()
      .map((r) => ({ ...r, nombre: iot.sensores[r.sensor]?.nombre ?? r.sensor })),
    modelo: modeloFinanciero,
  };
}

export function fichaCliente(db, clienteId) {
  const t = tablero(db);
  const cliente = t.clientes.find((c) => c.id === clienteId);
  if (!cliente) throw new ErrorHttp(404, 'Cliente no encontrado');
  return {
    cliente,
    equipos: t.equipos.filter((e) => e.cliente_id === clienteId),
    suscripciones: listarSuscripciones(db, clienteId),
    pagos: t.movimientos.filter((m) => m.cliente_id === clienteId && m.tipo === 'ingreso'),
  };
}
