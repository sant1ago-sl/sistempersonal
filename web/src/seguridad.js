import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const hash = (texto) => createHash('sha256').update(texto).digest('hex');
export const aleatorio = (bytes = 24) => randomBytes(bytes).toString('hex');

export function cifrarClave(clave) {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${scryptSync(clave, sal, 32).toString('hex')}`;
}

export function verificarClave(clave, guardada) {
  const [sal, esperado] = guardada.split(':');
  return timingSafeEqual(scryptSync(clave, Buffer.from(sal, 'hex'), 32), Buffer.from(esperado, 'hex'));
}

export function crearSesion(db, usuarioId, ahora = Date.now()) {
  const token = aleatorio();
  db.prepare('INSERT INTO sesion (token_hash, usuario_id, expira) VALUES (?, ?, ?)')
    .run(hash(token), usuarioId, ahora + 7 * 86_400_000);
  return token;
}

export function usuarioDeSesion(db, token, ahora = Date.now()) {
  if (!token) return null;
  return db.prepare(
    `SELECT u.id, u.nombre, u.correo, u.rol FROM sesion s JOIN usuario u ON u.id = s.usuario_id
     WHERE s.token_hash = ? AND s.expira > ? AND u.estado = 'activo'`
  ).get(hash(token), ahora) ?? null;
}
