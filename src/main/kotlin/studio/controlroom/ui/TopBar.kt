package studio.controlroom.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Headphones
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.SdStorage
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import studio.controlroom.state.StudioTab
import studio.controlroom.state.StudioUiState
import studio.controlroom.state.StudioViewModel

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TopBar(state: StudioUiState, vm: StudioViewModel, modifier: Modifier = Modifier) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val wide = maxWidth >= 1180.dp
        if (wide) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TitleBlock(state)
                Spacer(Modifier.size(28.dp))
                Tabs(state, vm)
                Spacer(Modifier.weight(1f))
                StatusToggles(state, vm)
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TitleBlock(state)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Tabs(state, vm)
                    StatusToggles(state, vm)
                }
            }
        }
    }
}

@Composable
private fun TitleBlock(state: StudioUiState) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        NoTruncText("Control Room", style = MaterialTheme.typography.titleLarge)
        Spacer(Modifier.size(12.dp))
        if (state.recording.isRecording) StatusPill("Recording", Studio.Record)
        else StatusPill("Ready", Studio.Emerald)
    }
}

@Composable
private fun Tabs(state: StudioUiState, vm: StudioViewModel) {
    Row(
        Modifier
            .clip(CircleShape)
            .background(Studio.Glass.copy(alpha = 0.85f))
            .border(1.dp, Studio.Border, CircleShape)
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        StudioTab.entries.forEach { tab ->
            Pill(tab.label, selected = state.tab == tab, onClick = { vm.selectTab(tab) })
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatusToggles(state: StudioUiState, vm: StudioViewModel) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        StatusToggle("Monitor My Voice", Icons.Rounded.Headphones, state.monitorVoice, vm::toggleMonitor)
        StatusToggle(
            text = when {
                !state.saveToDisk -> "SSD Ready"
                state.ssdReady -> "SSD Ready"
                else -> "SSD Almost Full"
            },
            icon = Icons.Rounded.SdStorage,
            on = state.ssdReady,
            onClick = vm::toggleSaveToDisk,
            onColor = Studio.Emerald,
        )
        StatusToggle("Phone Cam", Icons.Rounded.PhoneAndroid, state.phoneCam, vm::togglePhoneCam)
    }
}

@Composable
private fun StatusToggle(
    text: String,
    icon: ImageVector,
    on: Boolean,
    onClick: () -> Unit,
    onColor: androidx.compose.ui.graphics.Color = Studio.Amber,
) {
    Pill(
        text = text,
        selected = on,
        onClick = onClick,
        selectedColor = onColor,
        selectedTextColor = if (onColor == Studio.Emerald) Studio.Ivory else Studio.Canvas,
        leading = {
            Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp))
        },
    )
}
