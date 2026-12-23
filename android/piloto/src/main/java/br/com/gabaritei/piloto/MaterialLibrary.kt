package br.com.gabaritei.piloto

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

internal const val LIBRARY_URL = "https://sg-devstudio.github.io/Gabaritei-OS/#cadernos"

internal data class LibraryPdfBinding(
    val topicId: String,
    val page: Int,
    val visited: Int,
    val updatedAt: String = ""
)

internal data class LibraryPdf(
    val id: String,
    val name: String,
    val page: Int,
    val total: Int,
    val visited: Int,
    val last: String,
    val topic: String,
    val cloud: Boolean,
    val favorite: Boolean,
    val driveFileId: String = "",
    val driveOriginalId: String = "",
    val bindings: List<LibraryPdfBinding> = emptyList()
) {
    val hasDriveFile: Boolean
        get() = GoogleDrivePdfClient.candidateFileIds(this).isNotEmpty()
    val url get() = "$LIBRARY_URL?pdf=" + StateCompat.encoded(id) + "&topico=" + StateCompat.encoded(topic)
    val topicIds: Set<String>
        get() = (bindings.map { it.topicId } + topic).filter { it.isNotBlank() }.toSet()

    fun forTopic(topicId: String): LibraryPdf {
        val target = bindings.firstOrNull { it.topicId == topicId } ?: return copy(topic = topicId.ifBlank { topic })
        return copy(
            topic = target.topicId,
            page = target.page,
            visited = target.visited
        )
    }
}

internal fun libraryPdfs(raw: String, planId: String): List<LibraryPdf> = runCatching {
    JSONObject(raw).array("materiais").objects().mapNotNull { m ->
        val id = m.optString("id")
        if (id.isBlank() || !m.isNull("excluidoEm") || m.optString("url").isNotBlank()) return@mapNotNull null
        val planLinks = m.array("vinculos").objects().filter { it.optString("planoId") == planId }
        if (planLinks.isEmpty()) return@mapNotNull null

        val total = m.optInt("totalPaginas").coerceAtLeast(0)
        val fallbackUpdated = m.optString("ultimaLeitura")

        fun parseBinding(link: JSONObject): LibraryPdfBinding {
            val reading = link.optJSONObject("leitura") ?: m
            val pages = reading.array("paginasLidas")
            val visited = (0 until pages.length())
                .map { pages.optInt(it) }
                .filter { it in 1..total }
                .distinct()
                .size
            val updatedAt = link.optJSONObject("leitura")?.optString("atualizadoEm").orEmpty().ifBlank { fallbackUpdated }
            return LibraryPdfBinding(
                topicId = link.optString("topicoId").trim(),
                page = reading.optInt("paginaAtual", 1).coerceIn(1, total.coerceAtLeast(1)),
                visited = visited,
                updatedAt = updatedAt
            )
        }

        val parsedBindings = planLinks.map(::parseBinding)
        val dedupedBindings = parsedBindings
            .groupBy { it.topicId }
            .values
            .mapNotNull { group -> group.maxByOrNull { it.updatedAt } }
            .sortedByDescending { it.updatedAt }

        val primary = dedupedBindings.maxByOrNull { it.updatedAt } ?: return@mapNotNull null
        val driveFileId = m.optString("driveFileId").trim()
        val driveOriginalId = m.optString("driveOriginalId").trim()

        LibraryPdf(
            id = id,
            name = m.optString("nome", "Material.pdf"),
            page = primary.page,
            total = total,
            visited = primary.visited,
            last = fallbackUpdated.ifBlank { primary.updatedAt },
            topic = primary.topicId,
            cloud = driveFileId.isNotBlank() || driveOriginalId.isNotBlank(),
            favorite = m.optBoolean("favorito"),
            driveFileId = driveFileId,
            driveOriginalId = driveOriginalId,
            bindings = dedupedBindings
        )
    }.sortedByDescending { it.last }
}.getOrDefault(emptyList())

internal fun revisionEnabled(state: JSONObject, plan: JSONObject): Boolean =
    plan.optBoolean("sugestoesRevisao", state.optJSONObject("config")?.optBoolean("sugestoesRevisao", true) ?: true)

internal data class UnifiedPdfItem(
    val id: String,
    val name: String,
    val page: Int,
    val total: Int,
    val visited: Int,
    val progressPercent: Int,
    val updatedAt: String,
    val lastReadAt: String = "",
    val topicId: String,
    val topicName: String,
    val localEntry: LocalPdfEntry?,
    val cloudPdf: LibraryPdf?
) {
    val isLocal: Boolean get() = localEntry != null
    val hasDriveFile: Boolean get() = cloudPdf?.hasDriveFile == true
    val isFavorite: Boolean get() = cloudPdf?.favorite == true
    val displayName: String get() = name.removeSuffix(".pdf").trim().ifBlank { "Material" }
}

internal fun formatResumeTitle(displayName: String, topicName: String): String {
    val cleanFile = displayName.trim().ifBlank { "Material" }
    val cleanTopic = topicName.trim()
    if (cleanTopic.isBlank()) return cleanFile
    val fileKey = searchKey(cleanFile)
    val topicKey = searchKey(cleanTopic)
    if (fileKey == topicKey || (topicKey.length >= 4 && fileKey.contains(topicKey))) {
        return cleanFile
    }
    return "$cleanFile · $cleanTopic"
}

internal data class ResumePdfTarget(
    val title: String,
    val page: Int,
    val total: Int,
    val item: UnifiedPdfItem
)

internal data class UnifiedLibraryModel(
    val resumeTarget: ResumePdfTarget?,
    val pdfsByTopic: Map<String, List<UnifiedPdfItem>>,
    val unlinkedLocalPdfs: List<UnifiedPdfItem>,
    val unmatchedCloudPdfs: List<UnifiedPdfItem>,
    val totalUniquePdfs: Int
)

internal fun buildUnifiedLibrary(
    plan: Plan,
    pdfs: List<LibraryPdf>,
    localPdfs: List<LocalPdfEntry>
): UnifiedLibraryModel {
    val topicById = plan.topics.associateBy { it.id }
    val localById = localPdfs.associateBy { it.id }
    val cloudById = pdfs.associateBy { it.id }

    fun makeItem(
        id: String,
        topicId: String,
        cloud: LibraryPdf?,
        local: LocalPdfEntry?
    ): UnifiedPdfItem {
        val scopedCloud = if (cloud != null && topicId.isNotBlank()) cloud.forTopic(topicId) else cloud
        val total = (local?.totalPages ?: 0).takeIf { it > 0 } ?: (scopedCloud?.total ?: 0)
        val page = local?.currentPage ?: scopedCloud?.page ?: 1
        val visited = local?.visitedPages?.size ?: scopedCloud?.visited ?: 0
        val progress = when {
            local != null && local.totalPages > 0 -> local.progressPercent
            total > 0 -> ((visited * 100) / total).coerceIn(0, 100)
            else -> 0
        }
        val lastReadAt = listOfNotNull(
            local?.lastReadAt?.takeIf { it.isNotBlank() },
            scopedCloud?.bindings?.firstOrNull { it.topicId == topicId }?.updatedAt?.takeIf { it.isNotBlank() },
            scopedCloud?.last?.takeIf { it.isNotBlank() }
        ).maxOrNull().orEmpty()
        val updatedAt = listOfNotNull(
            lastReadAt.takeIf { it.isNotBlank() },
            local?.updatedAt?.takeIf { it.isNotBlank() }
        ).maxOrNull().orEmpty()

        val name = local?.name?.takeIf { it.isNotBlank() } ?: scopedCloud?.name ?: "Material.pdf"
        val resolvedTopicName = topicById[topicId]?.name.orEmpty()

        return UnifiedPdfItem(
            id = id,
            name = name,
            page = page.coerceAtLeast(1),
            total = total.coerceAtLeast(0),
            visited = visited.coerceAtLeast(0),
            progressPercent = progress,
            updatedAt = updatedAt,
            lastReadAt = lastReadAt,
            topicId = topicId,
            topicName = resolvedTopicName,
            localEntry = local,
            cloudPdf = scopedCloud
        )
    }

    val byTopic = linkedMapOf<String, MutableList<UnifiedPdfItem>>()
    val assignedLocalIds = mutableSetOf<String>()
    val unmatchedCloud = mutableListOf<UnifiedPdfItem>()

    pdfs.forEach { cloud ->
        val local = localById[cloud.id]
        val validTopics = cloud.topicIds.filter { it in topicById }
        if (validTopics.isEmpty()) {
            unmatchedCloud += makeItem(cloud.id, cloud.topic, cloud, local)
            if (local != null) assignedLocalIds += local.id
        } else {
            validTopics.forEach { tid ->
                val list = byTopic.getOrPut(tid) { mutableListOf() }
                if (list.none { it.id == cloud.id }) {
                    list += makeItem(cloud.id, tid, cloud, local)
                }
            }
            if (local != null) assignedLocalIds += local.id
        }
    }

    val unlinkedLocal = mutableListOf<UnifiedPdfItem>()
    localPdfs.forEach { local ->
        if (local.id in assignedLocalIds) return@forEach
        val matchesTopic = local.topicId.isNotBlank() &&
            local.topicId in topicById &&
            (local.planId.isBlank() || local.planId == plan.id)
        if (matchesTopic) {
            val list = byTopic.getOrPut(local.topicId) { mutableListOf() }
            if (list.none { it.id == local.id }) {
                list += makeItem(local.id, local.topicId, cloudById[local.id], local)
            }
            assignedLocalIds += local.id
        } else {
            unlinkedLocal += makeItem(local.id, "", cloudById[local.id], local)
        }
    }

    // Candidato de retomada rápida: considera apenas leituras reais (lastReadAt local
    // ou ultimaLeitura da nuvem), evitando que um simples download/import substitua
    // o último PDF efetivamente lido.
    val localResumeItem = localPdfs
        .filter { it.lastReadAt.isNotBlank() && (it.planId.isBlank() || it.planId == plan.id || it.id in cloudById) }
        .maxByOrNull { it.lastReadAt }
        ?.let { entry ->
            val cloud = cloudById[entry.id]
            val preferredTopic = entry.topicId.takeIf { it in topicById }
                ?: cloud?.topicIds?.firstOrNull { it in topicById }
                ?: entry.topicId
            makeItem(entry.id, preferredTopic, cloud, entry)
        }

    val cloudResumeItem = pdfs
        .filter { it.last.isNotBlank() && (it.id in localById || it.hasDriveFile) }
        .maxByOrNull { it.last }
        ?.let { cloud ->
            val local = localById[cloud.id]
            val preferredTopic = cloud.topic.takeIf { it in topicById }
                ?: cloud.topicIds.firstOrNull { it in topicById }
                ?: cloud.topic
            makeItem(cloud.id, preferredTopic, cloud, local)
        }

    val chosenResume = when {
        localResumeItem != null && cloudResumeItem != null -> {
            if (localResumeItem.lastReadAt >= cloudResumeItem.lastReadAt) localResumeItem else cloudResumeItem
        }
        localResumeItem != null -> localResumeItem
        else -> cloudResumeItem
    }

    val resumeTarget = chosenResume?.let { item ->
        ResumePdfTarget(
            title = formatResumeTitle(item.displayName, item.topicName),
            page = item.page,
            total = item.total,
            item = item
        )
    }

    val uniqueCount = (pdfs.map { it.id } + localPdfs.map { it.id }).toSet().size

    return UnifiedLibraryModel(
        resumeTarget = resumeTarget,
        pdfsByTopic = byTopic,
        unlinkedLocalPdfs = unlinkedLocal,
        unmatchedCloudPdfs = unmatchedCloud,
        totalUniquePdfs = uniqueCount
    )
}

@Composable
internal fun LibraryResumeBar(
    target: ResumePdfTarget,
    downloadingPdfId: String?,
    onActivate: (UnifiedPdfItem) -> Unit
) {
    val isDark = GabariteiTokens.isDark()
    val container = if (isDark) Color(0xFF193462) else GabariteiTokens.primarySoft()
    val borderColor = if (isDark) Color(0xFF2B4D84) else MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)
    val textColor = if (isDark) Color(0xFFDCEAFF) else MaterialTheme.colorScheme.onSurface
    val accent = if (isDark) Color(0xFF98BCFF) else MaterialTheme.colorScheme.primary
    val isDownloading = downloadingPdfId == target.item.id

    Surface(
        onClick = { if (!isDownloading) onActivate(target.item) },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        shape = RoundedCornerShape(15.dp),
        color = container,
        border = BorderStroke(1.dp, borderColor)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Icon(
                painter = painterResource(R.drawable.book_outline),
                contentDescription = null,
                modifier = Modifier.size(18.dp),
                tint = accent
            )
            Text(
                text = "Retomar · ${target.title}",
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = textColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (isDownloading) {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = accent)
            } else {
                Text(
                    text = "p. ${target.page} →",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                    color = accent,
                    maxLines = 1
                )
            }
        }
    }
}

@Composable
internal fun LibraryQuickActionsBar(
    onPickNewPdf: () -> Unit,
    onOpenWebLibrary: () -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        OutlinedButton(
            onClick = onPickNewPdf,
            modifier = Modifier.weight(1f).heightIn(min = 42.dp),
            shape = RoundedCornerShape(12.dp),
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
        ) {
            Icon(Icons.Outlined.Add, null, Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text("PDF do celular", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        OutlinedButton(
            onClick = onOpenWebLibrary,
            modifier = Modifier.heightIn(min = 42.dp),
            shape = RoundedCornerShape(12.dp),
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
        ) {
            Text("Web / Drive", fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CompactPdfTile(
    item: UnifiedPdfItem,
    isDownloading: Boolean,
    modifier: Modifier = Modifier,
    onActivate: () -> Unit,
    onRemoveLocal: (() -> Unit)? = null
) {
    val isDark = GabariteiTokens.isDark()
    val tileBg = if (isDark) Color(0xFF1E304B) else GabariteiTokens.surfaceHigh()
    val tileBorder = if (isDark) Color(0xFF2B4163) else MaterialTheme.colorScheme.outlineVariant
    val iconTint = if (isDark) Color(0xFF98BCFF) else MaterialTheme.colorScheme.primary
    val barColor = if (isDark) Color(0xFF76A7FF) else MaterialTheme.colorScheme.primary
    val subtitle = when {
        isDownloading -> "Baixando do Drive…"
        item.total > 0 -> "p. ${item.page} de ${item.total}"
        item.isLocal -> "p. ${item.page} · no aparelho"
        item.hasDriveFile -> "Google Drive"
        else -> "Só na web"
    }

    Surface(
        modifier = modifier
            .heightIn(min = 50.dp)
            .clip(RoundedCornerShape(10.dp))
            .combinedClickable(
                role = Role.Button,
                onClickLabel = "Abrir ${item.displayName}",
                onClick = { if (!isDownloading) onActivate() },
                onLongClick = onRemoveLocal
            ),
        shape = RoundedCornerShape(10.dp),
        color = tileBg,
        border = BorderStroke(1.dp, tileBorder)
    ) {
        Box(Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 10.dp, end = if (onRemoveLocal != null) 4.dp else 10.dp, top = 8.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                if (isDownloading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = iconTint)
                } else {
                    Icon(
                        painter = painterResource(R.drawable.book_outline),
                        contentDescription = null,
                        modifier = Modifier.size(16.dp),
                        tint = iconTint
                    )
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(
                        text = (if (item.isFavorite) "★ " else "") + item.displayName,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.labelSmall,
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                if (onRemoveLocal != null && !isDownloading) {
                    IconButton(onClick = onRemoveLocal, modifier = Modifier.size(28.dp)) {
                        Icon(
                            Icons.Outlined.Delete,
                            contentDescription = "Remover cópia local",
                            modifier = Modifier.size(14.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
            if (item.total > 0 && item.progressPercent > 0) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth((item.progressPercent / 100f).coerceIn(0.04f, 1f))
                        .height(3.dp)
                        .background(barColor)
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
internal fun UnifiedTopicBlock(
    topic: Topic,
    topicNote: String,
    topicPdfs: List<UnifiedPdfItem>,
    questionLinks: List<QuestionLink>,
    downloadingPdfId: String?,
    onActivatePdf: (UnifiedPdfItem) -> Unit,
    onRemoveLocalPdf: (LocalPdfEntry) -> Unit,
    onOpenLink: (String) -> Unit,
    onEditLinks: () -> Unit
) {
    val isDark = GabariteiTokens.isDark()
    val videoLinks = remember(questionLinks) { questionLinks.filter { it.isVideo } }
    val platformLinks = remember(questionLinks) { questionLinks.filterNot { it.isVideo } }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // Título único por assunto (com toque longo ou botão discreto para editar links)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .combinedClickable(
                    onClick = {
                        when {
                            platformLinks.size == 1 -> onOpenLink(platformLinks.single().url)
                            platformLinks.isEmpty() && videoLinks.size == 1 -> onOpenLink(videoLinks.single().url)
                            topicPdfs.size == 1 -> onActivatePdf(topicPdfs.single())
                            else -> onEditLinks()
                        }
                    },
                    onLongClick = onEditLinks
                ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = topic.name,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (topicNote.isNotBlank()) {
                    Text(
                        text = topicNote,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            IconButton(onClick = onEditLinks, modifier = Modifier.size(32.dp)) {
                Icon(
                    Icons.Outlined.Edit,
                    contentDescription = "Editar links de ${topic.name}",
                    modifier = Modifier.size(15.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // PDFs do assunto lado a lado (até 2 por linha, preservando progresso)
        if (topicPdfs.isNotEmpty()) {
            topicPdfs.chunked(2).forEach { pair ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    pair.forEach { pdfItem ->
                        CompactPdfTile(
                            item = pdfItem,
                            isDownloading = downloadingPdfId == pdfItem.id,
                            modifier = Modifier.weight(1f),
                            onActivate = { onActivatePdf(pdfItem) },
                            onRemoveLocal = pdfItem.localEntry?.let { entry -> { onRemoveLocalPdf(entry) } }
                        )
                    }
                    if (pair.size == 1) {
                        Spacer(Modifier.weight(1f))
                    }
                }
            }
        }

        // Linha de Questões (Gran, Qconcursos, TEC e demais links não-vídeo)
        if (platformLinks.isNotEmpty()) {
            val grouped = platformLinks.groupBy { it.platform }
            val orderedKeys = buildList {
                listOf("Gran Questões", "Qconcursos", "TEC Concursos").forEach { if (it in grouped) add(it) }
                grouped.keys.forEach { if (it !in this) add(it) }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "Questões",
                    modifier = Modifier.widthIn(min = 56.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                FlowRow(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    orderedKeys.forEach { platform ->
                        val entries = grouped[platform].orEmpty()
                        var choose by remember { mutableStateOf(false) }
                        val shortLabel = when (platform) {
                            "Gran Questões" -> "Gran"
                            "TEC Concursos" -> "TEC"
                            "Qconcursos" -> "Qconcursos"
                            else -> entries.first().label.take(18)
                        }
                        val chipBg = if (isDark) Color(0xFF1E304B) else GabariteiTokens.surfaceHigh()
                        Surface(
                            onClick = { if (entries.size == 1) onOpenLink(entries.single().url) else choose = true },
                            shape = RoundedCornerShape(9.dp),
                            color = chipBg,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier.heightIn(min = 36.dp).padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                val logoRes = when (platform) {
                                    "Gran Questões" -> R.drawable.gran_question_logo
                                    "TEC Concursos" -> R.drawable.tec_question_logo
                                    "Qconcursos" -> R.drawable.qconcursos_logo
                                    else -> null
                                }
                                if (logoRes != null) {
                                    Image(
                                        painter = painterResource(logoRes),
                                        contentDescription = "Resolver questões no $platform",
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                                Text(
                                    text = shortLabel,
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    maxLines = 1
                                )
                            }
                        }
                        if (choose) {
                            AlertDialog(
                                onDismissRequest = { choose = false },
                                title = { Text(platform) },
                                text = {
                                    Column {
                                        entries.forEach { entry ->
                                            TextButton(onClick = { choose = false; onOpenLink(entry.url) }) {
                                                Text(entry.note.ifBlank { entry.label })
                                            }
                                        }
                                    }
                                },
                                confirmButton = { TextButton(onClick = { choose = false }) { Text("Voltar") } }
                            )
                        }
                    }
                }
            }
        }

        // Linha de Vídeos comentados
        if (videoLinks.isNotEmpty()) {
            val videoBg = if (isDark) Color(0xFF143439) else Color(0xFFE6F7F2)
            val videoFg = if (isDark) Color(0xFF71E3C4) else Color(0xFF0F6B54)
            val videoBorder = if (isDark) Color(0xFF1E4C52) else Color(0xFFB7E4D7)

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "Vídeo",
                    modifier = Modifier.widthIn(min = 56.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                FlowRow(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    videoLinks.forEach { vLink ->
                        Surface(
                            onClick = { onOpenLink(vLink.url) },
                            shape = RoundedCornerShape(9.dp),
                            color = videoBg,
                            border = BorderStroke(1.dp, videoBorder)
                        ) {
                            Row(
                                modifier = Modifier.heightIn(min = 36.dp).padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(Icons.Outlined.PlayArrow, null, Modifier.size(15.dp), tint = videoFg)
                                Text(
                                    text = NotebookLinks.videoDisplayLabel(vLink),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = videoFg,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun LibraryLoosePdfsSection(
    title: String,
    subtitle: String,
    items: List<UnifiedPdfItem>,
    downloadingPdfId: String?,
    onActivatePdf: (UnifiedPdfItem) -> Unit,
    onRemoveLocalPdf: (LocalPdfEntry) -> Unit
) {
    if (items.isEmpty()) return
    GabariteiCard(radius = 16.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = "$title · ${items.size}",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        items.chunked(2).forEach { pair ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                pair.forEach { item ->
                    CompactPdfTile(
                        item = item,
                        isDownloading = downloadingPdfId == item.id,
                        modifier = Modifier.weight(1f),
                        onActivate = { onActivatePdf(item) },
                        onRemoveLocal = item.localEntry?.let { entry -> { onRemoveLocalPdf(entry) } }
                    )
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
internal fun LibraryPdfUnavailableDialog(
    pdf: LibraryPdf,
    onDismiss: () -> Unit,
    onLinkLocalPdf: (LibraryPdf) -> Unit,
    onOpenWeb: (String) -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(pdf.name.removeSuffix(".pdf"), maxLines = 2, overflow = TextOverflow.Ellipsis) },
        text = {
            Text(
                "Este PDF foi adicionado pelo navegador de outro aparelho e ainda não está salvo no Google Drive.\n\n" +
                    "Para baixá-lo automaticamente no celular, envie-o ao Google Drive pelo navegador. Se já tiver uma cópia neste telefone, você pode vinculá-la agora."
            )
        },
        confirmButton = {
            TextButton(onClick = { onDismiss(); onLinkLocalPdf(pdf) }) {
                Text("Escolher PDF no celular")
            }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(onClick = { onDismiss(); onOpenWeb(pdf.url) }) { Text("Abrir na web") }
                TextButton(onClick = onDismiss) { Text("Fechar") }
            }
        }
    )
}
