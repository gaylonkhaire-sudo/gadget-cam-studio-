package studio.controlroom.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import studio.controlroom.state.LookState
import studio.controlroom.state.Scene
import studio.controlroom.state.SceneLayout
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.Transition
import java.time.LocalTime
import java.time.format.DateTimeFormatter

@Composable
fun ProgramPanel(state: StudioUiState, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        SectionTitle("Program") {
            if (state.recording.isRecording) StatusPill("Recording", Studio.Record) else StatusPill("Preview", Studio.Emerald)
        }
        Caption("${state.activeScene.name} • ${state.transition.label} transitions • layout preview")
        Spacer(Modifier.height(12.dp))
        ProgramPreview(state, Modifier.fillMaxWidth().aspectRatio(16f / 9f))
    }
}

@Composable
fun ProgramPreview(state: StudioUiState, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(14.dp)
    Box(modifier.clip(shape).background(Color.Black).border(1.dp, Studio.Border, shape)) {
        Crossfade(
            targetState = state.activeScene,
            animationSpec = if (state.transition == Transition.Fade) tween(600) else snap(),
        ) { scene ->
            SceneView(scene, state, Modifier.fillMaxSize())
        }
        OverlayLayer(state)
    }
}

@Composable
private fun SceneView(scene: Scene, state: StudioUiState, modifier: Modifier) {
    val look = state.look
    val camName = { i: Int -> state.cameras.getOrNull(i)?.let { "Cam ${i + 1}" } ?: "Cam ${i + 1} • no signal" }
    val g = 3.dp
    Box(modifier.padding(0.dp)) {
        when (scene.layout) {
            SceneLayout.Full -> Tile(0, camName(0), look, Modifier.fillMaxSize())
            SceneLayout.Split -> Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(g)) {
                Tile(0, camName(0), look, Modifier.weight(1f).fillMaxHeight())
                Tile(1, camName(1), look, Modifier.weight(1f).fillMaxHeight())
            }
            SceneLayout.PictureInPicture -> Box(Modifier.fillMaxSize()) {
                Tile(2, "Desk Cam", look, Modifier.fillMaxSize(), desk = true)
                Tile(
                    0, camName(0), look,
                    Modifier.align(Alignment.BottomEnd).padding(14.dp).fillMaxWidth(0.3f).aspectRatio(16f / 9f)
                        .border(2.dp, Studio.Amber, RoundedCornerShape(10.dp)).clip(RoundedCornerShape(10.dp)),
                )
            }
            SceneLayout.Grid -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(g)) {
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(g)) {
                    Tile(0, camName(0), look, Modifier.weight(1f).fillMaxHeight())
                    Tile(1, camName(1), look, Modifier.weight(1f).fillMaxHeight())
                }
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(g)) {
                    Tile(2, camName(2), look, Modifier.weight(1f).fillMaxHeight(), desk = true)
                    Tile(3, camName(3), look, Modifier.weight(1f).fillMaxHeight())
                }
            }
        }
    }
}

/** A stylised stand-in frame for a camera, graded live with the Quick Look settings. */
@Composable
private fun Tile(index: Int, label: String, look: LookState, modifier: Modifier, desk: Boolean = false) {
    val palettes = listOf(
        listOf(Color(0xFF5A3D2B), Color(0xFF2B1E17)),
        listOf(Color(0xFF3D4650), Color(0xFF1E2227)),
        listOf(Color(0xFF6B5442), Color(0xFF332820)),
        listOf(Color(0xFF4A3A4F), Color(0xFF221B25)),
    )
    val (top, bottom) = palettes[index % palettes.size]
    Box(modifier) {
        Canvas(Modifier.fillMaxSize()) {
            drawRect(Brush.verticalGradient(listOf(top.graded(look), bottom.graded(look))))
            // Key light glow
            drawCircle(
                Brush.radialGradient(
                    listOf(Color(0xFFFFD9A8).graded(look).copy(alpha = 0.35f), Color.Transparent),
                    center = Offset(size.width * 0.25f, size.height * 0.2f),
                    radius = size.maxDimension * 0.6f,
                ),
            )
            if (desk) {
                drawRect(Color(0xFF7A5B40).graded(look), Offset(0f, size.height * 0.55f), Size(size.width, size.height * 0.45f))
                drawRoundRect(
                    Color(0xFF1B1B1F).graded(look), Offset(size.width * 0.3f, size.height * 0.62f), Size(size.width * 0.4f, size.height * 0.2f),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(8f),
                )
                drawCircle(Color(0xFFE59A54).graded(look), radius = size.minDimension * 0.05f, center = Offset(size.width * 0.8f, size.height * 0.7f))
            } else {
                val cx = size.width * 0.5f
                val skin = Color(0xFFC89272).graded(look)
                val shirt = Color(0xFF2E2A2A).graded(look)
                drawOval(shirt, Offset(cx - size.width * 0.22f, size.height * 0.68f), Size(size.width * 0.44f, size.height * 0.6f))
                drawCircle(skin, radius = size.minDimension * 0.17f, center = Offset(cx, size.height * 0.48f))
            }
        }
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = Studio.Ivory,
            modifier = Modifier.align(Alignment.TopStart).padding(8.dp)
                .clip(RoundedCornerShape(6.dp)).background(Color.Black.copy(alpha = 0.5f)).padding(horizontal = 7.dp, vertical = 3.dp),
        )
    }
}

@Composable
private fun BoxScope.OverlayLayer(state: StudioUiState) {
    val o = state.overlays
    if (o.lowerThird && o.lowerThirdText.isNotBlank()) {
        Row(
            Modifier.align(Alignment.BottomStart).padding(18.dp)
                .clip(RoundedCornerShape(8.dp)).background(Studio.Canvas.copy(alpha = 0.85f)),
        ) {
            Box(Modifier.width(5.dp).height(40.dp).background(Studio.Amber))
            Text(
                o.lowerThirdText,
                style = MaterialTheme.typography.titleMedium,
                color = Studio.Ivory,
                modifier = Modifier.align(Alignment.CenterVertically).padding(horizontal = 14.dp),
            )
        }
    }
    if (o.logo) {
        Text(
            "CR", fontWeight = FontWeight.Black, color = Studio.Amber,
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.align(Alignment.TopEnd).padding(14.dp)
                .clip(RoundedCornerShape(8.dp)).background(Studio.Canvas.copy(alpha = 0.7f)).padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
    if (o.clock) {
        var now by remember { mutableStateOf(LocalTime.now()) }
        LaunchedEffect(Unit) { while (true) { now = LocalTime.now(); delay(1000) } }
        Text(
            now.format(DateTimeFormatter.ofPattern("HH:mm:ss")),
            style = MonoDigits, color = Studio.Ivory,
            modifier = Modifier.align(Alignment.BottomEnd).padding(14.dp)
                .clip(RoundedCornerShape(6.dp)).background(Color.Black.copy(alpha = 0.55f)).padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }
    if (o.recordingBadge && state.recording.isRecording) {
        val pulse by rememberInfiniteTransition().animateFloat(
            0.35f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse),
        )
        Row(
            Modifier.align(Alignment.TopCenter).padding(12.dp)
                .clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.6f)).padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            StatusDot(Studio.Record.copy(alpha = pulse))
            Spacer(Modifier.width(6.dp))
            NoTruncText("REC", style = MaterialTheme.typography.labelMedium)
        }
    }
}

/** Applies brightness / contrast / warmth (0..100, 50 = neutral) to a colour. */
fun Color.graded(look: LookState): Color {
    val b = (look.brightness - 50) / 100f
    val c = look.contrast / 50f
    val w = (look.warmth - 50) / 100f
    fun ch(v: Float, shift: Float) = ((v - 0.5f) * c + 0.5f + b * 0.6f + shift).coerceIn(0f, 1f)
    return Color(ch(red, w * 0.22f), ch(green, w * 0.05f), ch(blue, -w * 0.22f), alpha)
}
