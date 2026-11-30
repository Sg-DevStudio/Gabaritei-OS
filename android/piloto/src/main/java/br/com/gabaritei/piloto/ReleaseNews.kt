package br.com.gabaritei.piloto

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter

internal data class ReleaseNews(val version: String, val date: LocalDate, val changes: List<ReleaseChange>) {
    companion object {
        val sources = listOf(
            "https://github.com/Sg-DevStudio/Gabaritei-OS/releases/latest/download/novidades.json",
            "https://sg-devstudio.github.io/Gabaritei-OS/data/novidades.json",
            "https://app-gestao-estudos.web.app/data/novidades.json"
        )

        fun parse(text: String): List<ReleaseNews> {
            val versions = JSONObject(text).getJSONArray("versoes").objects()
            return versions.take(20).mapNotNull { row ->
                val version = row.optString("versao")
                val date = runCatching { LocalDate.parse(row.optString("data")) }.getOrNull()
                val changes = row.optJSONArray("mudancas")?.objects().orEmpty().take(20).mapNotNull { change ->
                    val platform = change.optString("plataforma")
                    val title = change.optString("titulo")
                    val detail = change.optString("texto")
                    if (platform !in setOf("ambos", "android", "web") || title.length !in 1..120 || detail.length !in 1..600) null
                    else ReleaseChange(platform, title, detail)
                }
                if (!version.matches(Regex("[0-9]+\\.[0-9]+\\.[0-9]+(?:-[A-Za-z0-9.-]+)?")) ||
                    version.length > 40 || date == null || changes.isEmpty()) null else ReleaseNews(version, date, changes)
            }
        }

        fun merge(primary: List<ReleaseNews>, fallback: List<ReleaseNews>) =
            (primary + fallback).distinctBy { it.version }.sortedByDescending { it.date }.take(20)
    }
}

internal data class ReleaseChange(val platform: String, val title: String, val detail: String) {
    val label: String get() = when(platform) {
        "android" -> "Android"
        "web" -> "Site"
        else -> "Site e Android"
    }
}

@Composable
internal fun ReleaseNotes(entry: ReleaseNews) {
    Text("Versão ${entry.version} · ${entry.date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy"))}",
        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
    entry.changes.forEach { change ->
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(change.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Text(change.label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(change.detail, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
internal fun ReleaseNewsDialog(updates: AppUpdates, onClose: () -> Unit) {
    val entries by updates.news.collectAsState()
    LaunchedEffect(updates) { updates.loadNews() }
    AlertDialog(onDismissRequest = onClose, title = { Text("Novidades do Gabaritei") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(13.dp)) {
            if (entries.isEmpty()) Text("Carregando novidades…", style = MaterialTheme.typography.bodySmall)
            entries.forEachIndexed { i, entry ->
                if (i > 0) HorizontalDivider()
                ReleaseNotes(entry)
            }
        }
    }, confirmButton = { TextButton(onClick = onClose) { Text("Fechar") } })
}
