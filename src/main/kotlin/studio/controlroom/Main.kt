package studio.controlroom

import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.WindowPlacement
import androidx.compose.ui.window.WindowPosition
import androidx.compose.ui.window.application
import androidx.compose.ui.window.rememberWindowState
import studio.controlroom.audio.AudioEngine
import studio.controlroom.platform.DesktopPlatform
import studio.controlroom.platform.PreferencesStore
import studio.controlroom.state.SceneLayout
import studio.controlroom.state.Scenes
import studio.controlroom.state.StudioTab
import studio.controlroom.state.StudioViewModel
import studio.controlroom.state.Transition
import studio.controlroom.ui.ControlRoomApp
import studio.controlroom.ui.ControlRoomTheme
import java.awt.Dimension

fun main() = application {
    val vm = remember { StudioViewModel(AudioEngine(), DesktopPlatform(), PreferencesStore()) }
    val windowState = rememberWindowState(
        placement = WindowPlacement.Maximized,
        size = DpSize(1600.dp, 1000.dp),
        position = WindowPosition(Alignment.Center),
    )
    Window(
        onCloseRequest = {
            vm.shutdown()
            exitApplication()
        },
        title = "Control Room",
        icon = painterResource("control-room.png"),
        state = windowState,
        onPreviewKeyEvent = { e ->
            if (e.type != KeyEventType.KeyDown || !e.isCtrlPressed) return@Window false
            when (e.key) {
                Key.R -> vm.toggleRecording()
                Key.One -> vm.selectScene(Scenes.Solo.id)
                Key.Two -> vm.selectScene(Scenes.TwoCamSplit.id)
                Key.Three -> vm.selectScene(Scenes.DeskFace.id)
                Key.Four -> vm.selectScene(Scenes.FourCamGrid.id)
                Key.G -> vm.takeLayout(SceneLayout.Grid)
                Key.T -> vm.setTransition(if (vm.state.value.transition == Transition.Cut) Transition.Fade else Transition.Cut)
                Key.M -> vm.toggleMonitor()
                Key.F1 -> vm.selectTab(StudioTab.Cameras)
                Key.F2 -> vm.selectTab(StudioTab.Audio)
                Key.F3 -> vm.selectTab(StudioTab.Look)
                Key.F4 -> vm.selectTab(StudioTab.Overlays)
                else -> return@Window false
            }
            true
        },
    ) {
        window.minimumSize = Dimension(420, 560)
        ControlRoomTheme { ControlRoomApp(vm) }
    }
}
