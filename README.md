# SistemPersonal: MVP

Monitoreo en vivo del kit (estaciones IoT y simulador médico): app del cliente, panel del equipo,
API de ingesta, estadísticas y alertas. Requiere Node 24 o superior. No necesita `npm install`.

## Contexto y demostración

SistemPersonal es un MVP para familias que cuidan en casa a un familiar delicado y no pueden estar con él todo el tiempo.
Un kit de sensores y una cámara envían datos al sistema: la familia ve los signos vitales, las alertas
preventivas y críticas, la cámara con detección de caídas y un reporte para llevar al médico. La empresa
administra la caja, los clientes y las instalaciones, **sin acceso a datos del paciente**. Todos los datos son
simulados y el sistema **no es un dispositivo médico**.

Videos breves de la versión web (voz sintética, ~1 min cada uno; en GitHub se abren con un clic y se reproducen en la misma página):

- [Demo del cliente (familia)](docs/videos/demo-cliente.mp4): signos en vivo, alarma crítica, alerta preventiva, cámara con esqueleto y caída, reporte.
- [Demo de administración (empresa)](docs/videos/demo-admin.mp4): panel, estadísticas, nuevo cliente con orden de instalación, instalaciones y caja.

Los clips de caídas usados en la demo son del UR Fall Detection Dataset (CC BY-NC-SA 4.0, uso académico); ver `web/public/videos/CREDITOS.md`.

## Carpetas

| Carpeta | Qué es |
|---|---|
| `web/` | Servidor (API y simulador), app web de la familia y software web de la empresa |
| `movil/` | **App del cliente** (Android, Flutter): paciente en vivo, alarma, alertas, reporte |
| `app-empresa/` | **App de la empresa** (Android, Flutter): administrador (caja, clientes, instalaciones) e instalador (activa los equipos) |
| `camara/` | Python: detecta de pie, sentado, acostado y caídas con el esqueleto de la imagen |

Los comandos `npm` se ejecutan desde la raíz. Flutter y el SDK de Android son herramientas y
quedan en `C:\Users\santi\develop`.

## Cómo correr la demo

```
npm run seed   # datos de ejemplo (borra la base anterior; con el servidor apagado)
npm start      # servidor y simulador de sensores
npm test       # pruebas
```

| Qué | Dirección | Usuario / contraseña |
|---|---|---|
| App del cliente | http://localhost:3000 | cliente@demo.pe / demo1234 |
| Software de la empresa | http://localhost:3000/admin | admin@demo.pe / demo1234 |
| Instalador (solo en la app de la empresa) | | tecnico@demo.pe / demo1234 |

Desde el celular, usa la dirección que imprime `npm start` (misma red Wi-Fi).
`SIMULADOR=0` apaga el simulador, para recibir solo datos por `POST /api/ingesta`.

## App Android (Flutter)

Está en `movil/`. Como el proyecto está en OneDrive, si la compilación falla por archivos
bloqueados, pausa la sincronización de OneDrive mientras compilas.
Es solo para la familia: paciente en vivo, alarma con sonido y vibración, alertas, reporte y kit.
Usa la misma API, así que `npm start` debe estar corriendo. No muestra video de cámaras todavía.

1. Una sola vez: `movil\instalar-android.ps1` (hay que aceptar las licencias de Google).
2. En el celular, activa la depuración USB y conéctalo.
3. `movil\instalar-en-celular.ps1`.

Por cable, la dirección del servidor es `http://localhost:3000`. Si se desconecta el cable, la app
avisa que no hay conexión. Con Wi-Fi, usa la dirección que imprime `npm start`.
La alarma crítica es una sirena continua con vibración, fuerte pero no estridente. En Android usa el canal de
alarma y **respeta el volumen que eligió el usuario**; solo si está casi en silencio lo sube hasta el 40 % para que
no pase desapercibida, y lo devuelve al quitarla. Algunos modos "No molestar" pueden limitarlo.
La alarma suena solo con la app abierta (la pantalla queda encendida); no hay notificaciones push.

## Diseño

Sigue la plantilla de Figma Make del equipo (carpeta `SistemPersonal Project`): barra lateral,
tarjetas y fuente DM Sans, con los colores del logo (azul marino y verde azulado) (se descarga de Google Fonts; sin internet usa la del sistema).
El logo (`web/public/icono.svg`) es un redibujo en vector del original; reemplázalo si tienen el archivo oficial.
No se copiaron el método de pago con tarjeta ni los datos fijos de ejemplo.

Los rangos de 6 h, 24 h y 7 días del gráfico solo muestran el tiempo que la demo lleva registrando.

## Quién ve qué

| | Cliente | Administrador | Instalador |
|---|---|---|---|
| Signos del paciente, cámaras, alertas y simulación | Sí | **No** | **No** |
| Crear clientes y órdenes de instalación, asignar técnicos | No | Sí | No |
| Tomar una orden, activar equipos y completarla | No | No | Sí (solo las suyas o las libres) |
| Apagar o encender equipos de un cliente | No | Sí | No |
| Flujo de caja, fichas e historial de pagos de todos | No | Sí | No |
| Sus propias cuotas | Sí | No aplica | No aplica |

Todo se exige en el servidor, no solo en las pantallas. Una cuenta de empresa no entra a la app del cliente ni al revés.

Todo está en una base de datos; cada registro lleva su cliente y cada cliente solo ve lo suyo.

## Software de la empresa

Secciones: Panel, Estadísticas, Clientes, Cobranza, Caja, Kits y Configuración. Se actualiza solo cada 4 s.

Automático (al encender el servidor y cada minuto):
- Registra los costos fijos del presupuesto de cada mes desde la primera instalación.
- Registra las cuotas vencidas de los clientes con cobro automático. **Es simulado: no mueve dinero.**
- "Nuevo cliente" registra el pago del kit y la instalación, reserva un kit y crea la orden de instalación (ver abajo).

Apagar un equipo (o todos los de un cliente) lo muestra como "EQUIPO APAGADO" en la app del cliente.
El atraso en pagos **no** apaga equipos solo: cortar el monitoreo de un paciente debe decidirlo una persona.

Montos sin IGV. Supuesto: kit e instalación se cobran al crear la orden, porque el cliente ya pagó.

## Instalación por el técnico

1. **Administrador**: "Nuevo cliente" (web `/admin` o app de la empresa). Registra el pago, reserva el kit y crea la orden. El cliente recibe su correo y contraseña, pero todavía no tiene equipos ni suscripción.
2. **Instalador** (app de la empresa): ve las órdenes libres o asignadas a él, toma una, activa los equipos del kit (uno por uno o todos) y comprueba que cada uno ya envía datos.
3. **Completar**: solo se permite con los 5 equipos encendidos **y enviando datos**. Entonces el kit queda instalado, empieza la suscripción (12 cuotas) y se registra el costo de materiales.
4. **Cliente**: mientras espera ve "Instalación pendiente" o "en curso"; al completarse aparecen sus equipos.

El administrador también puede crear técnicos y asignarles una orden. El instalador ve el nombre y la dirección del cliente y el estado de los equipos; nunca sus lecturas, alertas ni cámaras.

## Guion de demostración

1. Cliente: en la pantalla principal, "Simular infarto": salta la alarma (toca la pantalla una vez para el sonido).
2. "Atender alarma" la silencia; "✕ Quitar alarma" la retira al instante.
3. Cliente: "Entrar a la cámara" reproduce una caída.
4. Empresa: Panel y Estadísticas.
5. Empresa: Clientes → "Ver ficha" → "Apagar todos": la app del cliente muestra los equipos apagados.
6. Empresa: "Nuevo cliente" (con dirección). Instalador (app de la empresa, `tecnico@demo.pe`): tomar la orden, "Activar todos los equipos" y "Completar instalación". Después el cliente entra con las credenciales que mostró el administrador.

La simulación se reinicia al reiniciar el servidor.

## Paciente: alertas y reporte médico

- Signos simulados: frecuencia cardiaca, SpO2, presión arterial y temperatura corporal.
- Dos niveles: **preventivo** (franja ámbar, un tono suave) y **crítico** (franja roja, alarma continua).
- Situaciones: pulso elevado, presión elevada, febrícula y oxígeno algo bajo (preventivas); infarto, paro,
  pulso muy bajo, falta de oxígeno, crisis de presión, fiebre alta y caída (críticas).
- "Reporte médico": semana, mes o 3 meses, con gráficos, tabla diaria y alertas; se imprime o se guarda en PDF o CSV.
- El historial previo a hoy es **inventado** por `npm run seed` para la demo.
- Los umbrales son de demostración. Un médico debe definirlos antes de cualquier uso real.

## Cámara en vivo del celular

El celular hace de cámara: la página `/transmitir` toma su cámara y manda unos 5 cuadros por segundo al
servidor; la familia los ve en vivo en Cámaras. Solo la ve el cliente dueño (la empresa recibe 403).
El servidor guarda únicamente el último cuadro, en memoria: no graba nada.

1. `npm start`, con el celular conectado por USB y la depuración USB activada.
2. `camara-celular.ps1` (la primera vez baja `adb`): conecta el celular y abre la página en Chrome.
3. En el celular: inicia sesión con la cuenta del cliente y toca "Iniciar cámara".
4. En la laptop: http://localhost:3000, sección Cámaras.

Solo funciona con `localhost` por el cable (Chrome no da la cámara en `http://` normal por Wi-Fi).
Deja el celular fijo, con la pantalla encendida y cargando. Los botones "Simular caída" y
"Paciente de pie" de esa tarjeta prueban la alarma: **no hay detección real de caídas en la imagen**.

## Detección de postura y caídas (Python)

Está en `camara/`. Usa el **esqueleto** de cada persona (MediaPipe) y reglas matemáticas sobre sus medidas:

- **Ángulo del tronco con el suelo**: 90° es recto. Una persona sana está cerca de 90°; una persona mayor suele estar en 75° a 85° por la joroba. Por eso el sistema **aprende la postura habitual de cada persona** (la mediana de sus últimos 30 s de pie o sentada) y mide todo contra ella, no contra una recta ideal. También mide cuánto sale la cabeza hacia delante y marca "encorvado" (solo si está de pie).
- **Postura**: de pie, sentado, acostado, inclinado o no se ve, con votación de 0.7 s para que no parpadee. La separación cadera-tobillo se mide en "troncos", así no depende de qué tan lejos esté la persona.
- **Caída**: es un cambio brusco, no una postura. El tronco se tiende al menos 40° en menos de 1.5 s (y pasa de 45° y de 30° sobre su postura habitual), la cadera baja al menos 0.6 troncos y la persona sigue tendida, o deja de verse, durante 2 s. Acostarse despacio, sentarse rápido o agacharse a atar un zapato no la activan; una persona encorvada de siempre tampoco da falsa alarma.
- **Varias personas**: a cada una se le asigna un número (P1, P2...) y se la sigue de un cuadro al siguiente, con un detector por persona. Si una cae, se avisa cuál, aunque las demás estén bien. Se descartan los fantasmas (sillas, abrigos) y los esqueletos repetidos.
- **Calidad de captación**: sube el contraste si hay poca luz, agranda imágenes chicas, suaviza el temblor de los puntos y, en cuadros anchos (como 16:9), mira además por recortes con superposición para ver mejor a personas lejanas. Se puede elegir un modelo más preciso con `--modelo heavy`.

Probado: `npm run test:camara` (35 pruebas con esqueletos sintéticos) y los 4 videos reales (2 caídas detectadas a los 3.3 s y 3.4 s, 2 videos normales sin falsa alarma). Con 3 personas en un mismo cuadro (3 videos reales juntos) se alertó solo a la que cayó. Con la app instalada en un celular real, el análisis de la caída hizo sonar la alarma en unos 6 s.

```
camara\instalar.ps1                                  # una sola vez
%USERPROFILE%\develop\camara-venv\Scripts\python.exe camara\analizar.py --video web\public\videos\cam2-caida.mp4 --salida anotado.mp4
%USERPROFILE%\develop\camara-venv\Scripts\python.exe camara\analizar.py --webcam 0
%USERPROFILE%\develop\camara-venv\Scripts\python.exe camara\analizar.py --servidor http://localhost:3000 --correo cliente@demo.pe --clave demo1234
```

Atajo para la demo (con el servidor encendido): `npm run analisis`. Usa el modelo más preciso (heavy) y la cuenta `cliente@demo.pe`.

Opciones útiles: `--modelo lite|full|heavy`, `--personas 6` (máximo a seguir), `--mosaico si|no|auto`, `--sin-mejora`.

Con `--servidor` toma los cuadros de la cámara del celular, les dibuja el esqueleto y los devuelve: la familia ve en Cámaras
(web y app) cuántas personas hay y la postura. Si alguien cae, salta la alarma crítica en la web y en la app del celular
(una vez por caída; si la familia la quita y la persona sigue en el suelo, no vuelve a sonar hasta que se levante y caiga de nuevo).

Límites: las reglas se ajustaron con 4 videos de un solo conjunto de datos y esqueletos sintéticos; la postura "sentado" se
validó con un video y la joroba solo con esqueletos sintéticos. **No están validadas con adultos mayores reales** ni sirven
para decisiones médicas. Necesita unos 5 cuadros por segundo o más; con mosaico (cuadros anchos) cada cuadro tarda más, así
que conviene bajar la resolución o usar `--modelo lite`. Una silla u objeto puede aparecer un momento como persona; no
dispara alarma porque no cae. La alerta llega al celular con la app abierta (sirena, vibración y franja); no hay notificación
con la app cerrada. En esta fase todo corre en local; un despliegue en la nube (con HTTPS la cámara del celular funcionaría
sin cable) queda para el final.

## Cámaras de prueba

Cada kit tiene 2 cámaras (Entrada y Silla). Al **entrar a una cámara** se reproduce su caída y en unos 4 s
salta la alarma crítica. "Paciente de pie" vuelve al bucle normal.

- Los videos son grabaciones de prueba del UR Fall Detection Dataset, con licencia **solo no comercial**
  (ver `web/public/videos/CREDITOS.md`). Cítalo en la exposición.
- No hay detección real: el video acompaña a un dato 1 (caída) o 0 del simulador.
- La alarma llega al celular solo con la app abierta y la pantalla encendida; no hay notificaciones push.
- Las cámaras no figuran en la inversión ni en los costos del modelo financiero.

## Supuestos por confirmar con el equipo

Todos están en `web/config.js`.

- El simulador médico entra al sistema y reporta frecuencia cardiaca y SpO2.
- Las estaciones IoT reportan temperatura y corriente.
- Umbrales de equipos: 30 °C y 2.5 A (de la plantilla de Figma), más sus niveles preventivos o críticos; 50 a 120 lpm, SpO2 mínima 92 %; 3 lecturas seguidas.
- Envío cada 2 s (pensado para la demo).
- Suscripción en 12 cuotas de S/ 37.50 sin IGV; la primera vence el día de la instalación.

## Dos apps Android

- Cliente: `movil/` (siguiendo la sección "App Android" de arriba). Tiene una pestaña **Cámaras** con aspecto de cámara de seguridad: las dos cámaras de prueba (con el video de una persona que cae), la cámara de este celular y la transmisión con esqueleto.
- **Cámara de este celular**: botón "Usar este celular" con cámara trasera o **selfie**, a pantalla completa ("Agrandar": se gira y se acerca con dos dedos). Con "Enviar al sistema" manda su video (unos 3 cuadros por segundo, a 720p) y, si corre `npm run analisis`, la app muestra el **esqueleto en vivo** sobre la imagen, con la postura y cuántas personas hay. Si solo se ve la parte de arriba (selfie en la mano), lo avisa: hay que alejarse o apoyar el celular para ver el cuerpo entero, porque sin las caderas no se puede juzgar una caída.
- Compilar e instalar: `powershell -ExecutionPolicy Bypass -File compilar-app.ps1` (o `... compilar-app.ps1 app-empresa`). Compila en una copia fuera de OneDrive, que si no rompe la compilación.
- Empresa: `app-empresa/`, con `app-empresa\instalar-en-celular.ps1`. El administrador ve resumen, instalaciones, clientes y caja; el instalador, sus órdenes.
- Se instalan a la vez (paquetes distintos). Para renombrar `movil/` a `app-cliente/` hay que cerrar antes el IDE, que tiene la carpeta abierta.

## Límites del MVP

- Los escenarios "infarto" y "paro cardiaco" son valores inventados para la demo. El sistema alarma por umbrales; no diagnostica.
- Los botones de simulación están en la app del cliente solo porque es una demo.
- Todos los datos son simulados. No es un dispositivo médico ni sirve para decisiones clínicas.
- Es para demo en red local: HTTP sin cifrar, contraseñas de ejemplo y sin límite de intentos de ingreso.
- No hay programa para hardware real, notificaciones push con la app cerrada, pagos en línea,
  facturación, edición o baja de registros, ni recuperación de contraseña.
- Con envío cada 2 s se generan unas 260 000 lecturas por kit al día. Ese volumen no se ha
  validado contra el costo de S/ 3 por cliente al mes.
