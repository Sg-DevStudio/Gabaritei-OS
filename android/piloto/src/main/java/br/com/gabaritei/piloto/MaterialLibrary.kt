package br.com.gabaritei.piloto

import org.json.JSONObject
import androidx.compose.foundation.BorderStroke
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material3.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal const val LIBRARY_URL = "https://sg-devstudio.github.io/Gabaritei-OS/#cadernos"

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
    val driveOriginalId: String = ""
) {
    val hasDriveFile: Boolean
        get() = GoogleDrivePdfClient.candidateFileIds(this).isNotEmpty()
    val url get() = "$LIBRARY_URL?pdf=" + StateCompat.encoded(id) + "&topico=" + StateCompat.encoded(topic)
}

internal fun libraryPdfs(raw: String, planId: String): List<LibraryPdf> = runCatching {
    JSONObject(raw).array("materiais").objects().mapNotNull { m ->
        val id = m.optString("id")
        if (id.isBlank() || !m.isNull("excluidoEm") || m.optString("url").isNotBlank()) return@mapNotNull null
        val link = m.array("vinculos").objects().filter { it.optString("planoId") == planId }
            .maxByOrNull { it.optJSONObject("leitura")?.optString("atualizadoEm") ?: m.optString("ultimaLeitura") }
            ?: return@mapNotNull null
        val reading = link.optJSONObject("leitura") ?: m
        val total = m.optInt("totalPaginas").coerceAtLeast(0)
        val pages = reading.array("paginasLidas")
        val visited = (0 until pages.length()).map { pages.optInt(it) }.filter { it in 1..total }.distinct().size
        val driveFileId = m.optString("driveFileId").trim()
        val driveOriginalId = m.optString("driveOriginalId").trim()
        LibraryPdf(
            id = id,
            name = m.optString("nome", "Material.pdf"),
            page = reading.optInt("paginaAtual", 1).coerceIn(1, total.coerceAtLeast(1)),
            total = total,
            visited = visited,
            last = m.optString("ultimaLeitura"),
            topic = link.optString("topicoId"),
            cloud = driveFileId.isNotBlank() || driveOriginalId.isNotBlank(),
            favorite = m.optBoolean("favorito"),
            driveFileId = driveFileId,
            driveOriginalId = driveOriginalId
        )
    }.sortedByDescending { it.last }
}.getOrDefault(emptyList())

internal fun revisionEnabled(state: JSONObject, plan: JSONObject): Boolean =
    plan.optBoolean("sugestoesRevisao", state.optJSONObject("config")?.optBoolean("sugestoesRevisao", true) ?: true)

@Composable
private fun PdfSourceBadge(label: String, containerColor: Color, contentColor: Color) {
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = containerColor
    ) {
        Text(
            text = label,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            color = contentColor,
            maxLines = 1
        )
    }
}

@Composable
internal fun LibraryCard(
    plan: Plan,
    pdfs: List<LibraryPdf>,
    localPdfs: List<LocalPdfEntry> = emptyList(),
    downloadingPdfId: String? = null,
    onOpenLocalPdf: (LocalPdfEntry) -> Unit = {},
    onPickNewPdf: () -> Unit = {},
    onDownloadDrivePdf: (LibraryPdf) -> Unit = {},
    onLinkLocalPdf: (LibraryPdf) -> Unit = {},
    onRemoveLocalPdf: (LocalPdfEntry) -> Unit = {},
    open: (String) -> Unit
) {
    var expanded by rememberSaveable(plan.id) { mutableStateOf(false) }
    var query by rememberSaveable(plan.id) { mutableStateOf("") }
    var unavailableChoice by remember { mutableStateOf<LibraryPdf?>(null) }

    val localById = remember(localPdfs) { localPdfs.associateBy { it.id } }
    val localOnly = remember(localPdfs, pdfs) {
        val cloudIds = pdfs.map { it.id }.toSet()
        localPdfs.filter { it.id !in cloudIds }
    }
    val totalCount = localOnly.size + pdfs.size

    GabariteiCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("PDFs e leitor do app · $totalCount", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "Leia PDFs aqui com cronômetro integrado — ou estude no papel usando o cronômetro livre.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        Button(
            onClick = onPickNewPdf,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            shape = RoundedCornerShape(14.dp),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = GabariteiTokens.PrimaryAction, contentColor = Color.White)
        ) {
            Icon(Icons.Outlined.Add, null, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                "Abrir PDF do celular",
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }

        if (totalCount > 3) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Buscar PDF ou assunto") },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                leadingIcon = { Icon(Icons.Outlined.Search, null, Modifier.size(18.dp)) },
                trailingIcon = {
                    if (query.isNotBlank()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Clear, "Limpar") }
                },
                modifier = Modifier.fillMaxWidth()
            )
        }

        val q = searchKey(query)
        val filteredLocal = localOnly.filter { q.isBlank() || searchKey(it.name).contains(q) }
        val filteredCloud = pdfs.filter { pdf ->
            q.isBlank() || searchKey(pdf.name + " " + plan.topics.find { it.id == pdf.topic }?.name.orEmpty()).contains(q)
        }

        val limit = if (expanded) Int.MAX_VALUE else 4
        var shown = 0

        filteredLocal.forEach { entry ->
            if (shown < limit) {
                shown++
                Surface(
                    onClick = { onOpenLocalPdf(entry) },
                    shape = RoundedCornerShape(14.dp),
                    color = GabariteiTokens.surfaceHigh(),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(entry.name.removeSuffix(".pdf"), fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    PdfSourceBadge(
                                        label = "No aparelho",
                                        containerColor = GabariteiTokens.successBg(),
                                        contentColor = GabariteiTokens.success()
                                    )
                                    Text(
                                        "Pág. ${entry.currentPage}/${entry.totalPages} · ${entry.progressPercent}%",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                            IconButton(onClick = { onRemoveLocalPdf(entry) }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Outlined.Delete, "Remover cópia local", Modifier.size(17.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        if (entry.totalPages > 0) {
                            GabariteiProgressBar(
                                progress = entry.progressPercent / 100f,
                                color = MaterialTheme.colorScheme.primary,
                                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                                height = 4.dp
                            )
                        }
                    }
                }
            }
        }

        filteredCloud.forEach { pdf ->
            if (shown < limit) {
                shown++
                val localMatch = localById[pdf.id]
                val isDownloading = downloadingPdfId == pdf.id
                val pct = if (localMatch != null) localMatch.progressPercent else if (pdf.total > 0) ((pdf.visited * 100) / pdf.total).coerceIn(0, 100) else 0
                val pageNow = localMatch?.currentPage ?: pdf.page
                Surface(
                    onClick = {
                        when {
                            localMatch != null -> onOpenLocalPdf(localMatch)
                            isDownloading -> Unit
                            pdf.hasDriveFile -> onDownloadDrivePdf(pdf)
                            else -> unavailableChoice = pdf
                        }
                    },
                    shape = RoundedCornerShape(14.dp),
                    color = GabariteiTokens.surfaceHigh(),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    (if (pdf.favorite) "★ " else "") + pdf.name.removeSuffix(".pdf"),
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    when {
                                        localMatch != null -> PdfSourceBadge(
                                            label = "No aparelho",
                                            containerColor = GabariteiTokens.successBg(),
                                            contentColor = GabariteiTokens.success()
                                        )
                                        isDownloading -> PdfSourceBadge(
                                            label = "Baixando...",
                                            containerColor = GabariteiTokens.primarySoft(),
                                            contentColor = MaterialTheme.colorScheme.primary
                                        )
                                        pdf.hasDriveFile -> PdfSourceBadge(
                                            label = "Google Drive",
                                            containerColor = GabariteiTokens.primarySoft(),
                                            contentColor = MaterialTheme.colorScheme.primary
                                        )
                                        else -> PdfSourceBadge(
                                            label = "Só no navegador",
                                            containerColor = GabariteiTokens.warningBg(),
                                            contentColor = GabariteiTokens.warning()
                                        )
                                    }
                                    Text(
                                        buildString {
                                            append("Pág. $pageNow")
                                            if (pdf.total > 0) append("/${pdf.total} · $pct%")
                                        },
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    when {
                                        localMatch != null -> "Pronto para abrir aqui com cronômetro"
                                        isDownloading -> "Baixando PDF do Google Drive para o leitor..."
                                        pdf.hasDriveFile -> "Toque para baixar do Drive e ler aqui"
                                        else -> "Envie ao Google Drive no navegador ou vincule um PDF deste celular"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (isDownloading) {
                                CircularProgressIndicator(
                                    modifier = Modifier.padding(top = 4.dp).size(20.dp),
                                    strokeWidth = 2.dp
                                )
                            } else if (localMatch != null) {
                                IconButton(onClick = { onRemoveLocalPdf(localMatch) }, modifier = Modifier.size(32.dp)) {
                                    Icon(Icons.Outlined.Delete, "Remover cópia local", Modifier.size(17.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                        if (pdf.total > 0) {
                            GabariteiProgressBar(
                                progress = pct / 100f,
                                color = MaterialTheme.colorScheme.primary,
                                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                                height = 4.dp
                            )
                        }
                    }
                }
            }
        }

        if (filteredLocal.size + filteredCloud.size > 4) {
            TextButton(onClick = { expanded = !expanded }) {
                Text(if (expanded) "Mostrar menos" else "Mostrar todos (${filteredLocal.size + filteredCloud.size})")
            }
        }

        OutlinedButton(
            onClick = { open(LIBRARY_URL) },
            modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp),
            shape = RoundedCornerShape(14.dp),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp)
        ) {
            Text("Abrir biblioteca web / Drive", fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }

    unavailableChoice?.let { pdf ->
        AlertDialog(
            onDismissRequest = { unavailableChoice = null },
            title = { Text(pdf.name.removeSuffix(".pdf"), maxLines = 2, overflow = TextOverflow.Ellipsis) },
            text = {
                Text(
                    "Este PDF foi adicionado pelo navegador de outro aparelho e ainda não está salvo no Google Drive.\n\n" +
                        "Para baixá-lo automaticamente no celular, abra a Biblioteca no navegador onde você importou o arquivo e envie-o ao Google Drive. Se já tiver uma cópia neste telefone, você pode vinculá-la agora."
                )
            },
            confirmButton = {
                TextButton(onClick = { val target = pdf; unavailableChoice = null; onLinkLocalPdf(target) }) {
                    Text("Escolher PDF no celular")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = { val target = pdf; unavailableChoice = null; open(target.url) }) { Text("Abrir na web") }
                    TextButton(onClick = { unavailableChoice = null }) { Text("Fechar") }
                }
            }
        )
    }
}