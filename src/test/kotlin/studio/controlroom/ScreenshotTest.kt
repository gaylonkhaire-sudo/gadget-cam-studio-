package studio.controlroom

import androidx.compose.ui.ImageComposeScene
import androidx.compose.ui.unit.Density
import androidx.compose.ui.use
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.jetbrains.skia.EncodedImageFormat
import studio.controlroom.platform.MemoryStore
import studio.controlroom.state.StudioTab
import studio.controlroom.state.StudioViewModel
import studio.controlroom.ui.ControlRoomApp
import studio.controlroom.ui.ControlRoomTheme
import java.io.File
import kotlin.test.Test
import kotlin.test.assertTrue

/** Renders the real UI offscreen at desktop, half-screen and narrow sizes. */
class ScreenshotTest {
    private val outDir = File(System.getProperty("screenshotDir") ?: "build/screenshots").apply { mkdirs() }

    private fun render(name: String, w: Int, h: Int, setup: StudioViewModel.() -> Unit = {}) {
        val vm = StudioViewModel(
            null, null, MemoryStore().apply { put("deviceAccess", "declined") },
            CoroutineScope(SupervisorJob() + Dispatchers.Unconfined), Dispatchers.Unconfined, autoStart = false,
        )
        vm.declineDevices()
        vm.dismissMessage()
        repeat(10) { vm.tickMeters(5_000_000_000L + it * 33_000_000L) }
        vm.setup()
        ImageComposeScene(w, h, Density(1f)) { ControlRoomTheme { ControlRoomApp(vm) } }.use { scene ->
            scene.render(0)
            scene.render(1_000_000_000L)
            val img = scene.render(2_000_000_000L)
            val data = img.encodeToData(EncodedImageFormat.PNG)!!
            File(outDir, "$name.png").writeBytes(data.bytes)
        }
    }

    @Test fun renderLayouts() {
        render("wide-audio", 1600, 1000)
        render("wide-overlays", 1600, 1000) { selectTab(StudioTab.Overlays); toggleLowerThird(); toggleLogo() }
        render("wide-recorded", 1600, 1000) { selectTab(StudioTab.Cameras); toggleRecording(); toggleRecording(); toggleSolo("mic1") }
        render("medium", 1000, 900)
        render("compact", 480, 1100)
        assertTrue(File(outDir, "wide-audio.png").length() > 0)
    }
}
