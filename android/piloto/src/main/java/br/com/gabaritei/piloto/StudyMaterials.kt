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

data class StudyMaterial(val name: String, val firstPage: Int?, val lastPage: Int?, val section: String = "", val totalPages: Int? = null) {
    val pages: Int get() = if (firstPage != null && lastPage != null) lastPage - firstPage + 1 else 0

    fun json() = JSONObject().put("nome", name).also {
        if (firstPage != null) it.put("paginaInicial", firstPage).put("paginaFinal", lastPage)
        if (section.isNotEmpty()) it.put("trecho", section)
        if (totalPages != null) it.put("totalPaginas", totalPages)
    }

    companion object {
        fun read(row: JSONObject?): StudyMaterial? {
            val value = row?.optJSONObject("materialEstudo") ?: return null
            fun page(key: String) = if (value.isNull(key)) "" else value.get(key).toString()
            return runCatching {
                MaterialDraft(value.opt("nome") as? String ?: "", page("paginaInicial"), page("paginaFinal"), value.opt("trecho") as? String ?: "", page("totalPaginas")).parse()
            }.getOrNull()
        }
    }
}

internal data class MaterialDraft(val name: String = "", val first: String = "", val last: String = "", val section: String = "", val total: String = "") {
    fun parse(): StudyMaterial? {
        val title = name.trim()
        val marker = section.trim()
        if (title.isEmpty() && first.isEmpty() && last.isEmpty() && marker.isEmpty() && total.isEmpty()) return null
        require(title.length in 1..160) { "Informe o nome do material (até 160 caracteres)." }
        require(marker.length <= 160) { "O trecho estudado pode ter até 160 caracteres." }
        val totalPages = total.toIntOrNull()
        require(total.isEmpty() || totalPages != null && totalPages in 1..99999) { "Informe um total entre 1 e 99.999 páginas." }
        if (first.isEmpty() && last.isEmpty()) return StudyMaterial(title, null, null, marker, totalPages)
        val from = first.toIntOrNull()
        val to = if (last.isEmpty()) from else last.toIntOrNull()
        require(from != null && to != null && from in 1..99999 && to in from..99999) {
            "Informe páginas entre 1 e 99.999, na ordem em que aparecem no material."
        }
        require(totalPages == null || to <= totalPages) { "A página final supera o total de páginas do material." }
        return StudyMaterial(title, from, to, marker, totalPages)
    }

    companion object {
        val saver = listSaver<MaterialDraft, String>(
            save = { listOf(it.name, it.first, it.last, it.section, it.total) },
            restore = { MaterialDraft(it[0], it[1], it[2], it[3], it.getOrElse(4) { "" }) }
        )
    }
}

internal data class MaterialProgress(val name: String, val pages: Int, val sessions: Int, val total: Int?, val next: Int?, val latestProgress: StudyMaterial?, val topicId: String?) {
    fun draft() = MaterialDraft(
        name = name,
        first = next?.toString().orEmpty(),
        section = if (next == null) latestProgress?.section.orEmpty() else "",
        total = total?.toString().orEmpty()
    )
}

internal fun materialProgress(activities: List<StudyActivity>): List<MaterialProgress> = activities
    .filter { it.material != null }
    .sortedWith(compareByDescending<StudyActivity> { it.date }.thenByDescending { it.registeredAt }.thenByDescending { it.id })
    .groupBy { it.material!!.name.lowercase(Locale.ROOT) }
    .values.map { sessions ->
        val work = sessions.mapNotNull { it.material }
        var pages = 0
        var last = 0
        var firstGap: Int? = null
        work.filter { it.firstPage != null }.sortedBy { it.firstPage }.forEach { material ->
            val start = material.firstPage!!
            val end = material.lastPage!!
            if (firstGap == null && start > last + 1) firstGap = last + 1
            pages += maxOf(0, end - maxOf(last, start - 1))
            last = maxOf(last, end)
        }
        val total = work.firstNotNullOfOrNull { it.totalPages }?.takeIf { it >= last }
        val next = if (last == 0 && total == null) null else if (last < (total ?: 99999)) last + 1 else firstGap
        MaterialProgress(work.first().name, pages, sessions.size, total, next,
            work.firstOrNull { it.pages > 0 || it.section.isNotEmpty() }, sessions.first().topic)
    }

@Composable
internal fun StudyMaterialFields(draft: MaterialDraft, recent: List<MaterialProgress> = emptyList(), onChange: (MaterialDraft) -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(draft.name.isNotEmpty()) }
    HorizontalDivider()
    TextButton(onClick = { expanded = !expanded }) {
        Text(if (expanded) "Ocultar campos do material" else "Registrar progresso no material (PDF, livro ou impresso)")
    }
    if (expanded) {
        if (recent.isNotEmpty()) Choice("Continuar um material", "", listOf("" to "Escolher") + recent.map { it.name to it.name }) { name ->
            recent.firstOrNull { it.name == name }?.let { onChange(it.draft()) }
        }
        OutlinedTextField(draft.name, { onChange(draft.copy(name = it.take(160))) },
            modifier = Modifier.fillMaxWidth(), label = { Text("Nome do material") }, singleLine = true)
        val numeric = KeyboardOptions(keyboardType = KeyboardType.Number)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(draft.first, { onChange(draft.copy(first = it)) }, Modifier.weight(1f),
                label = { Text("Pág. inicial") }, singleLine = true, keyboardOptions = numeric)
            OutlinedTextField(draft.last, { onChange(draft.copy(last = it)) }, Modifier.weight(1f),
                label = { Text("Pág. final") }, singleLine = true, keyboardOptions = numeric)
        }
        OutlinedTextField(draft.total, { onChange(draft.copy(total = it)) }, Modifier.fillMaxWidth(),
            label = { Text("Total de páginas (opcional)") }, singleLine = true, keyboardOptions = numeric)
        OutlinedTextField(draft.section, { onChange(draft.copy(section = it.take(160))) }, Modifier.fillMaxWidth(),
            label = { Text("Trecho ou capítulo estudado") }, placeholder = { Text("Ex.: Capítulo 3 (papel) ou vídeo até 18:30") }, singleLine = true)
        Text("Vale para PDF, livro ou apostila impressa. Se preferir, acompanhe só pelo tempo ou capítulo sem contar páginas.",
            style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun StudyMaterialStatistics(activities: List<StudyActivity>, onContinue: ((MaterialProgress) -> Unit)? = null) {
    val entries = remember(activities) { materialProgress(activities) }
    var showAll by remember { mutableStateOf(false) }
    fun count(n: Long, singular: String, plural: String) =
        "${String.format(Locale.forLanguageTag("pt-BR"), "%,d", n)} ${if (n == 1L) singular else plural}"
    Block {
        Text("Progresso em materiais", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        if (entries.isEmpty()) {
            Text("Registre um PDF, uma apostila ou outro material para acompanhar seu progresso aqui.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Text(listOf(count(entries.sumOf { it.pages.toLong() }, "página estudada", "páginas estudadas"),
                count(entries.sumOf { it.sessions.toLong() }, "sessão com material", "sessões com material"),
                count(entries.size.toLong(), "material", "materiais")).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall)
            entries.take(if (showAll) entries.size else 5).forEach { entry ->
                val latestProgress = entry.latestProgress
                HorizontalDivider()
                Text(entry.name, fontWeight = FontWeight.Medium)
                Text(buildList {
                    add(count(entry.sessions.toLong(), "sessão", "sessões"))
                    if (entry.total != null) add("${entry.pages} de ${entry.total} páginas · ${kotlin.math.round(entry.pages * 100.0 / entry.total).toInt()}%")
                    else if (entry.pages > 0) add(count(entry.pages.toLong(), "página", "páginas"))
                    if (latestProgress != null && latestProgress.pages > 0) {
                        add(if (latestProgress.firstPage == latestProgress.lastPage) "Última página: ${latestProgress.lastPage}"
                            else "Últimas páginas: ${latestProgress.firstPage}–${latestProgress.lastPage}")
                    }
                    if (!latestProgress?.section.isNullOrEmpty()) add("Último trecho: ${latestProgress?.section}")
                }.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (entry.total != null) LinearProgressIndicator(progress = { entry.pages.toFloat() / entry.total }, modifier = Modifier.fillMaxWidth())
                if (onContinue != null) TextButton(onClick = { onContinue(entry) }) {
                    Text(if (entry.next != null) "Continuar leitura · pág. ${entry.next}" else "Continuar material")
                }
            }
            if (entries.size > 5) TextButton(onClick = { showAll = !showAll }) {
                Text(if (showAll) "Mostrar menos" else "Ver todos os materiais")
            }
        }
    }
}
