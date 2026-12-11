package br.com.gabaritei.piloto

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import kotlin.math.abs

private val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold)
)
private val BaseTypography = Typography()
private val GabariteiTypography = Typography(
    displayLarge = BaseTypography.displayLarge.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    displayMedium = BaseTypography.displayMedium.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    displaySmall = BaseTypography.displaySmall.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    headlineLarge = BaseTypography.headlineLarge.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    headlineMedium = BaseTypography.headlineMedium.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    headlineSmall = BaseTypography.headlineSmall.copy(fontFamily = Inter, fontFeatureSettings = "tnum"),
    titleLarge = BaseTypography.titleLarge.copy(fontFamily = Inter),
    titleMedium = BaseTypography.titleMedium.copy(fontFamily = Inter),
    titleSmall = BaseTypography.titleSmall.copy(fontFamily = Inter),
    bodyLarge = BaseTypography.bodyLarge.copy(fontFamily = Inter),
    bodyMedium = BaseTypography.bodyMedium.copy(fontFamily = Inter),
    bodySmall = BaseTypography.bodySmall.copy(fontFamily = Inter),
    labelLarge = BaseTypography.labelLarge.copy(fontFamily = Inter),
    labelMedium = BaseTypography.labelMedium.copy(fontFamily = Inter),
    labelSmall = BaseTypography.labelSmall.copy(fontFamily = Inter)
)

object GabariteiTokens {
    val PrimaryAction = Color(0xFF2854D8)
    val OnPrimaryAction = Color.White

    private val LightAccents = listOf(
        Color(0xFF2563EB),
        Color(0xFF059669),
        Color(0xFFD97706),
        Color(0xFF7C3AED),
        Color(0xFFDB2777),
        Color(0xFF0891B2)
    )
    private val DarkAccents = listOf(
        Color(0xFF60A5FA),
        Color(0xFF34D399),
        Color(0xFFFBBF24),
        Color(0xFFA78BFA),
        Color(0xFFF472B6),
        Color(0xFF22D3EE)
    )

    @Composable fun isDark(): Boolean = MaterialTheme.colorScheme.surface.luminance() < 0.4f

    @Composable fun surfaceHigh(): Color = if (isDark()) Color(0xFF192842) else Color.White
    @Composable fun inputContainer(): Color = if (isDark()) Color(0xFF0F192B) else Color(0xFFF7F9FD)
    @Composable fun primarySoft(): Color = if (isDark()) Color(0xFF8EAFFF).copy(alpha = 0.14f) else Color(0xFF2854D8).copy(alpha = 0.10f)
    @Composable fun primaryBorder(): Color = if (isDark()) Color(0xFF8EAFFF).copy(alpha = 0.28f) else Color(0xFF2854D8).copy(alpha = 0.24f)

    @Composable fun success(): Color = if (isDark()) Color(0xFF34D399) else Color(0xFF0F8A64)
    @Composable fun successBg(): Color = if (isDark()) Color(0xFF10B981).copy(alpha = 0.13f) else Color(0xFFECF8F3)
    @Composable fun successBorder(): Color = if (isDark()) Color(0xFF34D399).copy(alpha = 0.34f) else Color(0xFFB8E5D4)

    @Composable fun warning(): Color = if (isDark()) Color(0xFFFBBF24) else Color(0xFFB45309)
    @Composable fun warningBg(): Color = if (isDark()) Color(0xFFFBBF24).copy(alpha = 0.13f) else Color(0xFFFEF6E7)
    @Composable fun warningBorder(): Color = if (isDark()) Color(0xFFFBBF24).copy(alpha = 0.32f) else Color(0xFFF5D491)

    @Composable fun error(): Color = if (isDark()) Color(0xFFF87171) else Color(0xFFDC2626)
    @Composable fun errorBg(): Color = if (isDark()) Color(0xFFF87171).copy(alpha = 0.13f) else Color(0xFFFEF2F2)
    @Composable fun errorBorder(): Color = if (isDark()) Color(0xFFF87171).copy(alpha = 0.32f) else Color(0xFFFECACA)

    @Composable fun accuracyColor(percent: Double?): Color = when {
        percent == null -> MaterialTheme.colorScheme.onSurfaceVariant
        percent >= 70.0 -> success()
        percent >= 50.0 -> warning()
        else -> error()
    }

    @Composable fun accuracyBg(percent: Double?): Color = when {
        percent == null -> MaterialTheme.colorScheme.surfaceVariant
        percent >= 70.0 -> successBg()
        percent >= 50.0 -> warningBg()
        else -> errorBg()
    }

    @Composable fun disciplineAccent(key: String): Color {
        val palette = if (isDark()) DarkAccents else LightAccents
        if (key.isBlank()) return palette[0]
        val hash = key.lowercase().fold(0) { acc, ch -> (acc * 31) + ch.code }
        return palette[abs(hash) % palette.size]
    }
}

@Composable fun GabariteiTheme(mode: String = "system", content: @Composable () -> Unit) {
    val dark = when (mode) {
        "light" -> false
        "dark" -> true
        else -> isSystemInDarkTheme()
    }
    val colors = if (dark) darkColorScheme(
        primary = Color(0xFF8EAFFF),
        onPrimary = Color(0xFF082253),
        primaryContainer = Color(0xFF2854D8),
        onPrimaryContainer = Color.White,
        secondary = Color(0xFF90ACD6),
        secondaryContainer = Color(0xFF1D2D48),
        onSecondaryContainer = Color(0xFFDCE8FF),
        background = Color(0xFF0B1220),
        onBackground = Color(0xFFF2F6FF),
        surface = Color(0xFF142137),
        onSurface = Color(0xFFF2F6FF),
        surfaceVariant = Color(0xFF1D2D48),
        onSurfaceVariant = Color(0xFF9EB0CC),
        outline = Color(0xFF526887),
        outlineVariant = Color(0xFF263855),
        error = Color(0xFFF87171)
    ) else lightColorScheme(
        primary = Color(0xFF2854D8),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFE7EEFF),
        onPrimaryContainer = Color(0xFF183D9F),
        secondary = Color(0xFF466384),
        secondaryContainer = Color(0xFFE9EFF8),
        onSecondaryContainer = Color(0xFF24446A),
        background = Color(0xFFF0F4FA),
        onBackground = Color(0xFF17243B),
        surface = Color.White,
        onSurface = Color(0xFF17243B),
        surfaceVariant = Color(0xFFE9EFF8),
        onSurfaceVariant = Color(0xFF5A6D88),
        outline = Color(0xFF93A4BC),
        outlineVariant = Color(0xFFDCE4F0),
        error = Color(0xFFDC2626)
    )
    MaterialTheme(colorScheme = colors, typography = GabariteiTypography, content = content)
}
