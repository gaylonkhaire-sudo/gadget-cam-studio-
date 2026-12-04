package studio.controlroom

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import studio.controlroom.audio.AudioInput
import studio.controlroom.audio.ChannelDsp
import studio.controlroom.audio.Dsp
import studio.controlroom.platform.MemoryStore
import studio.controlroom.state.Channels
import studio.controlroom.state.LookState
import studio.controlroom.state.SceneLayout
import studio.controlroom.state.Scenes
import studio.controlroom.state.StudioTab
import studio.controlroom.state.StudioViewModel
import studio.controlroom.state.Transition
import studio.controlroom.state.formatElapsed
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class StudioViewModelTest {
    private fun vm(store: MemoryStore = MemoryStore()) = StudioViewModel(
        audio = null, platform = null, store = store,
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined), io = Dispatchers.Unconfined, autoStart = false,
    )

    @Test fun tabsScenesAndTransitionsUpdateState() {
        val vm = vm()
        vm.selectTab(StudioTab.Overlays)
        assertEquals(StudioTab.Overlays, vm.state.value.tab)
        vm.selectScene(Scenes.DeskFace.id)
        assertEquals("Desk + Face", vm.state.value.activeScene.name)
        vm.takeLayout(SceneLayout.Grid)
        assertEquals(Scenes.FourCamGrid.id, vm.state.value.activeSceneId)
        vm.setTransition(Transition.Cut)
        assertEquals(Transition.Cut, vm.state.value.transition)
    }

    @Test fun audioTogglesAndSolo() {
        val vm = vm()
        vm.toggleSolo(Channels.MIC1)
        vm.toggleMute(Channels.MIC2)
        vm.toggleVoiceBoost(Channels.CAMERA)
        vm.toggleLimiter(Channels.CAMERA)
        val s = vm.state.value
        val mic1 = s.channels.first { it.id == Channels.MIC1 }
        val cam = s.channels.first { it.id == Channels.CAMERA }
        assertTrue(mic1.solo && s.audible(mic1))
        assertFalse(s.audible(cam), "non-solo channels are silenced while something is soloed")
        assertTrue(cam.voiceBoost && cam.limiter)
        assertTrue(s.channels.first { it.id == Channels.MIC2 }.mute)
    }

    @Test fun lookSlidersClampAndReset() {
        val vm = vm()
        vm.setBrightness(140); vm.setContrast(-5); vm.setWarmth(70)
        assertEquals(LookState(100, 0, 70), vm.state.value.look)
        vm.resetLook()
        assertEquals(LookState(), vm.state.value.look)
    }

    @Test fun recordingTakeFlow() {
        val vm = vm()
        vm.toggleRecording()
        assertTrue(vm.state.value.recording.isRecording)
        vm.toggleRecording()
        assertTrue(vm.state.value.recording.awaitingDecision)
        vm.retake()
        assertEquals(1, vm.state.value.recording.takeNumber)
        vm.toggleRecording(); vm.toggleRecording()
        vm.keepTake()
        assertEquals(2, vm.state.value.recording.takeNumber)
        vm.toggleRecording(); vm.toggleRecording()
        vm.tagForAi()
        assertEquals(3, vm.state.value.recording.takeNumber)
        assertFalse(vm.state.value.recording.awaitingDecision)
    }

    @Test fun savedScenesPersist() {
        val store = MemoryStore()
        val vm = vm(store)
        vm.selectScene(Scenes.TwoCamSplit.id)
        vm.setWarmth(80)
        vm.saveScene("Podcast")
        val reloaded = vm(store)
        val scene = reloaded.state.value.scenes.first { it.name == "Podcast" }
        assertEquals(SceneLayout.Split, scene.layout)
        assertEquals(80, scene.look?.warmth)
    }

    @Test fun demoMetersMoveAndMuteSilences() {
        val vm = vm()
        vm.tickMeters(1_000_000_000L)
        assertTrue(vm.state.value.channels.first { it.id == Channels.MIC1 }.levelDb > Dsp.FLOOR_DB)
        vm.toggleMute(Channels.MIC1)
        repeat(120) { vm.tickMeters(2_000_000_000L + it * 33_000_000L) }
        assertEquals(Dsp.FLOOR_DB, vm.state.value.channels.first { it.id == Channels.MIC1 }.levelDb)
    }

    @Test fun inputAssignmentPrefersCameraForCameraAudio() {
        val vm = vm()
        val map = vm.assignInputs(listOf(AudioInput("Microphone (Logitech BRIO)", null), AudioInput("Microphone (USB Audio Device)", null), AudioInput("Realtek Mic", null)))
        assertEquals("Microphone (Logitech BRIO)", map[Channels.CAMERA]?.name)
        assertEquals("Microphone (USB Audio Device)", map[Channels.MIC1]?.name)
        assertEquals("Realtek Mic", map[Channels.MIC2]?.name)
    }

    @Test fun dspBoostGuardAndLimiter() {
        val loud = ByteArray(4).also { val v = 30000; it[0] = (v and 0xFF).toByte(); it[1] = (v shr 8).toByte(); it[2] = it[0]; it[3] = it[1] }
        val out = ByteArray(4)
        val limited = Dsp.process(loud, out, 4, ChannelDsp(gain = 2f, limiter = true))
        assertTrue(limited.peakDb <= -0.9f)
        val muted = Dsp.process(loud, out, 4, ChannelDsp(mute = true))
        assertEquals(Dsp.FLOOR_DB, muted.peakDb)
        assertEquals(-5f, Dsp.processDb(-2f, ChannelDsp(peakGuard = true)), 0.01f)
        assertEquals("01:05", formatElapsed(65))
    }
}
