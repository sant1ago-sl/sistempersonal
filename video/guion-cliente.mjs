// Video 1: vista de la familia (web). Unos 60 segundos.
import { join } from 'node:path';
const NAV = 'aside button, nav button, nav a';
let analizador, celular;

export const guion = {
  // El análisis de esqueleto tarda en cargar el modelo: se enciende y se espera antes de empezar a grabar.
  preparar: async (c) => {
    analizador = c.comando(c.PYTHON_CAMARA, ['analizar.py', '--servidor', c.base, '--correo', 'cliente@demo.pe', '--clave', 'demo1234'], join(c.aqui, '../camara'), 'analisis');
    await c.esperar(14000);
  },
  salida: 'demo-cliente.mp4',
  titulo: ['SistemPersonal', 'Vista de la familia'],
  pasos: [
    {
      texto: 'Presentamos SistemPersonal, tecnología que cuida. Esta es la vista de la familia.',
      acciones: async (c) => {
        await c.esperar(2300);
        await c.tarjeta('', '', false);
        await c.esperar(700);
        await c.escribir({ selector: 'input[name=correo]' }, 'cliente@demo.pe');
        await c.escribir({ selector: 'input[name=clave]' }, 'demo1234');
        await c.clic({ texto: 'Ingresar al panel' });
      },
    },
    {
      texto: 'Desde un solo panel, la familia ve en vivo el pulso, el oxígeno, la presión y la temperatura del paciente.',
      acciones: async (c) => { await c.esperar(1500); },
    },
    {
      texto: 'Si ocurre algo grave, salta una alarma crítica con sirena. Y se puede quitar con un solo toque.',
      acciones: async (c) => {
        await c.clic({ texto: 'infarto' });
        const visible = await c.esperarVisible('.alarma .quitar', 14000);
        if (visible) c.marcas.sirena_ini1 = visible;
        await c.esperar(1800);
      },
    },
    {
      texto: 'También hay avisos preventivos, para actuar antes de que sea grave.',
      acciones: async (c) => {
        await c.clic({ selector: '.alarma .quitar' });
        c.marca('sirena_fin1');
        await c.esperar(600);
        await c.clic({ texto: 'pulso elevado' });
      },
    },
    {
      texto: 'Las cámaras de seguridad detectan caídas analizando el esqueleto de la persona, y avisan al instante.',
      acciones: async (c) => {
        await c.clic({ selector: NAV, texto: 'Cámaras' });
        // El "celular" manda el video de una caída de prueba; el análisis dibuja el esqueleto.
        celular = c.comando(c.PYTHON_CAMARA, [join(c.aqui, 'celular_falso.py'), c.base, join(c.aqui, '../web/public/videos/cam2-caida.mp4'), 'cliente@demo.pe', 'demo1234'], undefined, 'celular');
      },
    },
    {
      texto: 'Aquí se ve el esqueleto, y la alarma salta cuando la persona cae.',
      acciones: async (c) => {
        await c.desplazar({ selector: '.celular canvas' });
        const visible = await c.esperarVisible('.alarma .quitar', 16000);
        if (visible) c.marcas.sirena_ini2 = visible;
        await c.esperar(2200);
      },
    },
    {
      texto: 'Y un reporte semanal o mensual, listo para llevar al médico.',
      acciones: async (c) => {
        if (await c.evaluar("!!document.querySelector('.alarma .quitar') && document.querySelector('.alarma .quitar').offsetParent !== null")) {
          await c.clic({ selector: '.alarma .quitar' });
          c.marca('sirena_fin2');
        }
        await c.clic({ selector: NAV, texto: 'Reporte médico' });
        await c.esperar(2500);
      },
    },
    {
      texto: 'SistemPersonal: la tranquilidad de estar presente, aunque no puedas estar al lado. Demostración con datos simulados. No es un dispositivo médico.',
      acciones: async (c) => {
        await c.esperar(1200);
        await c.subtitulo('');
        await c.tarjeta('SistemPersonal', 'Datos simulados · No es un dispositivo médico', true);
      },
    },
  ],
  alTerminar: async () => { analizador?.kill(); celular?.kill(); },
};
