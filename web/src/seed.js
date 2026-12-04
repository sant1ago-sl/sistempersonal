// Datos de ejemplo para la demo (clientes ficticios). Borra la base anterior.
import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { abrirBase, rutaBase } from './db.js';
import { asignarKit, crearKit, crearUsuario } from './servicios.js';
import { automatizar, pagarCuota } from './empresa.js';
import { crearOrden } from './instalaciones.js';
import { crearHistorialDeEjemplo } from './historial-ejemplo.js';

export function sembrar(db) {

  crearUsuario(db, { nombre: 'Equipo SistemPersonal', correo: 'admin@demo.pe', clave: 'demo1234', rol: 'admin' });

  // [nombre, correo, serie, días desde la instalación, cobro automático]
  const ejemplos = [
    ['Cliente de ejemplo', 'cliente@demo.pe', 'SP-0001', 75, true],
    ['Cliente de ejemplo 2', 'cliente2@demo.pe', 'SP-0003', 45, true],
    ['Cliente de ejemplo 3', 'cliente3@demo.pe', 'SP-0004', 100, false],
  ];
  for (const [nombre, correo, serie, dias, automatico] of ejemplos) {
    const cliente = crearUsuario(db, { nombre, correo, clave: 'demo1234' });
    const kit = crearKit(db, serie);
    asignarKit(db, kit.id, cliente, Date.now() - dias * 86_400_000);
    db.prepare('UPDATE suscripcion SET cobro_automatico = ? WHERE kit_id = ?').run(automatico ? 1 : 0, kit.id);
    if (!automatico) {
      // Solo pagó la primera cuota: sirve para mostrar un atraso.
      const primera = db.prepare(
        'SELECT c.id, c.vence FROM cuota c JOIN suscripcion s ON s.id = c.suscripcion_id WHERE s.kit_id = ? AND c.numero = 1'
      ).get(kit.id);
      pagarCuota(db, primera.id, primera.vence);
    }
    crearHistorialDeEjemplo(db, kit.id, dias);
  }
  const libre = crearKit(db, 'SP-0002');

  // Un técnico y una instalación ya pagada que lo espera: sirve para mostrar el flujo completo.
  crearUsuario(db, { nombre: 'Técnico de ejemplo', correo: 'tecnico@demo.pe', clave: 'demo1234', rol: 'instalador' });
  crearOrden(db, {
    nombre: 'Familia Torres', correo: 'cliente4@demo.pe', clave: 'demo1234', direccion: 'Av. Los Olivos 123, Lima',
    kit: crearKit(db, 'SP-0005'),
  });
  automatizar(db);

  return libre;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const sufijo of ['', '-wal', '-shm']) rmSync(`${rutaBase()}${sufijo}`, { force: true });
  const libre = sembrar(abrirBase());
  console.log('Datos de ejemplo creados.');
  console.log('  Cliente: cliente@demo.pe / demo1234');
  console.log('  Empresa: admin@demo.pe / demo1234');
  console.log('  Técnico: tecnico@demo.pe / demo1234 (tiene una instalación pendiente: Familia Torres, cliente4@demo.pe / demo1234)');
  console.log(`  Kit sin vincular: serie ${libre.serie}, código ${libre.codigoActivacion}`);
}
