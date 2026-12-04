// Video 2: vista de la empresa (web). Unos 60 segundos.
const NAV = 'aside button, nav button, nav a';

export const guion = {
  salida: 'demo-admin.mp4',
  entrada: 'admin',
  titulo: ['SistemPersonal', 'Software de la empresa'],
  pasos: [
    {
      texto: 'Esta es la vista de la empresa: el software de administración de SistemPersonal.',
      acciones: async (c) => {
        await c.esperar(2300);
        await c.tarjeta('', '', false);
        await c.esperar(700);
        await c.escribir({ selector: 'input[name=correo]' }, 'admin@demo.pe');
        await c.escribir({ selector: 'input[name=clave]' }, 'demo1234');
        await c.clic({ texto: 'Ingresar' });
      },
    },
    {
      texto: 'El panel muestra el negocio de un vistazo: clientes activos, cobros y equipos encendidos.',
      acciones: async (c) => { await c.esperar(1500); },
    },
    {
      texto: 'Las estadísticas resumen ingresos, egresos y cobranza en tablas y gráficos.',
      acciones: async (c) => { await c.clic({ selector: NAV, texto: 'Estadísticas' }); await c.esperar(1500); },
    },
    {
      texto: 'Para un cliente nuevo, se registra su pago y se crea una orden de instalación.',
      acciones: async (c) => {
        await c.clic({ selector: NAV, texto: 'Clientes' });
        await c.escribir({ selector: 'form input[name=nombre]' }, 'Familia Vega');
        await c.escribir({ selector: 'form input[name=correo]' }, 'vega@demo.pe');
        await c.escribir({ selector: 'form input[name=direccion]' }, 'Av. Brasil 900, Lima');
        await c.clic({ texto: 'Registrar pago y crear orden' });
        await c.esperarVisible('pre.claves', 5000);
      },
    },
    {
      texto: 'El técnico recibe la orden, instala y activa los equipos. Solo entonces comienza la suscripción.',
      acciones: async (c) => { await c.clic({ selector: NAV, texto: 'Instalaciones' }); await c.esperar(2000); },
    },
    {
      texto: 'Cobranza y caja registran cada cuota y cada movimiento de dinero.',
      acciones: async (c) => {
        await c.clic({ selector: NAV, texto: 'Cobranza' });
        await c.esperar(1800);
        await c.clic({ selector: NAV, texto: 'Caja' });
      },
    },
    {
      texto: 'Y la empresa nunca ve las cámaras, las alertas ni los signos de los pacientes. Eso es solo de cada familia.',
      acciones: async (c) => { await c.clic({ selector: NAV, texto: 'Panel' }); await c.esperar(1500); },
    },
    {
      texto: 'SistemPersonal: gestión simple para una empresa que cuida. Demostración con datos simulados.',
      acciones: async (c) => {
        await c.esperar(1200);
        await c.subtitulo('');
        await c.tarjeta('SistemPersonal', 'Datos simulados · Demostración', true);
      },
    },
  ],
};
