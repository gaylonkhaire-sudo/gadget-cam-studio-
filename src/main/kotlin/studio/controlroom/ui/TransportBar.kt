package studio.controlroom.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import studio.controlroom.state.SceneLayout
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel
import studio.controlroom.state.Transition
import studio.controlroom.state.formatElapsed

@Composable
fun TransportBar(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier.fillMaxWidth(), padding = 14.dp) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (maxWidth >= 980.dp) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) { TransitionButtons(state, vm) }
                    RecordCluster(state, vm)
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) { TakePrompt(state, vm) }
                }
            } else {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    RecordCluster(state, vm)
                    TransitionButtons(state, vm)
                    TakePrompt(state, vm)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TransitionButtons(state: StudioUiState, vm: StudioViewModel) {
    val layout = state.activeScene.layout
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Pill("Full", layout == SceneLayout.Full, { vm.takeLayout(SceneLayout.Full) })
        Pill("Split", layout == SceneLayout.Split, { vm.takeLayout(SceneLayout.Split) })
        Pill("Grid", layout == SceneLayout.Grid, { vm.takeLayout(SceneLayout.Grid) })
        Box(Modifier.width(1.dp).height(28.dp).background(Studio.Border))
        Pill("Cut", state.transition == Transition.Cut, { vm.setTransition(Transition.Cut) }, selectedColor = Studio.Ivory)
        Pill("Fade", state.transition == Transition.Fade, { vm.setTransition(Transition.Fade) }, selectedColor = Studio.Ivory)
    }
}

@Composable
private fun RecordCluster(state: StudioUiState, vm: StudioViewModel) {
    val rec = state.recording
    Row(verticalAlignment = Alignment.CenterVertically) {
        RecordButton(rec.isRecording, vm::toggleRecording)
        Spacer(Modifier.width(16.dp))
        Column {
            NoTruncText(
                formatElapsed(rec.elapsedSeconds),
                style = MonoDigits.copy(fontSize = 28.sp),
                color = if (rec.isRecording) Studio.Ivory else Studio.Ivory.copy(alpha = 0.85f),
            )
            NoTruncText(
                "Take ${rec.takeNumber}",
                style = MaterialTheme.typography.labelLarge,
                color = if (rec.isRecording) Studio.Record else Studio.Secondary,
            )
        }
    }
}

@Composable
private fun RecordButton(recording: Boolean, onClick: () -> Unit) {
    val ring by animateColorAsState(if (recording) Studio.Record else Studio.Ivory.copy(alpha = 0.8f))
    val inner by animateDpAsState(if (recording) 24.dp else 46.dp)
    val corner by animateDpAsState(if (recording) 6.dp else 23.dp)
    val pulse by rememberInfiniteTransition().animateFloat(1f, 1.06f, infiniteRepeatable(tween(650), RepeatMode.Reverse))
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = Studio.Canvas,
        modifier = Modifier
            .size(68.dp)
            .scale(if (recording) pulse else 1f)
            .border(3.dp, ring, CircleShape)
            .pointerHoverIcon(PointerIcon.Hand)
            .semantics { contentDescription = if (recording) "Stop recording" else "Start recording" },
    ) {
        Box(contentAlignment = Alignment.Center) {
            Box(Modifier.size(inner).clip(RoundedCornerShape(corner)).background(Studio.Record))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TakePrompt(state: StudioUiState, vm: StudioViewModel) {
    val rec = state.recording
    when {
        rec.isRecording -> NoTruncText("Recording • press Stop when you're done", style = MaterialTheme.typography.bodyMedium, color = Studio.Secondary)
        rec.awaitingDecision -> Column(horizontalAlignment = Alignment.End) {
            Text(
                "Take ${rec.takeNumber} • ${formatElapsed(rec.lastTakeSeconds)}" + (rec.lastTakeFile?.let { " • saved" } ?: ""),
                style = MaterialTheme.typography.labelLarge, color = Studio.Ivory,
            )
            Spacer(Modifier.height(8.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Pill("Keep", true, { vm.keepTake() }, selectedColor = Studio.Emerald, selectedTextColor = Studio.Ivory)
                Pill("Retake", false, vm::retake)
                Pill("+ AI", false, vm::tagForAi)
            }
        }
        else -> Row(
            Modifier.clip(RoundedCornerShape(50)).border(1.dp, Studio.Border, RoundedCornerShape(50))
                .background(Studio.GlassHigh.copy(alpha = 0.5f)),
        ) {
            NoTruncText(
                "Stop a Take for Keep • Retake • + AI",
                style = MaterialTheme.typography.labelLarge,
                color = Studio.Secondary,
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
    }
}
