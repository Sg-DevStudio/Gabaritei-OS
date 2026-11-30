package br.com.gabaritei.piloto

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.util.Locale

data class StudyMaterial(val name: String, val firstPage: Int?, val lastPage: Int?, val section: String = "") {
    val pages: Int get() = if (firstPage != null && lastPage != null) lastPage - firstPage + 1 else 0

    fun json() = JSONObject().put("nome", name).also {
        if (firstPage != null) it.put("paginaInicial", firstPage).put("paginaFinal", lastPage)
        if (section.isNotEmpty()) it.put("trecho", section)
    }

    companion object {
        fun read(row: JSONObject?): StudyMaterial? {
            val value = row?.optJSONObject("materialEstudo") ?: return null
            fun page(key: String) = if (value.isNull(key)) "" else value.get(key).toString()
            return runCatching {
                MaterialDraft(value.opt("nome") as? String ?: "", page("paginaInicial"), page("paginaFinal"), value.opt("trecho") as? String ?: "").parse()
            }.getOrNull()
        }
    }
}

internal data class MaterialDraft(val name: String = "", val first: String = "", val last: String = "", val section: String = "") {
    fun parse(): StudyMaterial? {
        val title = name.trim()
        val marker = section.trim()
        if (title.isEmpty() && first.isEmpty() && last.isEmpty() && marker.isEmpty()) return null
        require(title.length in 1..160) { "Informe o nome do material (até 160 caracteres)." }
        require(marker.length <= 160) { "O trecho estudado pode ter até 160 caracteres." }
        if (first.isEmpty() && last.isEmpty()) return StudyMaterial(title, null, null, marker)
        val from = first.toIntOrNull()
        val to = if (last.isEmpty()) from else last.toIntOrNull()
        require(from != null && to != null && from in 1..99999 && to in from..99999) {
            "Informe páginas entre 1 e 99.999, na ordem em que aparecem no material."
        }
        return StudyMaterial(title, from, to, marker)
    }

    companion object {
        val saver = listSaver<MaterialDraft, String>(
            save = { listOf(it.name, it.first, it.last, it.section) },
            restore = { MaterialDraft(it[0], it[1], it[2], it[3]) }
        )
    }
}

@Composable
internal fun StudyMaterialFields(draft: MaterialDraft, onChange: (MaterialDraft) -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(draft.name.isNotEmpty()) }
    HorizontalDivider()
    TextButton(onClick = { expanded = !expanded }) {
        Text(if (expanded) "Ocultar campos do material" else "Registrar progresso em PDF ou material")
    }
    if (expanded) {
        OutlinedTextField(draft.name, { onChange(draft.copy(name = it.take(160))) },
            modifier = Modifier.fillMaxWidth(), label = { Text("Nome do material") }, singleLine = true)
        val numeric = KeyboardOptions(keyboardType = KeyboardType.Number)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(draft.first, { onChange(draft.copy(first = it)) }, Modifier.weight(1f),
                label = { Text("Pág. inicial") }, singleLine = true, keyboardOptions = numeric)
            OutlinedTextField(draft.last, { onChange(draft.copy(last = it)) }, Modifier.weight(1f),
                label = { Text("Pág. final") }, singleLine = true, keyboardOptions = numeric)
        }
        OutlinedTextField(draft.section, { onChange(draft.copy(section = it.take(160))) }, Modifier.fillMaxWidth(),
            label = { Text("Trecho estudado") }, placeholder = { Text("Capítulo 3 ou vídeo até 18:30") }, singleLine = true)
        Text("Para uma página, preencha só a inicial. As páginas e o trecho são opcionais.",
            style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun StudyMaterialStatistics(activities: List<StudyActivity>) {
    val grouped = remember(activities) {
        activities.filter { it.material != null }
            .sortedWith(compareByDescending<StudyActivity> { it.date }.thenByDescending { it.registeredAt }.thenByDescending { it.id })
            .groupBy { it.material!!.name.lowercase(Locale.ROOT) }
    }
    val entries = remember(grouped) { grouped.values.toList() }
    var showAll by remember { mutableStateOf(false) }
    fun count(n: Long, singular: String, plural: String) =
        "${String.format(Locale.forLanguageTag("pt-BR"), "%,d", n)} ${if (n == 1L) singular else plural}"
    Block {
        Text("Progresso em materiais", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        if (entries.isEmpty()) {
            Text("Registre um PDF, uma apostila ou outro material para acompanhar seu progresso aqui.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            val rows = entries.flatten()
            Text(listOf(count(rows.sumOf { it.material!!.pages.toLong() }, "página estudada", "páginas estudadas"),
                count(rows.size.toLong(), "sessão com material", "sessões com material"),
                count(entries.size.toLong(), "material", "materiais")).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall)
            entries.take(if (showAll) entries.size else 5).forEach { sessions ->
                val latest = sessions.first().material!!
                val work = sessions.mapNotNull { it.material }
                val pages = work.sumOf { it.pages.toLong() }
                val latestProgress = work.firstOrNull { it.pages > 0 || it.section.isNotEmpty() }
                HorizontalDivider()
                Text(latest.name, fontWeight = FontWeight.Medium)
                Text(buildList {
                    add(count(sessions.size.toLong(), "sessão", "sessões"))
                    if (pages > 0) add(count(pages, "página", "páginas"))
                    if (latestProgress != null && latestProgress.pages > 0) {
                        add(if (latestProgress.firstPage == latestProgress.lastPage) "Última página: ${latestProgress.lastPage}"
                            else "Últimas páginas: ${latestProgress.firstPage}–${latestProgress.lastPage}")
                    }
                    if (!latestProgress?.section.isNullOrEmpty()) add("Último trecho: ${latestProgress?.section}")
                }.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (entries.size > 5) TextButton(onClick = { showAll = !showAll }) {
                Text(if (showAll) "Mostrar menos" else "Ver todos os materiais")
            }
        }
    }
}
