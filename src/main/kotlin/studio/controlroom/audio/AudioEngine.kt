package studio.controlroom.audio

import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import javax.sound.sampled.AudioFileFormat
import javax.sound.sampled.AudioFormat
import javax.sound.sampled.AudioInputStream
import javax.sound.sampled.AudioSystem
import javax.sound.sampled.DataLine
import javax.sound.sampled.Mixer
import javax.sound.sampled.SourceDataLine
import javax.sound.sampled.TargetDataLine
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.roundToInt

/** A capture device as seen by the Java Sound API (WASAPI/DirectSound devices on Windows). */
data class AudioInput(val name: String, internal val info: Mixer.Info?)

/** Everything the view model needs from the audio layer; faked in tests. */
interface AudioBackend {
    fun listInputs(): List<AudioInput>
    fun startCapture(
        channelId: String,
        input: AudioInput,
        onBuffer: (ByteArray, Int, AudioFormat) -> Unit,
        onError: (String) -> Unit,
    )
    fun stopCapture(channelId: String)
    fun writeMonitor(buffer: ByteArray, length: Int, format: AudioFormat)
    fun closeMonitor()
    fun shutdown()
}

class AudioEngine : AudioBackend {
    private class Capture { @Volatile var running = true }

    private val captures = ConcurrentHashMap<String, Capture>()
    private var monitorLine: SourceDataLine? = null

    override fun listInputs(): List<AudioInput> = runCatching {
        AudioSystem.getMixerInfo().mapNotNull { info ->
            val mixer = AudioSystem.getMixer(info)
            val canCapture = mixer.targetLineInfo.any {
                it is DataLine.Info && TargetDataLine::class.java.isAssignableFrom(it.lineClass)
            }
            val pseudo = info.name.startsWith("Primary Sound Capture") ||
                info.name.startsWith("Port ") || info.name.contains("default", ignoreCase = true)
            if (canCapture && !pseudo) AudioInput(info.name.trim(), info) else null
        }.distinctBy { it.name }
    }.getOrDefault(emptyList())

    override fun startCapture(
        channelId: String,
        input: AudioInput,
        onBuffer: (ByteArray, Int, AudioFormat) -> Unit,
        onError: (String) -> Unit,
    ) {
        stopCapture(channelId)
        val mixer = runCatching { AudioSystem.getMixer(input.info) }.getOrElse {
            onError("Device unavailable"); return
        }
        var line: TargetDataLine? = null
        var format: AudioFormat? = null
        for (f in CAPTURE_FORMATS) {
            val info = DataLine.Info(TargetDataLine::class.java, f)
            if (!mixer.isLineSupported(info)) continue
            try {
                val l = mixer.getLine(info) as TargetDataLine
                l.open(f, chunkBytes(f) * 6)
                line = l
                format = f
                break
            } catch (_: Exception) {
                // Try the next format.
            }
        }
        if (line == null || format == null) {
            onError("Device is busy or blocked")
            return
        }
        val capture = Capture()
        captures[channelId] = capture
        val openLine = line
        val fmt = format
        thread(isDaemon = true, name = "capture-$channelId") {
            val buffer = ByteArray(chunkBytes(fmt))
            try {
                openLine.start()
                while (capture.running) {
                    val n = openLine.read(buffer, 0, buffer.size)
                    if (n > 0) onBuffer(buffer, n, fmt)
                }
            } catch (t: Throwable) {
                if (capture.running) onError(t.message ?: "Capture stopped")
            } finally {
                runCatching { openLine.stop(); openLine.close() }
            }
        }
    }

    override fun stopCapture(channelId: String) {
        captures.remove(channelId)?.running = false
    }

    @Synchronized
    override fun writeMonitor(buffer: ByteArray, length: Int, format: AudioFormat) {
        var line = monitorLine
        if (line == null || !line.format.matches(format)) {
            line?.let { runCatching { it.stop(); it.close() } }
            line = runCatching {
                AudioSystem.getSourceDataLine(format).apply {
                    open(format, chunkBytes(format) * 4)
                    start()
                }
            }.getOrNull()
            monitorLine = line
        }
        // Never block the capture thread: drop audio if the output is behind.
        if (line != null && line.available() >= length) line.write(buffer, 0, length)
    }

    @Synchronized
    override fun closeMonitor() {
        monitorLine?.let { runCatching { it.stop(); it.flush(); it.close() } }
        monitorLine = null
    }

    override fun shutdown() {
        captures.keys.toList().forEach(::stopCapture)
        closeMonitor()
    }

    companion object {
        private val CAPTURE_FORMATS = listOf(
            AudioFormat(48_000f, 16, 1, true, false),
            AudioFormat(44_100f, 16, 1, true, false),
            AudioFormat(48_000f, 16, 2, true, false),
            AudioFormat(44_100f, 16, 2, true, false),
        )

        /** ~20 ms of audio. */
        fun chunkBytes(f: AudioFormat): Int = (f.sampleRate / 50).toInt() * f.frameSize
    }
}

/** Per-channel processing applied to real audio before metering, monitoring and recording. */
data class ChannelDsp(
    val gain: Float = 1f,
    val mute: Boolean = false,
    val peakGuard: Boolean = false,
    val limiter: Boolean = false,
)

object Dsp {
    const val FLOOR_DB = -60f
    private const val GUARD_THRESHOLD = 0.5f // -6 dBFS
    private const val LIMIT_CEILING = 0.891f // -1 dBFS

    class Result(val peakDb: Float, val hadSignal: Boolean)

    /** Processes 16-bit little-endian PCM from [input] into [output]. */
    fun process(input: ByteArray, output: ByteArray, length: Int, dsp: ChannelDsp): Result {
        var peak = 0f
        var hadSignal = false
        var i = 0
        while (i + 1 < length) {
            val s = ((input[i + 1].toInt() shl 8) or (input[i].toInt() and 0xFF)).toShort().toInt()
            if (s != 0) hadSignal = true
            var x = if (dsp.mute) 0f else s / 32768f * dsp.gain
            if (dsp.peakGuard) x = guard(x)
            if (dsp.limiter) x = x.coerceIn(-LIMIT_CEILING, LIMIT_CEILING)
            x = x.coerceIn(-1f, 0.99997f)
            val a = abs(x)
            if (a > peak) peak = a
            val out = (x * 32768f).roundToInt().coerceIn(-32768, 32767)
            output[i] = (out and 0xFF).toByte()
            output[i + 1] = ((out shr 8) and 0xFF).toByte()
            i += 2
        }
        return Result(toDb(peak), hadSignal)
    }

    /** Soft-knee 4:1 compression above -6 dBFS. */
    fun guard(x: Float): Float {
        val a = abs(x)
        if (a <= GUARD_THRESHOLD) return x
        val shaped = GUARD_THRESHOLD + (a - GUARD_THRESHOLD) / 4f
        return if (x < 0) -shaped else shaped
    }

    fun toDb(linear: Float): Float =
        if (linear <= 0.001f) FLOOR_DB else (20f * log10(linear)).coerceAtLeast(FLOOR_DB)

    /** The same chain applied in the dB domain (used for demo levels). */
    fun processDb(db: Float, dsp: ChannelDsp): Float {
        if (dsp.mute) return FLOOR_DB
        var level = db + 20f * log10(dsp.gain)
        if (dsp.peakGuard && level > -6f) level = -6f + (level + 6f) / 4f
        if (dsp.limiter) level = level.coerceAtMost(-1f)
        return level.coerceIn(FLOOR_DB, 0f)
    }
}

/** Streams PCM to disk and finalizes it as a WAV file on [finish]. */
class TakeRecorder(val wavFile: File, private val format: AudioFormat) {
    private val partFile = File(wavFile.parentFile, wavFile.name + ".part")
    private val out = BufferedOutputStream(FileOutputStream(partFile))
    private var bytes = 0L
    private var closed = false

    @Synchronized
    fun write(buffer: ByteArray, length: Int) {
        if (closed) return
        out.write(buffer, 0, length)
        bytes += length
    }

    @Synchronized
    fun finish(): File? {
        if (closed) return null
        closed = true
        out.close()
        if (bytes == 0L) {
            partFile.delete()
            return null
        }
        FileInputStream(partFile).use { input ->
            AudioInputStream(input, format, bytes / format.frameSize).use {
                AudioSystem.write(it, AudioFileFormat.Type.WAVE, wavFile)
            }
        }
        partFile.delete()
        return wavFile
    }
}
