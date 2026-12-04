package studio.controlroom.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.unit.dp
import studio.controlroom.state.DeviceAccess
import studio.controlroom.state.StudioTab
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel

@Composable
fun ControlRoomApp(vm: StudioViewModel) {
    val state by vm.state.collectAsState()
    Box(
        Modifier
            .fillMaxSize()
            .background(Studio.Canvas)
            .background(
                Brush.radialGradient(
                    listOf(Studio.Amber.copy(alpha = 0.07f), Color.Transparent),
                    center = androidx.compose.ui.geometry.Offset(300f, 0f),
                    radius = 1400f,
                ),
            ),
    ) {
        BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 16.dp)) {
            val width = maxWidth
            Column(Modifier.fillMaxSize()) {
                TopBar(state, vm)
                Spacer(Modifier.height(16.dp))
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    when {
                        width >= 1200.dp -> WideLayout(state, vm)
                        width >= 760.dp -> MediumLayout(state, vm)
                        else -> CompactLayout(state, vm)
                    }
                }
                Spacer(Modifier.height(14.dp))
                TransportBar(state, vm)
            }
        }

        Toast(state.message, vm::dismissMessage, Modifier.align(Alignment.BottomCenter).padding(bottom = 130.dp))

        if (state.deviceAccess == DeviceAccess.AskFirst) PermissionPrompt(vm)
        if (state.savingScene) SaveSceneDialog(state, vm)
    }
}

// ------------------------------------------------------------------------------- Layouts

/** Landscape desktop / 13" tablet class: Sources | tab content | Quick Look. */
@Composable
private fun WideLayout(state: StudioUiState, vm: StudioViewModel) {
    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(Modifier.width(300.dp).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ScenesPanel(state, vm, Modifier.fillMaxWidth())
            InputsPanel(state, vm, Modifier.fillMaxWidth())
        }
        Column(Modifier.weight(1f).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            CenterContent(state, vm)
        }
        Column(Modifier.width(320.dp).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            QuickLookPanel(state, vm, Modifier.fillMaxWidth())
            if (state.tab != StudioTab.Cameras && state.tab != StudioTab.Look) {
                ProgramPanel(state, Modifier.fillMaxWidth())
            }
        }
    }
}

/** Half-screen windows, foldables unfolded in portrait. */
@Composable
private fun MediumLayout(state: StudioUiState, vm: StudioViewModel) {
    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(Modifier.width(280.dp).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            ScenesPanel(state, vm, Modifier.fillMaxWidth())
            QuickLookPanel(state, vm, Modifier.fillMaxWidth())
            InputsPanel(state, vm, Modifier.fillMaxWidth())
        }
        Column(Modifier.weight(1f).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            CenterContent(state, vm)
        }
    }
}

/** Narrow snapped windows / cover-screen sized: one scrolling column. */
@Composable
private fun CompactLayout(state: StudioUiState, vm: StudioViewModel) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        CenterContent(state, vm)
        ScenesPanel(state, vm, Modifier.fillMaxWidth())
        if (state.tab != StudioTab.Look) QuickLookPanel(state, vm, Modifier.fillMaxWidth())
        InputsPanel(state, vm, Modifier.fillMaxWidth())
    }
}

@Composable
private fun CenterContent(state: StudioUiState, vm: StudioViewModel) {
    when (state.tab) {
        StudioTab.Audio -> AudioMixPanel(state, vm, Modifier.fillMaxWidth())
        StudioTab.Cameras -> ProgramPanel(state, Modifier.fillMaxWidth())
        StudioTab.Look -> {
            ProgramPanel(state, Modifier.fillMaxWidth())
            LookPresetsPanel(state, vm, Modifier.fillMaxWidth())
        }
        StudioTab.Overlays -> {
            ProgramPanel(state, Modifier.fillMaxWidth())
            OverlaysPanel(state, vm, Modifier.fillMaxWidth())
        }
    }
}

// ------------------------------------------------------------------------------- Overlays

@Composable
private fun Toast(message: String?, onDismiss: () -> Unit, modifier: Modifier) {
    AnimatedVisibility(message != null, modifier = modifier, enter = fadeIn(), exit = fadeOut()) {
        Text(
            message.orEmpty(),
            style = MaterialTheme.typography.labelLarge,
            color = Studio.Ivory,
            modifier = Modifier
                .clip(RoundedCornerShape(50))
                .background(Studio.GlassHigh)
                .border(1.dp, Studio.BorderBright, RoundedCornerShape(50))
                .clickable(onClick = onDismiss)
                .padding(horizontal = 18.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun Scrim(content: @Composable () -> Unit) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.6f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {},
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** Desktop counterpart of a runtime permission request: explain, then open the devices. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PermissionPrompt(vm: StudioViewModel) {
    Scrim {
        GlassPanel(Modifier.widthIn(max = 520.dp).padding(24.dp), padding = 26.dp) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Rounded.Mic, null, tint = Studio.Amber, modifier = Modifier.size(28.dp))
                Icon(Icons.Rounded.Videocam, null, tint = Studio.Amber, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.height(14.dp))
            Text("Use your mics and cameras?", style = MaterialTheme.typography.titleLarge, color = Studio.Ivory)
            Spacer(Modifier.height(8.dp))
            Text(
                "Control Room listens to your USB mics to show live levels, lets you hear yourself, and records each take. " +
                    "Nothing leaves this computer. If Windows asks, choose Allow.",
                style = MaterialTheme.typography.bodyMedium,
                color = Studio.Secondary,
            )
            Spacer(Modifier.height(8.dp))
            Caption("No gear plugged in yet? That's fine — you'll see demo levels until you connect it.")
            Spacer(Modifier.height(20.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Pill("Allow and Connect", selected = true, onClick = vm::allowDevices)
                Pill("Not Now", selected = false, onClick = vm::declineDevices)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SaveSceneDialog(state: StudioUiState, vm: StudioViewModel) {
    var name by remember { mutableStateOf("Scene ${state.scenes.count { !it.builtIn } + 1}") }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    Scrim {
        GlassPanel(Modifier.widthIn(max = 460.dp).padding(24.dp), padding = 24.dp) {
            Text("Save Scene", style = MaterialTheme.typography.titleLarge, color = Studio.Ivory)
            Spacer(Modifier.height(6.dp))
            Caption("Saves the current layout (${state.activeScene.name}) and look settings.")
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(
                value = name,
                onValueChange = { name = it.take(32) },
                singleLine = true,
                label = { Text("Scene name") },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Studio.Amber, unfocusedBorderColor = Studio.Border,
                    focusedLabelColor = Studio.Amber, cursorColor = Studio.Amber,
                ),
                modifier = Modifier.fillMaxWidth().focusRequester(focus).onKeyEvent {
                    if (it.key == Key.Enter) { vm.saveScene(name); true } else false
                },
            )
            Spacer(Modifier.height(18.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Pill("Save Scene", selected = true, onClick = { vm.saveScene(name) })
                Pill("Cancel", selected = false, onClick = vm::cancelSaveScene)
            }
        }
    }
}
