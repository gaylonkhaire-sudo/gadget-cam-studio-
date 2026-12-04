package studio.controlroom.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.unit.dp
import studio.controlroom.state.ChannelSource
import studio.controlroom.state.DeviceAccess
import studio.controlroom.state.Scene
import studio.controlroom.state.SceneLayout
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel

@Composable
fun ScenesPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        SectionTitle("Scenes")
        Caption("Click a scene to put it on air")
        Spacer(Modifier.height(14.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            state.scenes.forEach { scene ->
                SceneButton(scene, active = scene.id == state.activeSceneId, onClick = { vm.selectScene(scene.id) }, onDelete = { vm.deleteScene(scene.id) })
            }
        }
        Spacer(Modifier.height(10.dp))
        Pill("+ Save Scene", selected = false, onClick = vm::beginSaveScene)
    }
}

@Composable
fun InputsPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        SectionTitle("Connected Inputs") {
            IconButton(onClick = vm::rescan, modifier = Modifier.size(32.dp).pointerHoverIcon(PointerIcon.Hand)) {
                Icon(Icons.Rounded.Refresh, contentDescription = "Rescan devices", tint = Studio.Secondary, modifier = Modifier.size(18.dp))
            }
        }
        Spacer(Modifier.height(10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (state.cameras.isEmpty()) {
                InputRow(
                    Icons.Rounded.Videocam, "Cam 1 • 4K",
                    if (state.camerasScanned) "Waiting for a USB camera" else "Looking for cameras…",
                    Studio.Muted,
                )
            } else {
                state.cameras.forEach { InputRow(Icons.Rounded.Videocam, it.label, it.device ?: "", Studio.EmeraldBright) }
            }
            if (state.phoneCam) InputRow(Icons.Rounded.PhoneAndroid, "Phone Cam • 1080p", "Waiting for phone to connect", Studio.Caution)
            state.channels.filter { it.isLive }.forEach { ch ->
                InputRow(Icons.Rounded.Mic, "${ch.name} • 48 kHz", (ch.source as ChannelSource.Live).device, Studio.EmeraldBright)
            }
        }
        if (state.cameras.isEmpty() && state.camerasScanned) {
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = vm::openCameraSettings, modifier = Modifier.pointerHoverIcon(PointerIcon.Hand)) {
                Text("Camera not showing? Check camera privacy", color = Studio.Amber, style = MaterialTheme.typography.labelMedium)
            }
        }
        if (state.deviceAccess == DeviceAccess.Declined || state.deviceAccess == DeviceAccess.AskFirst) {
            Spacer(Modifier.height(6.dp))
            Pill("Connect My Mics", selected = true, onClick = vm::allowDevices, compact = true)
        }
    }
}

@Composable
private fun InputRow(icon: ImageVector, title: String, subtitle: String, dot: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        StatusDot(dot)
        Spacer(Modifier.width(10.dp))
        Icon(icon, contentDescription = null, tint = Studio.Secondary, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            NoTruncText(title, style = MaterialTheme.typography.labelLarge)
            if (subtitle.isNotEmpty()) Caption(subtitle)
        }
    }
}

@Composable
private fun SceneButton(scene: Scene, active: Boolean, onClick: () -> Unit, onDelete: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = if (active) Studio.Amber.copy(alpha = 0.16f) else Studio.GlassHigh.copy(alpha = 0.55f),
        border = BorderStroke(1.dp, if (active) Studio.Amber else Studio.Border),
        modifier = Modifier.fillMaxWidth().pointerHoverIcon(PointerIcon.Hand),
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            LayoutGlyph(scene.layout, if (active) Studio.Amber else Studio.Secondary)
            Spacer(Modifier.width(12.dp))
            Text(
                scene.name,
                style = MaterialTheme.typography.labelLarge,
                color = if (active) Studio.Ivory else Studio.Ivory.copy(alpha = 0.9f),
                modifier = Modifier.weight(1f),
            )
            if (active) StatusPill("On Air", Studio.Emerald)
            if (!scene.builtIn) {
                IconButton(onClick = onDelete, modifier = Modifier.size(28.dp)) {
                    Icon(Icons.Rounded.Close, contentDescription = "Delete scene", tint = Studio.Muted, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@Composable
fun LayoutGlyph(layout: SceneLayout, color: Color, modifier: Modifier = Modifier.size(width = 30.dp, height = 20.dp)) {
    Canvas(modifier) {
        val g = 2.dp.toPx()
        val r = CornerRadius(2.dp.toPx())
        fun box(x: Float, y: Float, w: Float, h: Float, a: Float = 1f) =
            drawRoundRect(color.copy(alpha = a), Offset(x, y), Size(w, h), r)
        val w = size.width
        val h = size.height
        when (layout) {
            SceneLayout.Full -> box(0f, 0f, w, h)
            SceneLayout.Split -> { box(0f, 0f, (w - g) / 2, h); box((w + g) / 2, 0f, (w - g) / 2, h) }
            SceneLayout.PictureInPicture -> { box(0f, 0f, w, h, 0.55f); box(w * 0.58f, h * 0.5f, w * 0.38f, h * 0.42f) }
            SceneLayout.Grid -> {
                val cw = (w - g) / 2
                val chh = (h - g) / 2
                box(0f, 0f, cw, chh); box(cw + g, 0f, cw, chh); box(0f, chh + g, cw, chh); box(cw + g, chh + g, cw, chh)
            }
        }
    }
}
