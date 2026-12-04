package studio.controlroom.platform

import java.awt.Desktop
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.prefs.Preferences

/** OS integration: camera discovery, privacy settings, folders, saved settings. */
interface PlatformServices {
    fun listCameras(): List<String>
    fun openMicrophonePrivacySettings()
    fun openCameraPrivacySettings()
    fun recordingsFolder(): File
    fun openFolder(folder: File)
    fun freeSpaceGb(folder: File): Double
}

class DesktopPlatform : PlatformServices {
    private val os = System.getProperty("os.name").orEmpty().lowercase()
    private val isWindows = os.contains("win")

    override fun listCameras(): List<String> = runCatching {
        when {
            isWindows -> run(
                "powershell", "-NoProfile", "-NonInteractive", "-Command",
                "Get-PnpDevice -PresentOnly -Status OK | Where-Object { \$_.Class -in @('Camera','Image') } | " +
                    "Select-Object -ExpandProperty FriendlyName",
            )
            os.contains("linux") -> File("/sys/class/video4linux").listFiles().orEmpty()
                .filter { File(it, "index").takeIf(File::exists)?.readText()?.trim() == "0" }
                .mapNotNull { File(it, "name").takeIf(File::exists)?.readText()?.trim() }
            os.contains("mac") -> run("system_profiler", "SPCameraDataType")
                .filter { it.trim().endsWith(":") && !it.contains("Camera:") }
                .map { it.trim().removeSuffix(":") }
            else -> emptyList()
        }.filter { it.isNotBlank() }.distinct()
    }.getOrDefault(emptyList())

    override fun openMicrophonePrivacySettings() = openSettings("ms-settings:privacy-microphone")
    override fun openCameraPrivacySettings() = openSettings("ms-settings:privacy-webcam")

    override fun recordingsFolder(): File {
        val home = File(System.getProperty("user.home"))
        val videos = File(home, "Videos").takeIf { it.isDirectory } ?: home
        return File(videos, "Control Room")
    }

    override fun openFolder(folder: File) {
        folder.mkdirs()
        runCatching {
            if (isWindows) ProcessBuilder("explorer.exe", folder.absolutePath).start()
            else Desktop.getDesktop().open(folder)
        }
    }

    override fun freeSpaceGb(folder: File): Double {
        var probe: File? = folder
        while (probe != null && !probe.exists()) probe = probe.parentFile
        return (probe ?: File(".")).usableSpace / 1_073_741_824.0
    }

    private fun openSettings(uri: String) {
        if (!isWindows) return
        runCatching { ProcessBuilder("cmd", "/c", "start", "", uri).start() }
    }

    private fun run(vararg cmd: String): List<String> {
        val process = ProcessBuilder(*cmd).redirectErrorStream(true).start()
        val lines = process.inputStream.bufferedReader().readLines()
        process.waitFor(8, TimeUnit.SECONDS)
        return lines.map { it.trim() }.filter { it.isNotEmpty() }
    }
}

interface SettingsStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
}

class PreferencesStore(private val node: Preferences = Preferences.userRoot().node("studio/controlroom")) : SettingsStore {
    override fun get(key: String): String? = node.get(key, null)
    override fun put(key: String, value: String?) {
        if (value == null) node.remove(key) else node.put(key, value)
        runCatching { node.flush() }
    }
}

class MemoryStore : SettingsStore {
    private val map = mutableMapOf<String, String>()
    override fun get(key: String) = map[key]
    override fun put(key: String, value: String?) {
        if (value == null) map.remove(key) else map[key] = value
    }
}
