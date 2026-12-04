package studio.controlroom.state

import studio.controlroom.audio.Dsp

enum class StudioTab(val label: String) {
    Cameras("Cameras"), Audio("Audio"), Look("Look"), Overlays("Overlays")
}

enum class SceneLayout { Full, Split, PictureInPicture, Grid }

enum class Transition(val label: String) { Cut("Cut"), Fade("Fade") }

data class Scene(
    val id: String,
    val name: String,
    val layout: SceneLayout,
    val builtIn: Boolean = true,
    val look: LookState? = null,
)

object Scenes {
    val Solo = Scene("solo", "Solo", SceneLayout.Full)
    val TwoCamSplit = Scene("split", "2-Cam Split", SceneLayout.Split)
    val DeskFace = Scene("desk", "Desk + Face", SceneLayout.PictureInPicture)
    val FourCamGrid = Scene("grid", "4-Cam Grid", SceneLayout.Grid)
    val builtIns = listOf(Solo, TwoCamSplit, DeskFace, FourCamGrid)
}

object Channels {
    const val MIC1 = "mic1"
    const val MIC2 = "mic2"
    const val CAMERA = "cam"
    const val PHONE = "phone"
}

sealed interface ChannelSource {
    data class Live(val device: String) : ChannelSource
    data object Demo : ChannelSource
    data object NotConnected : ChannelSource
    data object PhoneOff : ChannelSource
    data object WaitingForPhone : ChannelSource
    data class Error(val reason: String) : ChannelSource
}

data class ChannelState(
    val id: String,
    val name: String,
    val source: ChannelSource = ChannelSource.NotConnected,
    val levelDb: Float = Dsp.FLOOR_DB,
    val peakDb: Float = Dsp.FLOOR_DB,
    val solo: Boolean = false,
    val mute: Boolean = false,
    val voiceBoost: Boolean = false,
    val peakGuard: Boolean = true,
    val limiter: Boolean = false,
) {
    val isLive get() = source is ChannelSource.Live
    val hasSignal get() = source is ChannelSource.Live || source is ChannelSource.Demo
}

data class LookState(val brightness: Int = 50, val contrast: Int = 50, val warmth: Int = 50) {
    companion object {
        val Natural = LookState()
        val WarmStudio = LookState(54, 56, 68)
        val CoolNight = LookState(44, 60, 30)
        val Punchy = LookState(52, 72, 55)
    }
}

data class Overlays(
    val lowerThird: Boolean = false,
    val lowerThirdText: String = "Your Name • Creator",
    val logo: Boolean = false,
    val clock: Boolean = false,
    val recordingBadge: Boolean = true,
)

data class CameraInput(val label: String, val device: String?)

enum class DeviceAccess { AskFirst, Checking, Granted, Declined, NoDevices, Blocked }

data class RecordingState(
    val isRecording: Boolean = false,
    val elapsedSeconds: Long = 0,
    val takeNumber: Int = 1,
    val awaitingDecision: Boolean = false,
    val lastTakeSeconds: Long = 0,
    val lastTakeFile: String? = null,
)

data class StudioUiState(
    val tab: StudioTab = StudioTab.Audio,
    val scenes: List<Scene> = Scenes.builtIns,
    val activeSceneId: String = Scenes.Solo.id,
    val transition: Transition = Transition.Fade,
    val channels: List<ChannelState> = listOf(
        ChannelState(Channels.MIC1, "USB Mic 1"),
        ChannelState(Channels.MIC2, "USB Mic 2"),
        ChannelState(Channels.CAMERA, "Camera Audio"),
        ChannelState(Channels.PHONE, "Phone Mic", source = ChannelSource.PhoneOff),
    ),
    val look: LookState = LookState(),
    val overlays: Overlays = Overlays(),
    val recording: RecordingState = RecordingState(),
    val monitorVoice: Boolean = false,
    val saveToDisk: Boolean = true,
    val freeSpaceGb: Double? = null,
    val phoneCam: Boolean = false,
    val cameras: List<CameraInput> = emptyList(),
    val camerasScanned: Boolean = false,
    val deviceAccess: DeviceAccess = DeviceAccess.AskFirst,
    val message: String? = null,
    val savingScene: Boolean = false,
) {
    val activeScene: Scene get() = scenes.firstOrNull { it.id == activeSceneId } ?: Scenes.Solo
    val anySolo: Boolean get() = channels.any { it.solo }
    val demoMode: Boolean
        get() = deviceAccess == DeviceAccess.Declined || deviceAccess == DeviceAccess.NoDevices ||
            deviceAccess == DeviceAccess.AskFirst
    val ssdReady: Boolean get() = saveToDisk && (freeSpaceGb ?: 100.0) >= 5.0
    fun audible(channel: ChannelState) = !channel.mute && (!anySolo || channel.solo)
}

fun formatElapsed(seconds: Long): String {
    val h = seconds / 3600
    val m = (seconds % 3600) / 60
    val s = seconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
}

fun formatDb(db: Float): String =
    if (db <= Dsp.FLOOR_DB + 0.5f) "Silent" else "%.1f dB".format(db)
