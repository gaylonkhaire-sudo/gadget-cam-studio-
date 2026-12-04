package studio.controlroom.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import studio.controlroom.audio.Dsp
import studio.controlroom.state.ChannelSource
import studio.controlroom.state.ChannelState
import studio.controlroom.state.DeviceAccess
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel
import studio.controlroom.state.formatDb

const val SWEET_SPOT_DB = -12f

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AudioMixPanel(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            NoTruncText("Studio Audio Mix", style = MaterialTheme.typography.titleMedium)
            HeaderChip("Sweet Spot -12 dB", Studio.Amber)
            HeaderChip("Clean Monitor • No BT SCO", Studio.Secondary)
        }
        Spacer(Modifier.height(4.dp))
        Caption("Keep your voice peaking near the amber line. Use wired headphones to monitor.")
        AccessBanner(state, vm)
        Spacer(Modifier.height(14.dp))
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            state.channels.forEach { ch ->
                ChannelStrip(ch, audible = state.audible(ch), vm = vm)
            }
        }
    }
}

@Composable
private fun HeaderChip(text: String, color: Color) {
    Row(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(color.copy(alpha = 0.12f))
            .border(1.dp, color.copy(alpha = 0.45f), RoundedCornerShape(50))
            .padding(horizontal = 11.dp, vertical = 4.dp),
    ) {
        NoTruncText(text, style = MaterialTheme.typography.labelMedium, color = if (color == Studio.Amber) Studio.Amber else Studio.Ivory)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccessBanner(state: StudioUiState, vm: StudioViewModel) {
    val (text, actions) = when (state.deviceAccess) {
        DeviceAccess.AskFirst, DeviceAccess.Declined ->
            "Microphones are off, so you're seeing demo levels." to listOf("Connect My Mics" to vm::allowDevices)
        DeviceAccess.Checking -> "Looking for microphones…" to emptyList()
        DeviceAccess.NoDevices ->
            "No microphones found. Plug in a USB mic, then press Rescan. Showing demo levels for now." to
                listOf("Rescan" to vm::rescan, "Microphone Privacy" to vm::openMicSettings)
        DeviceAccess.Blocked ->
            "Your mics are connected but sending silence. Windows may be blocking microphone access for desktop apps." to
                listOf("Open Microphone Privacy" to vm::openMicSettings, "Rescan" to vm::rescan)
        DeviceAccess.Granted -> return
    }
    Spacer(Modifier.height(12.dp))
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Studio.Amber.copy(alpha = 0.08f))
            .border(1.dp, Studio.Amber.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .padding(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Info, null, tint = Studio.Amber, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium, color = Studio.Ivory)
        }
        if (actions.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                actions.forEachIndexed { i, (label, action) ->
                    Pill(label, selected = i == 0, onClick = action, compact = true)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChannelStrip(ch: ChannelState, audible: Boolean, vm: StudioViewModel) {
    val statusText = when (val src = ch.source) {
        is ChannelSource.Live -> "Live • ${src.device}"
        ChannelSource.Demo -> "Demo level"
        ChannelSource.NotConnected -> "Not connected"
        ChannelSource.PhoneOff -> "Turn on Phone Cam to use"
        ChannelSource.WaitingForPhone -> "Waiting for phone"
        is ChannelSource.Error -> "Couldn't open • ${src.reason}"
    }
    val statusColor = when (ch.source) {
        is ChannelSource.Live -> Studio.EmeraldBright
        ChannelSource.Demo -> Studio.Amber
        is ChannelSource.Error -> Studio.Record
        ChannelSource.WaitingForPhone -> Studio.Caution
        else -> Studio.Muted
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Studio.Canvas.copy(alpha = 0.45f))
            .border(1.dp, Studio.Border, RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StatusDot(statusColor, 8.dp)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                NoTruncText(ch.name, style = MaterialTheme.typography.titleSmall)
                Text(statusText, style = MaterialTheme.typography.bodySmall, color = Studio.Secondary)
            }
            Spacer(Modifier.width(10.dp))
            NoTruncText(
                if (ch.mute) "Muted" else formatDb(ch.levelDb),
                style = MonoDigits.copy(fontSize = MaterialTheme.typography.titleMedium.fontSize),
                color = when {
                    ch.mute -> Studio.Muted
                    ch.levelDb > -3f -> Studio.Record
                    ch.levelDb > SWEET_SPOT_DB - 6f -> Studio.Amber
                    else -> Studio.Ivory
                },
            )
        }
        Spacer(Modifier.height(10.dp))
        LevelMeter(ch.levelDb, ch.peakDb, Modifier.fillMaxWidth().height(12.dp).alpha(if (audible) 1f else 0.35f))
        Spacer(Modifier.height(10.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill("Solo", ch.solo, { vm.toggleSolo(ch.id) }, compact = true, selectedColor = Studio.Caution)
            Pill("Mute", ch.mute, { vm.toggleMute(ch.id) }, compact = true, selectedColor = Studio.Record, selectedTextColor = Studio.Ivory)
            Pill("Voice Boost", ch.voiceBoost, { vm.toggleVoiceBoost(ch.id) }, compact = true)
            Pill("Peak Guard", ch.peakGuard, { vm.togglePeakGuard(ch.id) }, compact = true)
            Pill("Limiter", ch.limiter, { vm.toggleLimiter(ch.id) }, compact = true)
        }
    }
}

/** Horizontal meter from -60 to 0 dBFS with a sweet-spot marker and peak hold. */
@Composable
fun LevelMeter(levelDb: Float, peakDb: Float, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        fun x(db: Float) = ((db - Dsp.FLOOR_DB) / -Dsp.FLOOR_DB).coerceIn(0f, 1f) * size.width
        val r = CornerRadius(size.height / 2)
        drawRoundRect(Studio.GlassHigh, cornerRadius = r)
        val fill = x(levelDb)
        if (fill > 0f) {
            drawRoundRect(
                Brush.horizontalGradient(
                    0f to Studio.Emerald,
                    0.62f to Studio.EmeraldBright,
                    0.8f to Studio.Amber,
                    0.95f to Studio.Record,
                    startX = 0f,
                    endX = size.width,
                ),
                size = Size(fill, size.height),
                cornerRadius = r,
            )
        }
        // Sweet spot line
        val sx = x(SWEET_SPOT_DB)
        drawLine(Studio.Amber, Offset(sx, -2f), Offset(sx, size.height + 2f), strokeWidth = 2.dp.toPx())
        // Peak hold
        if (peakDb > Dsp.FLOOR_DB + 1) {
            val px = x(peakDb).coerceAtLeast(2f)
            drawLine(Studio.Ivory.copy(alpha = 0.9f), Offset(px, 1f), Offset(px, size.height - 1f), strokeWidth = 2.dp.toPx())
        }
    }
}
