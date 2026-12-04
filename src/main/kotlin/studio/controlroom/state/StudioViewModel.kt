package studio.controlroom.state

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import studio.controlroom.audio.AudioBackend
import studio.controlroom.audio.AudioInput
import studio.controlroom.audio.ChannelDsp
import studio.controlroom.audio.Dsp
import studio.controlroom.audio.TakeRecorder
import studio.controlroom.platform.PlatformServices
import studio.controlroom.platform.SettingsStore
import java.io.File
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.ConcurrentHashMap
import javax.sound.sampled.AudioFormat
import kotlin.math.max
import kotlin.math.sin
import kotlin.random.Random

/**
 * Single source of truth for the studio. Every control in the UI calls a method here and
 * re-renders from [state]. Audio capture threads only touch the thread-safe fields below.
 */
class StudioViewModel(
    private val audio: AudioBackend?,
    private val platform: PlatformServices?,
    private val store: SettingsStore,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main),
    private val io: kotlinx.coroutines.CoroutineDispatcher = Dispatchers.IO,
    autoStart: Boolean = true,
) {
    private val _state = MutableStateFlow(StudioUiState())
    val state: StateFlow<StudioUiState> = _state.asStateFlow()

    // ---- Shared with audio threads -------------------------------------------------------
    @Volatile private var dsp: Map<String, ChannelDsp> = emptyMap()
    @Volatile private var monitorSourceId: String? = null
    @Volatile private var recordSourceId: String? = null
    @Volatile private var recordingActive = false
    @Volatile private var pendingRecordFile: File? = null
    @Volatile private var recorder: TakeRecorder? = null
    private val rawLevels = ConcurrentHashMap<String, Float>()
    private val sawSignal = ConcurrentHashMap<String, Boolean>()

    // ---- Main-thread bookkeeping ---------------------------------------------------------
    private val peakHoldUntil = mutableMapOf<String, Long>()
    private val demoPhase = mapOf(Channels.MIC1 to 0f, Channels.MIC2 to 1.7f, Channels.CAMERA to 3.1f, Channels.PHONE to 4.6f)
    private var recordStartNanos = 0L
    private var timerJob: Job? = null
    private var messageJob: Job? = null
    private var blockedCheckJob: Job? = null
    private var lastFinishedTake: File? = null

    init {
        loadSettings()
        refreshDsp()
        if (autoStart) {
            startMeterLoop()
            rescanCameras()
            refreshFreeSpace()
            when (store.get(KEY_ACCESS)) {
                "granted" -> connectDevices()
                "declined" -> _state.update { it.copy(deviceAccess = DeviceAccess.Declined) }
            }
        }
    }

    // ===================================================================== Navigation & scenes

    fun selectTab(tab: StudioTab) = _state.update { it.copy(tab = tab) }

    fun selectScene(id: String) = _state.update { s ->
        val scene = s.scenes.firstOrNull { it.id == id } ?: return@update s
        s.copy(activeSceneId = id, look = scene.look ?: s.look)
    }

    /** Transport "Full / Split / Grid" buttons jump to the matching preset. */
    fun takeLayout(layout: SceneLayout) {
        val target = when (layout) {
            SceneLayout.Full -> Scenes.Solo
            SceneLayout.Split -> Scenes.TwoCamSplit
            SceneLayout.PictureInPicture -> Scenes.DeskFace
            SceneLayout.Grid -> Scenes.FourCamGrid
        }
        selectScene(target.id)
    }

    fun setTransition(t: Transition) = _state.update { it.copy(transition = t) }

    fun beginSaveScene() = _state.update { it.copy(savingScene = true) }
    fun cancelSaveScene() = _state.update { it.copy(savingScene = false) }

    fun saveScene(name: String) {
        val clean = name.trim().ifEmpty { "My Scene" }.replace('|', ' ').replace('\n', ' ')
        _state.update { s ->
            val scene = Scene(
                id = "custom-" + System.currentTimeMillis(),
                name = clean,
                layout = s.activeScene.layout,
                builtIn = false,
                look = s.look,
            )
            s.copy(scenes = s.scenes + scene, activeSceneId = scene.id, savingScene = false)
        }
        persistScenes()
        toast("Saved scene \"$clean\"")
    }

    fun deleteScene(id: String) {
        _state.update { s ->
            val remaining = s.scenes.filterNot { it.id == id && !it.builtIn }
            s.copy(scenes = remaining, activeSceneId = if (s.activeSceneId == id) Scenes.Solo.id else s.activeSceneId)
        }
        persistScenes()
    }

    // ===================================================================== Audio strips

    fun toggleSolo(id: String) = updateChannel(id) { it.copy(solo = !it.solo) }
    fun toggleMute(id: String) = updateChannel(id) { it.copy(mute = !it.mute) }
    fun toggleVoiceBoost(id: String) = updateChannel(id) { it.copy(voiceBoost = !it.voiceBoost) }
    fun togglePeakGuard(id: String) = updateChannel(id) { it.copy(peakGuard = !it.peakGuard) }
    fun toggleLimiter(id: String) = updateChannel(id) { it.copy(limiter = !it.limiter) }

    private fun updateChannel(id: String, change: (ChannelState) -> ChannelState) {
        _state.update { s -> s.copy(channels = s.channels.map { if (it.id == id) change(it) else it }) }
        refreshDsp()
        persistChannels()
    }

    // ===================================================================== Look

    fun setBrightness(v: Int) = _state.update { it.copy(look = it.look.copy(brightness = v.coerceIn(0, 100))) }
    fun setContrast(v: Int) = _state.update { it.copy(look = it.look.copy(contrast = v.coerceIn(0, 100))) }
    fun setWarmth(v: Int) = _state.update { it.copy(look = it.look.copy(warmth = v.coerceIn(0, 100))) }
    fun applyLook(look: LookState) = _state.update { it.copy(look = look) }
    fun resetLook() = applyLook(LookState())

    // ===================================================================== Overlays

    fun toggleLowerThird() = _state.update { it.copy(overlays = it.overlays.copy(lowerThird = !it.overlays.lowerThird)) }
    fun toggleLogo() = _state.update { it.copy(overlays = it.overlays.copy(logo = !it.overlays.logo)) }
    fun toggleClock() = _state.update { it.copy(overlays = it.overlays.copy(clock = !it.overlays.clock)) }
    fun toggleRecordingBadge() = _state.update { it.copy(overlays = it.overlays.copy(recordingBadge = !it.overlays.recordingBadge)) }
    fun setLowerThirdText(text: String) = _state.update { it.copy(overlays = it.overlays.copy(lowerThirdText = text.take(60))) }

    // ===================================================================== Status toggles

    fun toggleMonitor() {
        _state.update { it.copy(monitorVoice = !it.monitorVoice) }
        refreshDsp()
        val s = _state.value
        when {
            !s.monitorVoice -> toast("Monitor off")
            monitorSourceId == null -> toast("Monitor on — connect a mic to hear yourself")
            else -> toast("Monitoring ${s.channels.first { it.id == monitorSourceId }.name} — use wired headphones")
        }
    }

    fun toggleSaveToDisk() {
        _state.update { it.copy(saveToDisk = !it.saveToDisk) }
        refreshFreeSpace()
        toast(if (_state.value.saveToDisk) "Takes will be saved to ${platform?.recordingsFolder()?.absolutePath}" else "Takes won't be saved to disk")
    }

    fun togglePhoneCam() {
        _state.update { s ->
            val on = !s.phoneCam
            s.copy(
                phoneCam = on,
                channels = s.channels.map {
                    if (it.id != Channels.PHONE) it
                    else it.copy(source = phoneSource(on, s.demoMode))
                },
            )
        }
        refreshDsp()
    }

    fun openRecordingsFolder() {
        val p = platform ?: return
        p.openFolder(p.recordingsFolder())
    }

    // ===================================================================== Devices & permission

    fun allowDevices() {
        store.put(KEY_ACCESS, "granted")
        connectDevices()
    }

    fun declineDevices() {
        store.put(KEY_ACCESS, "declined")
        _state.update { s ->
            s.copy(deviceAccess = DeviceAccess.Declined, channels = s.channels.map { it.copy(source = demoSource(it, s.phoneCam)) })
        }
        refreshDsp()
    }

    fun rescan() {
        rescanCameras()
        if (store.get(KEY_ACCESS) == "granted") connectDevices() else allowDevices()
    }

    fun openMicSettings() { platform?.openMicrophonePrivacySettings() }
    fun openCameraSettings() { platform?.openCameraPrivacySettings() }

    private fun connectDevices() {
        val backend = audio ?: return
        _state.update { it.copy(deviceAccess = DeviceAccess.Checking) }
        scope.launch {
            val inputs = withContext(io) { backend.listInputs() }
            val assignment = assignInputs(inputs)
            Channels.run { listOf(MIC1, MIC2, CAMERA, PHONE) }.forEach { backend.stopCapture(it) }
            rawLevels.clear()
            sawSignal.clear()
            _state.update { s ->
                val access = if (inputs.isEmpty()) DeviceAccess.NoDevices else DeviceAccess.Granted
                s.copy(
                    deviceAccess = access,
                    channels = s.channels.map { ch ->
                        val input = assignment[ch.id]
                        when {
                            input != null -> ch.copy(source = ChannelSource.Live(input.name))
                            ch.id == Channels.PHONE -> ch.copy(source = phoneSource(s.phoneCam, access == DeviceAccess.NoDevices))
                            access == DeviceAccess.NoDevices -> ch.copy(source = ChannelSource.Demo)
                            else -> ch.copy(source = ChannelSource.NotConnected)
                        }
                    },
                )
            }
            refreshDsp()
            assignment.forEach { (channelId, input) ->
                withContext(io) {
                    backend.startCapture(
                        channelId, input,
                        onBuffer = { buf, n, fmt -> onAudioBuffer(channelId, buf, n, fmt) },
                        onError = { reason -> scope.launch { onCaptureError(channelId, reason) } },
                    )
                }
            }
            if (inputs.isEmpty()) toast("No microphones found — plug in a USB mic and press Rescan")
            else toast("Connected ${assignment.size} audio input${if (assignment.size == 1) "" else "s"}")
            scheduleBlockedCheck()
        }
    }

    /** Camera-ish devices feed "Camera Audio"; everything else fills USB Mic 1 then 2. */
    internal fun assignInputs(inputs: List<AudioInput>): Map<String, AudioInput> {
        val cameraWords = listOf("cam", "brio", "c920", "c922", "c930", "hdmi", "capture", "video", "facecam")
        val cameraInput = inputs.firstOrNull { i -> cameraWords.any { i.name.contains(it, ignoreCase = true) } }
        val usbFirst = (inputs - setOfNotNull(cameraInput)).sortedByDescending { it.name.contains("usb", ignoreCase = true) }
        return buildMap {
            usbFirst.getOrNull(0)?.let { put(Channels.MIC1, it) }
            usbFirst.getOrNull(1)?.let { put(Channels.MIC2, it) }
            cameraInput?.let { put(Channels.CAMERA, it) }
        }
    }

    private fun onCaptureError(channelId: String, reason: String) {
        _state.update { s ->
            s.copy(channels = s.channels.map { if (it.id == channelId) it.copy(source = ChannelSource.Error(reason)) else it })
        }
        refreshDsp()
    }

    /** Windows hands blocked desktop apps pure digital silence; detect that and explain it. */
    private fun scheduleBlockedCheck() {
        blockedCheckJob?.cancel()
        blockedCheckJob = scope.launch {
            delay(3_500)
            val s = _state.value
            val live = s.channels.filter { it.isLive }
            if (live.isNotEmpty() && live.none { sawSignal[it.id] == true }) {
                _state.update { it.copy(deviceAccess = DeviceAccess.Blocked) }
            }
        }
    }

    fun rescanCameras() {
        val p = platform ?: return
        scope.launch {
            val names = withContext(io) { p.listCameras() }
            _state.update { s ->
                s.copy(
                    cameras = names.mapIndexed { i, name -> CameraInput("Cam ${i + 1} • 4K", name) },
                    camerasScanned = true,
                )
            }
        }
    }

    // ===================================================================== Audio thread

    private fun onAudioBuffer(channelId: String, buffer: ByteArray, length: Int, format: AudioFormat) {
        val settings = dsp[channelId] ?: return
        val processed = ByteArray(length)
        val result = Dsp.process(buffer, processed, length, settings)
        rawLevels[channelId] = result.peakDb
        if (result.hadSignal) sawSignal[channelId] = true

        if (monitorSourceId == channelId) audio?.writeMonitor(processed, length, format)

        if (recordingActive && recordSourceId == channelId) {
            var rec = recorder
            if (rec == null) {
                synchronized(this) {
                    val file = pendingRecordFile
                    if (recorder == null && file != null) {
                        rec = runCatching { TakeRecorder(file, format) }.getOrNull()
                        recorder = rec
                    } else {
                        rec = recorder
                    }
                }
            }
            rec?.write(processed, length)
        }
    }

    private fun refreshDsp() {
        val s = _state.value
        dsp = s.channels.associate { ch ->
            ch.id to ChannelDsp(
                gain = if (ch.voiceBoost) 2f else 1f,
                mute = !s.audible(ch),
                peakGuard = ch.peakGuard,
                limiter = ch.limiter,
            )
        }
        val primary = s.channels.firstOrNull { it.isLive && s.audible(it) && it.solo }
            ?: s.channels.firstOrNull { it.isLive && s.audible(it) }
        recordSourceId = primary?.id
        val newMonitor = if (s.monitorVoice) primary?.id else null
        if (newMonitor == null && monitorSourceId != null) audio?.closeMonitor()
        monitorSourceId = newMonitor
    }

    // ===================================================================== Meters

    private fun startMeterLoop() {
        scope.launch {
            while (isActive) {
                tickMeters(System.nanoTime())
                delay(33)
            }
        }
    }

    internal fun tickMeters(now: Long) {
        val t = now / 1_000_000_000.0
        val settings = dsp
        _state.update { s ->
            s.copy(
                channels = s.channels.map { ch ->
                    val target = when (ch.source) {
                        is ChannelSource.Live -> rawLevels[ch.id] ?: Dsp.FLOOR_DB
                        ChannelSource.Demo -> Dsp.processDb(demoLevel(ch.id, t), settings[ch.id] ?: ChannelDsp())
                        else -> Dsp.FLOOR_DB
                    }
                    val level = if (target >= ch.levelDb) target else max(target, ch.levelDb - 0.9f)
                    val holdUntil = peakHoldUntil[ch.id] ?: 0L
                    val peak = when {
                        level >= ch.peakDb -> level.also { peakHoldUntil[ch.id] = now + 1_200_000_000L }
                        now < holdUntil -> ch.peakDb
                        else -> max(level, ch.peakDb - 0.6f)
                    }
                    ch.copy(levelDb = level, peakDb = peak)
                },
            )
        }
    }

    private fun demoLevel(id: String, t: Double): Float {
        val ph = (demoPhase[id] ?: 0f).toDouble()
        val envelope = sin(t * 1.9 + ph) * 0.5 + 0.5
        val syllable = if (sin(t * 7.3 + ph * 3) > -0.35) 1.0 else 0.25
        return (-44 + 32 * envelope * syllable + Random.nextDouble(-2.0, 2.0)).toFloat()
    }

    // ===================================================================== Recording

    fun toggleRecording() {
        if (_state.value.recording.isRecording) stopRecording() else startRecording()
    }

    private fun startRecording() {
        // Starting a new take without deciding on the last one keeps it.
        if (_state.value.recording.awaitingDecision) keepTake(silent = true)
        val s = _state.value
        val take = s.recording.takeNumber
        val p = platform
        pendingRecordFile = if (s.saveToDisk && p != null && recordSourceId != null) {
            val folder = p.recordingsFolder().apply { mkdirs() }
            val stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH-mm-ss"))
            File(folder, "Take %02d - %s.wav".format(take, stamp))
        } else null
        recorder = null
        recordingActive = true
        recordStartNanos = System.nanoTime()
        _state.update { it.copy(recording = it.recording.copy(isRecording = true, elapsedSeconds = 0, awaitingDecision = false)) }
        timerJob?.cancel()
        timerJob = scope.launch {
            while (isActive) {
                val elapsed = (System.nanoTime() - recordStartNanos) / 1_000_000_000L
                _state.update { it.copy(recording = it.recording.copy(elapsedSeconds = elapsed)) }
                delay(200)
            }
        }
        when {
            !s.saveToDisk -> toast("Recording Take $take — saving to disk is off")
            recordSourceId == null -> toast("Recording Take $take — timer only, no live mic connected")
            else -> toast("Recording Take $take")
        }
    }

    private fun stopRecording() {
        recordingActive = false
        timerJob?.cancel()
        val elapsed = (System.nanoTime() - recordStartNanos) / 1_000_000_000L
        val rec = synchronized(this) { recorder.also { recorder = null } }
        pendingRecordFile = null
        _state.update {
            it.copy(recording = it.recording.copy(isRecording = false, elapsedSeconds = elapsed, awaitingDecision = true, lastTakeSeconds = elapsed, lastTakeFile = null))
        }
        if (rec != null) {
            scope.launch {
                val file = withContext(io) { runCatching { rec.finish() }.getOrNull() }
                lastFinishedTake = file
                _state.update { it.copy(recording = it.recording.copy(lastTakeFile = file?.name)) }
                refreshFreeSpace()
            }
        } else {
            lastFinishedTake = null
        }
    }

    fun keepTake(silent: Boolean = false) {
        val take = _state.value.recording.takeNumber
        _state.update { it.copy(recording = it.recording.copy(takeNumber = take + 1, awaitingDecision = false, elapsedSeconds = 0)) }
        if (!silent) toast("Kept Take $take" + (lastFinishedTake?.let { " • ${it.name}" } ?: ""))
        lastFinishedTake = null
    }

    fun retake() {
        val take = _state.value.recording.takeNumber
        lastFinishedTake?.delete()
        lastFinishedTake = null
        _state.update { it.copy(recording = it.recording.copy(awaitingDecision = false, elapsedSeconds = 0, lastTakeFile = null)) }
        toast("Take $take discarded — ready when you are")
        refreshFreeSpace()
    }

    /** Keeps the take and drops a note next to it marking it for an AI edit pass. */
    fun tagForAi() {
        val take = _state.value.recording.takeNumber
        lastFinishedTake?.let { wav ->
            runCatching {
                File(wav.parentFile, wav.nameWithoutExtension + " - AI edit.txt")
                    .writeText("Take $take flagged for AI edit (trim silences, clean noise, generate captions).\n")
            }
        }
        keepTake(silent = true)
        toast("Kept Take $take and flagged it for an AI edit")
    }

    // ===================================================================== Misc

    fun dismissMessage() = _state.update { it.copy(message = null) }

    private fun toast(text: String) {
        _state.update { it.copy(message = text) }
        messageJob?.cancel()
        messageJob = scope.launch {
            delay(3_500)
            _state.update { if (it.message == text) it.copy(message = null) else it }
        }
    }

    private fun refreshFreeSpace() {
        val p = platform ?: return
        scope.launch {
            val gb = withContext(io) { p.freeSpaceGb(p.recordingsFolder()) }
            _state.update { it.copy(freeSpaceGb = gb) }
        }
    }

    private fun phoneSource(phoneCam: Boolean, demo: Boolean): ChannelSource = when {
        !phoneCam -> ChannelSource.PhoneOff
        demo -> ChannelSource.Demo
        else -> ChannelSource.WaitingForPhone
    }

    private fun demoSource(ch: ChannelState, phoneCam: Boolean): ChannelSource =
        if (ch.id == Channels.PHONE) phoneSource(phoneCam, demo = true) else ChannelSource.Demo

    fun shutdown() {
        if (_state.value.recording.isRecording) {
            recordingActive = false
            runCatching { recorder?.finish() }
        }
        audio?.shutdown()
        scope.cancel()
    }

    // ===================================================================== Persistence

    private fun loadSettings() {
        val custom = store.get(KEY_SCENES).orEmpty().lines().mapNotNull { line ->
            val p = line.split('|')
            if (p.size < 6) return@mapNotNull null
            runCatching {
                Scene(p[0], p[1], SceneLayout.valueOf(p[2]), builtIn = false, look = LookState(p[3].toInt(), p[4].toInt(), p[5].toInt()))
            }.getOrNull()
        }
        val flags = store.get(KEY_CHANNELS).orEmpty().lines().associate { line ->
            val p = line.split('|')
            p[0] to p.drop(1).toSet()
        }
        _state.update { s ->
            s.copy(
                scenes = Scenes.builtIns + custom,
                channels = s.channels.map { ch ->
                    val f = flags[ch.id] ?: return@map ch.copy(source = if (ch.id == Channels.PHONE) ChannelSource.PhoneOff else ChannelSource.Demo)
                    ch.copy(
                        source = if (ch.id == Channels.PHONE) ChannelSource.PhoneOff else ChannelSource.Demo,
                        voiceBoost = "boost" in f, peakGuard = "guard" in f, limiter = "limit" in f,
                    )
                },
            )
        }
    }

    private fun persistScenes() {
        store.put(KEY_SCENES, _state.value.scenes.filterNot { it.builtIn }.joinToString("\n") { sc ->
            val l = sc.look ?: LookState()
            listOf(sc.id, sc.name, sc.layout.name, l.brightness, l.contrast, l.warmth).joinToString("|")
        })
    }

    private fun persistChannels() {
        store.put(KEY_CHANNELS, _state.value.channels.joinToString("\n") { ch ->
            listOfNotNull(ch.id, "boost".takeIf { ch.voiceBoost }, "guard".takeIf { ch.peakGuard }, "limit".takeIf { ch.limiter })
                .joinToString("|")
        })
    }

    private companion object {
        const val KEY_ACCESS = "deviceAccess"
        const val KEY_SCENES = "customScenes"
        const val KEY_CHANNELS = "channelFlags"
    }
}
