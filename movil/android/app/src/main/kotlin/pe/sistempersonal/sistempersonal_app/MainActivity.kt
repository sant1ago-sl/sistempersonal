package pe.sistempersonal.sistempersonal_app

import android.content.Context
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMethodCodec
import java.io.ByteArrayOutputStream

class MainActivity : FlutterActivity() {
    private var volumenAnterior: Int? = null

    private companion object {
        const val PISO_VOLUMEN = 0.4 // fracción del volumen máximo de alarma
    }

    private val audio get() = getSystemService(Context.AUDIO_SERVICE) as AudioManager

    @Suppress("DEPRECATION")
    private val vibrador get() = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // La alarma solo funciona con la app abierta: la pantalla no se apaga mientras se monitorea.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sistempersonal/alarma")
            .setMethodCallHandler { llamada, resultado ->
                when (llamada.method) {
                    "subirVolumen" -> subirVolumen()
                    "restaurarVolumen" -> restaurarVolumen()
                    "vibrar" -> vibrar()
                    "pararVibracion" -> vibrador.cancel()
                    else -> return@setMethodCallHandler resultado.notImplemented()
                }
                resultado.success(null)
            }

        // Convierte un cuadro de video (YUV) a JPEG con el codificador de Android: unos 20 ms en vez de 300 ms.
        // Se hace en un hilo aparte para no trabar la pantalla.
        val cola = flutterEngine.dartExecutor.binaryMessenger.makeBackgroundTaskQueue()
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sistempersonal/camara", StandardMethodCodec.INSTANCE, cola)
            .setMethodCallHandler { llamada, resultado ->
                if (llamada.method == "jpegNv21") {
                    // El cuadro ya viene en NV21 (el formato que también lee ML Kit): solo hay que comprimirlo a JPEG.
                    try {
                        val ancho = llamada.argument<Int>("ancho")!!
                        val alto = llamada.argument<Int>("alto")!!
                        val bytes = llamada.argument<ByteArray>("bytes")!!
                        val calidad = llamada.argument<Int>("calidad") ?: 65
                        val salida = ByteArrayOutputStream()
                        YuvImage(bytes, ImageFormat.NV21, ancho, alto, null).compressToJpeg(Rect(0, 0, ancho, alto), calidad, salida)
                        resultado.success(salida.toByteArray())
                    } catch (e: Exception) {
                        resultado.error("jpeg", e.message, null)
                    }
                    return@setMethodCallHandler
                }
                if (llamada.method != "jpeg") return@setMethodCallHandler resultado.notImplemented()
                try {
                    val ancho = llamada.argument<Int>("ancho")!!
                    val alto = llamada.argument<Int>("alto")!!
                    val y = llamada.argument<ByteArray>("y")!!
                    val u = llamada.argument<ByteArray>("u")!!
                    val v = llamada.argument<ByteArray>("v")!!
                    val filaY = llamada.argument<Int>("filaY")!!
                    val filaUv = llamada.argument<Int>("filaUv")!!
                    val pasoUv = llamada.argument<Int>("pasoUv")!!
                    val calidad = llamada.argument<Int>("calidad") ?: 65
                    val nv21 = ByteArray(ancho * alto * 3 / 2)
                    if (filaY == ancho) {
                        System.arraycopy(y, 0, nv21, 0, ancho * alto)
                    } else {
                        for (fila in 0 until alto) System.arraycopy(y, fila * filaY, nv21, fila * ancho, ancho)
                    }
                    val base = ancho * alto
                    for (fila in 0 until alto / 2) {
                        var destino = base + fila * ancho
                        var origen = fila * filaUv
                        for (col in 0 until ancho / 2) {
                            nv21[destino] = v[origen]
                            nv21[destino + 1] = u[origen]
                            destino += 2
                            origen += pasoUv
                        }
                    }
                    val salida = ByteArrayOutputStream()
                    YuvImage(nv21, ImageFormat.NV21, ancho, alto, null).compressToJpeg(Rect(0, 0, ancho, alto), calidad, salida)
                    resultado.success(salida.toByteArray())
                } catch (e: Exception) {
                    resultado.error("jpeg", e.message, null)
                }
            }
    }

    // Respeta el volumen de alarma que eligió el usuario. Solo si está casi en silencio lo sube hasta un
    // mínimo audible, para que una alarma crítica no pase desapercibida, y luego lo devuelve.
    private fun subirVolumen() {
        val actual = audio.getStreamVolume(AudioManager.STREAM_ALARM)
        val piso = Math.round(audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) * PISO_VOLUMEN).toInt()
        if (actual >= piso) return
        if (volumenAnterior == null) volumenAnterior = actual
        fijarVolumen(piso)
    }

    private fun restaurarVolumen() {
        volumenAnterior?.let { fijarVolumen(it) }
        volumenAnterior = null
    }

    private fun fijarVolumen(nivel: Int) {
        try {
            audio.setStreamVolume(AudioManager.STREAM_ALARM, nivel, 0)
        } catch (e: SecurityException) {
            // Algunos modos "No molestar" no permiten cambiarlo: suena con el volumen actual.
        }
    }

    // Vibra en ciclos hasta que se cancele.
    @Suppress("DEPRECATION")
    private fun vibrar() {
        val patron = longArrayOf(0, 800, 200)
        val atributos = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrador.vibrate(VibrationEffect.createWaveform(patron, 0), atributos)
        } else {
            vibrador.vibrate(patron, 0, atributos)
        }
    }

    override fun onDestroy() {
        vibrador.cancel()
        restaurarVolumen()
        super.onDestroy()
    }
}
