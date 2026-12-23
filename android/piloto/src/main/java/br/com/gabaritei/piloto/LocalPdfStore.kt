package br.com.gabaritei.piloto

import android.content.Context
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.time.Instant
import java.util.UUID

internal data class LocalPdfEntry(
    val id: String,
    val name: String,
    val filePath: String,
    val totalPages: Int,
    val currentPage: Int = 1,
    val visitedPages: Set<Int> = emptySet(),
    val favoritePages: Set<Int> = emptySet(),
    val planId: String = "",
    val topicId: String = "",
    val updatedAt: String = "",
    val lastReadAt: String = ""
) {
    val progressPercent: Int
        get() = if (totalPages <= 0) 0 else ((visitedPages.count { it in 1..totalPages } * 100.0) / totalPages).toInt().coerceIn(0, 100)

    fun json(): JSONObject = JSONObject()
        .put("id", id)
        .put("name", name)
        .put("filePath", filePath)
        .put("totalPages", totalPages)
        .put("currentPage", currentPage)
        .put("visitedPages", JSONArray(visitedPages.sorted()))
        .put("favoritePages", JSONArray(favoritePages.sorted()))
        .put("planId", planId)
        .put("topicId", topicId)
        .put("updatedAt", updatedAt)
        .put("lastReadAt", lastReadAt)

    companion object {
        fun fromJson(obj: JSONObject): LocalPdfEntry? {
            val id = obj.optString("id")
            val path = obj.optString("filePath")
            if (id.isBlank() || path.isBlank()) return null
            val total = obj.optInt("totalPages", 0).coerceAtLeast(0)
            fun intSet(key: String): Set<Int> {
                val arr = obj.optJSONArray(key) ?: return emptySet()
                return (0 until arr.length()).mapNotNull { i ->
                    arr.optInt(i, -1).takeIf { it >= 1 && (total == 0 || it <= total) }
                }.toSet()
            }
            val updatedAt = obj.optString("updatedAt", "")
            val lastReadAt = if (obj.has("lastReadAt")) {
                obj.optString("lastReadAt", "")
            } else {
                updatedAt
            }
            return LocalPdfEntry(
                id = id,
                name = obj.optString("name", "Material.pdf").ifBlank { "Material.pdf" },
                filePath = path,
                totalPages = total,
                currentPage = obj.optInt("currentPage", 1).coerceIn(1, total.coerceAtLeast(1)),
                visitedPages = intSet("visitedPages"),
                favoritePages = intSet("favoritePages"),
                planId = obj.optString("planId", ""),
                topicId = obj.optString("topicId", ""),
                updatedAt = updatedAt,
                lastReadAt = lastReadAt
            )
        }
    }
}

internal data class PdfReadingSummary(
    val entry: LocalPdfEntry,
    val minutes: Int,
    val pages: List<Int>,
    val materialDraft: MaterialDraft
)

internal object LocalPdfStore {
    private const val DIR_NAME = "local_pdfs"
    private const val INDEX_FILE = "index.json"
    internal const val MAX_PDF_BYTES = 120L * 1024L * 1024L

    fun storageDir(context: Context): File = File(context.filesDir, DIR_NAME).apply { mkdirs() }

    fun list(dir: File): List<LocalPdfEntry> = runCatching {
        val index = File(dir, INDEX_FILE)
        if (!index.exists()) return@runCatching emptyList()
        val arr = JSONArray(index.readText())
        (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { LocalPdfEntry.fromJson(it) }
        }.filter { File(it.filePath).exists() }
            .sortedWith(compareByDescending<LocalPdfEntry> { it.lastReadAt }.thenByDescending { it.updatedAt })
    }.getOrDefault(emptyList())

    fun save(dir: File, entry: LocalPdfEntry): List<LocalPdfEntry> {
        dir.mkdirs()
        val current = list(dir).filterNot { it.id == entry.id }
        val updated = (listOf(entry) + current)
            .sortedWith(compareByDescending<LocalPdfEntry> { it.lastReadAt }.thenByDescending { it.updatedAt })
        writeIndex(dir, updated)
        return updated
    }

    fun resolveRemoval(dir: File, entry: LocalPdfEntry, confirmed: Boolean): List<LocalPdfEntry> {
        val items = list(dir)
        if (!confirmed || entry !in items) return items
        return remove(dir, entry.id)
    }

    fun remove(dir: File, id: String): List<LocalPdfEntry> {
        val current = list(dir)
        current.firstOrNull { it.id == id }?.let { runCatching { File(it.filePath).delete() } }
        PdfAnnotationStore.remove(dir, id)
        val remaining = current.filterNot { it.id == id }
        writeIndex(dir, remaining)
        return remaining
    }

    private fun writeIndex(dir: File, items: List<LocalPdfEntry>) {
        dir.mkdirs()
        val arr = JSONArray()
        items.forEach { arr.put(it.json()) }
        File(dir, INDEX_FILE).writeText(arr.toString())
    }

    fun summarizeSession(
        entry: LocalPdfEntry,
        visitedInSession: Set<Int>,
        elapsedSeconds: Long
    ): PdfReadingSummary {
        val minutes = ((elapsedSeconds + 30L) / 60L).toInt().coerceAtLeast(1)
        val sortedPages = (if (visitedInSession.isEmpty()) setOf(entry.currentPage) else visitedInSession)
            .filter { it >= 1 && (entry.totalPages <= 0 || it <= entry.totalPages) }
            .sorted()
        val first = sortedPages.firstOrNull()
        val last = sortedPages.lastOrNull()
        val section = when {
            sortedPages.isEmpty() -> ""
            sortedPages.size == 1 -> "Página ${sortedPages.first()}"
            last != null && first != null && (last - first + 1 == sortedPages.size) -> "Páginas $first–$last"
            else -> ("Páginas " + sortedPages.joinToString(", ")).take(160)
        }
        val draft = MaterialDraft(
            name = entry.name.removeSuffix(".pdf").take(160),
            first = first?.toString().orEmpty(),
            last = last?.toString().orEmpty(),
            section = section,
            total = entry.totalPages.takeIf { it > 0 }?.toString().orEmpty()
        )
        return PdfReadingSummary(entry = entry, minutes = minutes, pages = sortedPages, materialDraft = draft)
    }

    internal fun countPdfPages(file: File): Int {
        val count = runCatching {
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
                PdfRenderer(pfd).use { it.pageCount }
            }
        }.getOrElse {
            error("Este arquivo não é um PDF válido ou está protegido por senha.")
        }
        if (count <= 0) error("O PDF não possui páginas legíveis.")
        return count
    }

    fun importFromInputStream(
        dir: File,
        input: InputStream,
        resolvedName: String,
        planId: String = "",
        topicId: String = "",
        linkedId: String? = null,
        initialPage: Int = 1,
        pageCounter: (File) -> Int = ::countPdfPages
    ): LocalPdfEntry {
        dir.mkdirs()
        val id = linkedId?.takeIf { it.isNotBlank() } ?: ("pdf_" + UUID.randomUUID().toString().replace("-", "").take(12))
        val safeFileName = id.replace(Regex("[^a-zA-Z0-9_.-]"), "_") + ".pdf"
        val dest = File(dir, safeFileName)
        val temp = File(dir, "$safeFileName.part")
        val cleanName = resolvedName.ifBlank { "Material.pdf" }.take(160)

        var totalBytes = 0L
        try {
            input.use { stream ->
                temp.outputStream().use { output ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val read = stream.read(buf)
                        if (read <= 0) break
                        totalBytes += read
                        if (totalBytes > MAX_PDF_BYTES) {
                            error("PDF muito grande (limite de 120 MB).")
                        }
                        output.write(buf, 0, read)
                    }
                }
            }
            if (totalBytes <= 0L) error("O arquivo PDF está vazio.")
            val pageCount = pageCounter(temp)
            if (pageCount <= 0) error("O PDF não possui páginas legíveis.")
            if (dest.exists() && !dest.delete()) {
                temp.copyTo(dest, overwrite = true)
                temp.delete()
            } else if (!temp.renameTo(dest)) {
                temp.copyTo(dest, overwrite = true)
                temp.delete()
            }

            val page = initialPage.coerceIn(1, pageCount)
            val existing = list(dir).firstOrNull { it.id == id }
            val entry = LocalPdfEntry(
                id = id,
                name = cleanName,
                filePath = dest.absolutePath,
                totalPages = pageCount,
                currentPage = existing?.currentPage?.coerceIn(1, pageCount) ?: page,
                visitedPages = (existing?.visitedPages.orEmpty() + page).filter { it in 1..pageCount }.toSet(),
                favoritePages = existing?.favoritePages.orEmpty().filter { it in 1..pageCount }.toSet(),
                planId = planId.ifBlank { existing?.planId.orEmpty() },
                topicId = topicId.ifBlank { existing?.topicId.orEmpty() },
                updatedAt = Instant.now().toString(),
                lastReadAt = existing?.lastReadAt.orEmpty()
            )
            save(dir, entry)
            return entry
        } catch (t: Throwable) {
            runCatching { temp.delete() }
            throw t
        }
    }

    fun importFromUri(
        context: Context,
        uri: Uri,
        planId: String = "",
        topicId: String = "",
        linkedId: String? = null,
        linkedName: String? = null,
        initialPage: Int = 1
    ): LocalPdfEntry {
        val dir = storageDir(context)
        val resolvedName = (linkedName?.takeIf { it.isNotBlank() } ?: queryDisplayName(context, uri) ?: "Material.pdf").take(160)
        val stream = context.contentResolver.openInputStream(uri)
            ?: error("Não foi possível abrir o arquivo selecionado.")
        return importFromInputStream(
            dir = dir,
            input = stream,
            resolvedName = resolvedName,
            planId = planId,
            topicId = topicId,
            linkedId = linkedId,
            initialPage = initialPage
        )
    }

    private fun queryDisplayName(context: Context, uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }.getOrNull()
}