package studio.controlroom.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** Warm Dark Liquid Glass palette. */
object Studio {
    val Canvas = Color(0xFF120E0C)
    val Glass = Color(0xFF1C1613)
    val GlassHigh = Color(0xFF241C18)
    val Border = Color(0xFF2A211B)
    val BorderBright = Color(0xFF3A2E25)
    val Amber = Color(0xFFE59A54)
    val AmberDim = Color(0xFF6B4A2C)
    val Ivory = Color(0xFFF7EFE8)
    val Secondary = Color(0xFFB8ACA2)
    val Muted = Color(0xFF7D7168)
    val Emerald = Color(0xFF2E7D5B)
    val EmeraldBright = Color(0xFF4CC38A)
    val Record = Color(0xFFD9423A)
    val Caution = Color(0xFFE5C454)
}

private val scheme = darkColorScheme(
    primary = Studio.Amber,
    onPrimary = Studio.Canvas,
    secondary = Studio.Emerald,
    onSecondary = Studio.Ivory,
    background = Studio.Canvas,
    onBackground = Studio.Ivory,
    surface = Studio.Glass,
    onSurface = Studio.Ivory,
    surfaceVariant = Studio.GlassHigh,
    onSurfaceVariant = Studio.Secondary,
    outline = Studio.Border,
    outlineVariant = Studio.Border,
    error = Studio.Record,
    onError = Studio.Ivory,
)

private val typography = Typography().let { base ->
    base.copy(
        titleLarge = base.titleLarge.copy(fontWeight = FontWeight.SemiBold, fontSize = 22.sp, letterSpacing = 0.2.sp),
        titleMedium = base.titleMedium.copy(fontWeight = FontWeight.SemiBold, fontSize = 16.sp),
        titleSmall = base.titleSmall.copy(fontWeight = FontWeight.SemiBold, fontSize = 14.sp),
        labelLarge = base.labelLarge.copy(fontWeight = FontWeight.Medium, fontSize = 13.sp),
        labelMedium = base.labelMedium.copy(fontWeight = FontWeight.Medium, fontSize = 12.sp),
        bodyMedium = base.bodyMedium.copy(fontSize = 13.sp),
        bodySmall = base.bodySmall.copy(fontSize = 12.sp),
    )
}

val MonoDigits = TextStyle(fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold)

@Composable
fun ControlRoomTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, typography = typography) {
        // Desktop is pointer-driven: don't pad pills out to 48dp touch targets.
        CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified, content = content)
    }
}
