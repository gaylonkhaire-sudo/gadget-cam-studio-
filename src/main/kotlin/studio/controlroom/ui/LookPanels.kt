package studio.controlroom.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.unit.dp
import studio.controlroom.state.LookState
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel
import kotlin.math.roundToInt

@Composable
fun QuickLookPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        SectionTitle("Quick Look") {
            IconButton(onClick = vm::resetLook, modifier = Modifier.size(34.dp).pointerHoverIcon(PointerIcon.Hand)) {
                Icon(Icons.Rounded.RestartAlt, contentDescription = "Reset look", tint = Studio.Amber, modifier = Modifier.size(20.dp))
            }
        }
        Caption("Changes show instantly on the program view")
        Spacer(Modifier.height(10.dp))
        LookSlider("Brightness", state.look.brightness, vm::setBrightness)
        LookSlider("Contrast", state.look.contrast, vm::setContrast)
        LookSlider("Warmth", state.look.warmth, vm::setWarmth)
    }
}

@Composable
fun LookSlider(label: String, value: Int, onChange: (Int) -> Unit) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = Studio.Ivory, modifier = Modifier.weight(1f))
            NoTruncText("$value%", style = MonoDigits.copy(fontSize = MaterialTheme.typography.labelLarge.fontSize), color = Studio.Amber)
        }
        Slider(
            value = value / 100f,
            onValueChange = { onChange((it * 100).roundToInt()) },
            colors = SliderDefaults.colors(
                thumbColor = Studio.Amber,
                activeTrackColor = Studio.Amber,
                inactiveTrackColor = Studio.Border,
                activeTickColor = Studio.Amber,
                inactiveTickColor = Studio.Border,
            ),
            modifier = Modifier.pointerHoverIcon(PointerIcon.Hand),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LookPresetsPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        SectionTitle("Look Presets")
        Caption("One click starting points — fine tune with Quick Look")
        Spacer(Modifier.height(12.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(
                "Natural" to LookState.Natural,
                "Warm Studio" to LookState.WarmStudio,
                "Cool Night" to LookState.CoolNight,
                "Punchy" to LookState.Punchy,
            ).forEach { (name, look) ->
                Pill(name, selected = state.look == look, onClick = { vm.applyLook(look) })
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OverlaysPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    val o = state.overlays
    GlassPanel(modifier) {
        SectionTitle("Overlays")
        Caption("Graphics layered on top of your program view")
        Spacer(Modifier.height(12.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill("Name Banner", o.lowerThird, vm::toggleLowerThird)
            Pill("Logo", o.logo, vm::toggleLogo)
            Pill("Clock", o.clock, vm::toggleClock)
            Pill("Recording Badge", o.recordingBadge, vm::toggleRecordingBadge)
        }
        Spacer(Modifier.height(14.dp))
        OutlinedTextField(
            value = o.lowerThirdText,
            onValueChange = vm::setLowerThirdText,
            label = { Text("Name banner text") },
            singleLine = true,
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = Studio.Amber,
                unfocusedBorderColor = Studio.Border,
                focusedLabelColor = Studio.Amber,
                cursorColor = Studio.Amber,
            ),
            modifier = Modifier.width(420.dp),
        )
    }
}
