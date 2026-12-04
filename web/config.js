// Único lugar para cifras y parámetros. Los montos del modelo van sin IGV.
// Lo marcado [CONFIRMAR] es un supuesto del MVP, no un dato aprobado por el equipo.

export const negocio = {
  // Cifras del modelo financiero (hoja Supuestos). El Excel manda.
  kitCentimos: 450_00,
  instalacionCentimos: 100_00,
  suscripcionAnualCentimos: 450_00,
  cuotasPorSuscripcion: 12, // 12 cuotas de S/ 37.50
  igv: 0.18,
  costoNubePorClienteMesCentimos: 3_00,
  diasAvisoPorVencer: 30, // [CONFIRMAR]
};

export const iot = {
  // 2 s es para que la demo se vea en vivo. En producción este valor multiplica el volumen
  // de datos y hay que revisarlo contra el costo de S/ 3 por cliente al mes. [CONFIRMAR]
  intervaloSegundos: 2,
  // minFisico/maxFisico: fuera de ese rango la lectura se descarta. [CONFIRMAR sensores]
  sensores: {
    temperatura: { estacion: 'iot', nombre: 'Temperatura', unidad: '°C', decimales: 1, minFisico: -40, maxFisico: 125 },
    corriente: { estacion: 'iot', nombre: 'Corriente', unidad: 'A', decimales: 2, minFisico: 0, maxFisico: 30 },
    frecuencia: { estacion: 'simulador', nombre: 'Frecuencia cardiaca', unidad: 'lpm', decimales: 0, minFisico: 0, maxFisico: 300 },
    spo2: { estacion: 'simulador', nombre: 'SpO2', unidad: '%', decimales: 0, minFisico: 0, maxFisico: 100 },
    presion_sis: { estacion: 'simulador', nombre: 'Presión sistólica', unidad: 'mmHg', decimales: 0, minFisico: 0, maxFisico: 300 },
    presion_dia: { estacion: 'simulador', nombre: 'Presión diastólica', unidad: 'mmHg', decimales: 0, minFisico: 0, maxFisico: 200 },
    temp_corporal: { estacion: 'simulador', nombre: 'Temperatura corporal', unidad: '°C', decimales: 1, minFisico: 25, maxFisico: 45 },
    // La cámara no envía video: solo 1 si detecta una caída y 0 si no.
    caida: { estacion: 'camara', nombre: 'Detección de caída', unidad: '', decimales: 0, minFisico: 0, maxFisico: 1,
      evento: 'Posible caída del paciente detectada' },
  },
  // Dos niveles: 'advertencia' (preventiva) y 'critica'. Se editan desde el software de la empresa.
  // Valores de demostración, NO son criterio médico: un médico debe definirlos. [CONFIRMAR]
  reglasIniciales: [
    ['temperatura', 'advertencia', null, 30], ['temperatura', 'critica', null, 36],
    ['corriente', 'advertencia', null, 2.3], ['corriente', 'critica', null, 2.5],
    ['frecuencia', 'advertencia', 55, 100], ['frecuencia', 'critica', 50, 120],
    ['spo2', 'advertencia', 95, null], ['spo2', 'critica', 92, null],
    ['presion_sis', 'advertencia', 95, 135], ['presion_sis', 'critica', 85, 180],
    ['presion_dia', 'advertencia', null, 85], ['presion_dia', 'critica', null, 120],
    ['temp_corporal', 'advertencia', null, 37.5], ['temp_corporal', 'critica', 35, 38.5],
    ['caida', 'critica', null, 0.5, 2],
  ].map(([sensor, severidad, umbralMin, umbralMax, consecutivas = 3]) =>
    ({ sensor, severidad, umbralMin, umbralMax, consecutivas })),
  ventanasSegundos: [60, 3600, 86400],
  completitudMinima: 0.8, // [CONFIRMAR]
  toleranciaRelojSegundos: 5, // margen para relojes ligeramente adelantados
  antiguedadMaximaDias: 30, // lecturas guardadas sin conexión que aún se aceptan
  retencionDias: { cruda: 90, ventana60: 30, ventana3600: 365 }, // ventana de 1 día: sin límite
  desfaseHorarioHoras: -5, // Perú: los días se cortan a medianoche local
};

// Valores que genera el simulador de la demo: [reposo, falla, ruido].
export const demo = {
  temperatura: [26.5, 38, 0.4],
  corriente: [1.8, 3.4, 0.1],
  frecuencia: [76, 142, 2],
  spo2: [98, 85, 0.5],
  presion_sis: [118, 190, 1.2],
  presion_dia: [76, 122, 0.8],
  temp_corporal: [36.6, 39.4, 0.04],
};

// Situaciones simuladas del paciente: sensor → [objetivo, ruido]. Son valores inventados.
export const escenariosPaciente = {
  pulso_elevado: { frecuencia: [108, 2] },
  presion_elevada: { presion_sis: [146, 2], presion_dia: [91, 1] },
  febricula: { temp_corporal: [37.9, 0.04] },
  oxigeno_bajo: { spo2: [93.4, 0.2] },
  infarto: { frecuencia: [165, 7], spo2: [84, 0.6], presion_sis: [92, 1] },
  paro: { frecuencia: [0, 0], spo2: [70, 0.8], presion_sis: [45, 3], presion_dia: [25, 2] },
  bradicardia: { frecuencia: [42, 1] },
  hipoxia: { spo2: [85, 0.5] },
  crisis_hipertensiva: { presion_sis: [192, 3], presion_dia: [125, 1.5] },
  fiebre_alta: { temp_corporal: [39.4, 0.06] },
};

// Presupuesto operativo anual en soles (hoja Supuestos). El Excel manda.
export const costosFijosAnuales = {
  'Mano de obra directa (4 operarios)': 72767.04,
  'Mano de obra indirecta': 47328.16,
  'Luz, agua e internet': 9000,
  'Alquiler del taller': 18000,
  'Sueldo del gerente': 32538.11,
  'Marketing': 80000,
  'Jefe de marketing y ventas': 29580.10,
};
export const materialesPorKitCentimos = 95_00 + 15_00; // directos + indirectos

// Cifras congeladas del Laboratorio 13: [año, flujo, acumulado], en soles.
export const modeloFinanciero = {
  inversionTotal: 173922.93,
  prestamo: 60000, // supuesto del equipo, por confirmar
  puntoEquilibrio: 340, // clientes en 2027
  clientesPlan2027: 960,
  economico: [
    ['2026', -173922.93, -173922.93], ['2027', 390376.42, 216453.49], ['2028', 128708.62, 345162.11],
    ['2029', 148629.10, 493791.21], ['2030', 169114.99, 662906.20], ['2031', 345848.31, 1008754.51],
  ],
  financiero: [
    ['2026', -113922.93, -113922.93], ['2027', 325109.90, 211186.97], ['2028', 128708.62, 339895.59],
    ['2029', 148629.10, 488524.69], ['2030', 169114.99, 657639.68], ['2031', 345848.31, 1003487.99],
  ],
};
