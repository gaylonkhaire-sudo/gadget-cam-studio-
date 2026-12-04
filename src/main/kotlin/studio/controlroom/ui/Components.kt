package studio.controlroom.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

val PanelShape = RoundedCornerShape(20.dp)

/** Elevated translucent glass panel with a 1dp warm border. */
@Composable
fun GlassPanel(
    modifier: Modifier = Modifier,
    padding: Dp = 18.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier
            .clip(PanelShape)
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF231B17).copy(alpha = 0.92f), Color(0xFF1A1411).copy(alpha = 0.86f)),
                ),
            )
            .background(
                Brush.linearGradient(
                    listOf(Color.White.copy(alpha = 0.045f), Color.Transparent, Color.White.copy(alpha = 0.015f)),
                ),
            )
            .border(1.dp, Studio.Border, PanelShape)
            .padding(padding),
        content = content,
    )
}

/**
 * Pill button. Width always wraps its label: text never truncates or ellipsizes, so
 * parents are expected to wrap (FlowRow) rather than squeeze pills.
 */
@Composable
fun Pill(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selectedColor: Color = Studio.Amber,
    selectedTextColor: Color = Studio.Canvas,
    enabled: Boolean = true,
    compact: Boolean = false,
    leading: (@Composable RowScope.() -> Unit)? = null,
) {
    val bg by animateColorAsState(if (selected) selectedColor else Studio.GlassHigh.copy(alpha = 0.7f))
    val fg by animateColorAsState(
        when {
            !enabled -> Studio.Muted
            selected -> selectedTextColor
            else -> Studio.Ivory
        },
    )
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = CircleShape,
        color = bg,
        contentColor = fg,
        border = BorderStroke(1.dp, if (selected) selectedColor else Studio.Border),
        modifier = modifier.pointerHoverIcon(PointerIcon.Hand),
    ) {
        Row(
            Modifier.padding(
                if (compact) PaddingValues(horizontal = 11.dp, vertical = 6.dp)
                else PaddingValues(horizontal = 15.dp, vertical = 8.dp),
            ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            leading?.invoke(this)
            NoTruncText(text, style = if (compact) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelLarge, color = fg)
        }
    }
}

/** Static status pill (e.g. "Ready"). */
@Composable
fun StatusPill(text: String, color: Color, modifier: Modifier = Modifier, dot: Boolean = true) {
    Row(
        modifier
            .clip(CircleShape)
            .background(color.copy(alpha = 0.22f))
            .border(1.dp, color.copy(alpha = 0.7f), CircleShape)
            .padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (dot) {
            StatusDot(if (color == Studio.Emerald) Studio.EmeraldBright else color, 7.dp)
            Spacer(Modifier.width(7.dp))
        }
        NoTruncText(text, style = MaterialTheme.typography.labelMedium, color = Studio.Ivory)
    }
}

@Composable
fun StatusDot(color: Color, size: Dp = 9.dp, modifier: Modifier = Modifier) {
    Box(modifier.size(size).clip(CircleShape).background(color))
}

@Composable
fun NoTruncText(
    text: String,
    modifier: Modifier = Modifier,
    style: androidx.compose.ui.text.TextStyle = MaterialTheme.typography.bodyMedium,
    color: Color = Studio.Ivory,
) {
    Text(text, modifier = modifier, style = style, color = color, maxLines = 1, softWrap = false, overflow = TextOverflow.Visible)
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, trailing: (@Composable RowScope.() -> Unit)? = null) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleMedium, color = Studio.Ivory, modifier = Modifier.weight(1f))
        trailing?.invoke(this)
    }
}

@Composable
fun Caption(text: String, modifier: Modifier = Modifier, color: Color = Studio.Secondary) {
    Text(text, modifier = modifier, style = MaterialTheme.typography.bodySmall, color = color)
}
