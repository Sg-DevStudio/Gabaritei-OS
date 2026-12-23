package br.com.gabaritei.piloto

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

internal enum class PdfReaderTool {
    NONE,
    HIGHLIGHT,
    PEN,
    ERASER
}

internal data class PdfColorOption(
    val hex: String,
    val label: String,
    val argb: Long
)

internal object PdfAnnotationPalette {
    val highlightColors = listOf(
        PdfColorOption("#FFCB00", "Amarelo", 0xFFFFCB00L),
        PdfColorOption("#34D399", "Verde", 0xFF34D399L),
        PdfColorOption("#F472B6", "Rosa", 0xFFF472B6L),
        PdfColorOption("#60A5FA", "Azul", 0xFF60A5FAL)
    )
    val penColors = listOf(
        PdfColorOption("#225BDD", "Azul", 0xFF225BDDL),
        PdfColorOption("#DC2626", "Vermelho", 0xFFDC2626L),
        PdfColorOption("#1E293B", "Grafite", 0xFF1E293BL)
    )

    fun colorArgb(hex: String, fallback: Long): Long {
        val clean = hex.trim().removePrefix("#")
        if (clean.length == 6) {
            val rgb = clean.toLongOrNull(16)
            if (rgb != null) return 0xFF000000L or rgb
        } else if (clean.length == 8) {
            val argb = clean.toLongOrNull(16)
            if (argb != null) return argb
        }
        return fallback
    }
}

internal data class NormalizedPoint(val x: Float, val y: Float) {
    fun clamped(): NormalizedPoint = NormalizedPoint(x.coerceIn(0f, 1f), y.coerceIn(0f, 1f))
}

internal data class PdfStroke(
    val id: String,
    val page: Int,
    val kind: String, // "highlight" | "pen"
    val colorHex: String,
    val widthNorm: Float,
    val points: List<NormalizedPoint>
) {
    val isHighlight: Boolean get() = kind == KIND_HIGHLIGHT

    fun toJson(): JSONObject {
        val pts = JSONArray()
        points.forEach { pt ->
            val clamped = pt.clamped()
            pts.put(JSONArray().put(clamped.x.toDouble()).put(clamped.y.toDouble()))
        }
        return JSONObject()
            .put("id", id)
            .put("page", page)
            .put("kind", kind)
            .put("colorHex", colorHex)
            .put("widthNorm", widthNorm.toDouble())
            .put("points", pts)
    }

    companion object {
        const val KIND_HIGHLIGHT = "highlight"
        const val KIND_PEN = "pen"
        const val DEFAULT_HIGHLIGHT_WIDTH_NORM = 0.041f
        const val DEFAULT_PEN_WIDTH_NORM = 0.0065f

        fun newStroke(
            page: Int,
            kind: String,
            colorHex: String,
            points: List<NormalizedPoint>,
            widthNorm: Float = if (kind == KIND_HIGHLIGHT) DEFAULT_HIGHLIGHT_WIDTH_NORM else DEFAULT_PEN_WIDTH_NORM,
            id: String = "st_" + UUID.randomUUID().toString().replace("-", "").take(12)
        ): PdfStroke = PdfStroke(
            id = id,
            page = page.coerceAtLeast(1),
            kind = if (kind == KIND_HIGHLIGHT) KIND_HIGHLIGHT else KIND_PEN,
            colorHex = colorHex,
            widthNorm = widthNorm.coerceIn(0.002f, 0.12f),
            points = points.map { it.clamped() }
        )

        fun fromJson(obj: JSONObject): PdfStroke? {
            val id = obj.optString("id").trim()
            val page = obj.optInt("page", 0)
            val ptsArr = obj.optJSONArray("points") ?: return null
            if (id.isBlank() || page < 1 || ptsArr.length() == 0) return null
            val pts = buildList {
                for (i in 0 until ptsArr.length()) {
                    val pair = ptsArr.optJSONArray(i) ?: continue
                    if (pair.length() < 2) continue
                    val x = pair.optDouble(0, Double.NaN)
                    val y = pair.optDouble(1, Double.NaN)
                    if (!x.isNaN() && !y.isNaN()) {
                        add(NormalizedPoint(x.toFloat(), y.toFloat()).clamped())
                    }
                }
            }
            if (pts.isEmpty()) return null
            val kind = if (obj.optString("kind") == KIND_HIGHLIGHT) KIND_HIGHLIGHT else KIND_PEN
            val defaultWidth = if (kind == KIND_HIGHLIGHT) DEFAULT_HIGHLIGHT_WIDTH_NORM else DEFAULT_PEN_WIDTH_NORM
            val color = obj.optString("colorHex").ifBlank {
                if (kind == KIND_HIGHLIGHT) "#FFCB00" else "#225BDD"
            }
            return PdfStroke(
                id = id,
                page = page,
                kind = kind,
                colorHex = color,
                widthNorm = obj.optDouble("widthNorm", defaultWidth.toDouble()).toFloat().coerceIn(0.002f, 0.12f),
                points = pts
            )
        }
    }
}

internal data class PdfUndoRecord(
    val type: String, // "add_stroke" | "erase_stroke" | "set_note"
    val strokeId: String = "",
    val previousNote: String = ""
) {
    fun toJson(): JSONObject = JSONObject()
        .put("type", type)
        .put("strokeId", strokeId)
        .put("previousNote", previousNote)

    companion object {
        const val TYPE_ADD_STROKE = "add_stroke"
        const val TYPE_ERASE_STROKE = "erase_stroke"
        const val TYPE_SET_NOTE = "set_note"

        fun fromJson(obj: JSONObject): PdfUndoRecord? {
            val type = obj.optString("type").trim()
            if (type !in setOf(TYPE_ADD_STROKE, TYPE_ERASE_STROKE, TYPE_SET_NOTE)) return null
            return PdfUndoRecord(
                type = type,
                strokeId = obj.optString("strokeId"),
                previousNote = obj.optString("previousNote")
            )
        }
    }
}

internal data class PdfAnnotationDocument(
    val pdfId: String,
    val strokes: List<PdfStroke> = emptyList(),
    val erasedStrokeIds: Set<String> = emptySet(),
    val notesByPage: Map<Int, String> = emptyMap(),
    val historyByPage: Map<Int, List<PdfUndoRecord>> = emptyMap(),
    val updatedAt: String = ""
) {
    fun activeStrokes(page: Int): List<PdfStroke> =
        strokes.filter { it.page == page && it.id !in erasedStrokeIds }

    fun noteForPage(page: Int): String = notesByPage[page].orEmpty()

    fun hasNote(page: Int): Boolean = noteForPage(page).isNotBlank()

    fun canUndo(page: Int): Boolean = historyByPage[page].orEmpty().isNotEmpty()

    fun addStroke(stroke: PdfStroke): PdfAnnotationDocument {
        if (stroke.points.isEmpty()) return this
        val pageHistory = historyByPage[stroke.page].orEmpty() + PdfUndoRecord(
            type = PdfUndoRecord.TYPE_ADD_STROKE,
            strokeId = stroke.id
        )
        return copy(
            strokes = strokes + stroke,
            erasedStrokeIds = erasedStrokeIds - stroke.id,
            historyByPage = historyByPage + (stroke.page to pageHistory),
            updatedAt = Instant.now().toString()
        )
    }

    fun eraseStroke(page: Int, strokeId: String): PdfAnnotationDocument {
        if (strokeId.isBlank() || strokeId in erasedStrokeIds) return this
        if (strokes.none { it.id == strokeId && it.page == page }) return this
        val pageHistory = historyByPage[page].orEmpty() + PdfUndoRecord(
            type = PdfUndoRecord.TYPE_ERASE_STROKE,
            strokeId = strokeId
        )
        return copy(
            erasedStrokeIds = erasedStrokeIds + strokeId,
            historyByPage = historyByPage + (page to pageHistory),
            updatedAt = Instant.now().toString()
        )
    }

    fun setNote(page: Int, text: String): PdfAnnotationDocument {
        val safePage = page.coerceAtLeast(1)
        val clean = text.trim().take(2000)
        val previous = noteForPage(safePage)
        if (clean == previous) return this
        val nextNotes = if (clean.isBlank()) notesByPage - safePage else notesByPage + (safePage to clean)
        val pageHistory = historyByPage[safePage].orEmpty() + PdfUndoRecord(
            type = PdfUndoRecord.TYPE_SET_NOTE,
            previousNote = previous
        )
        return copy(
            notesByPage = nextNotes,
            historyByPage = historyByPage + (safePage to pageHistory),
            updatedAt = Instant.now().toString()
        )
    }

    fun undo(page: Int): PdfAnnotationDocument {
        val list = historyByPage[page].orEmpty()
        if (list.isEmpty()) return this
        val last = list.last()
        val remainingHistory = list.dropLast(1)
        val nextHistoryMap = if (remainingHistory.isEmpty()) historyByPage - page else historyByPage + (page to remainingHistory)
        val now = Instant.now().toString()
        return when (last.type) {
            PdfUndoRecord.TYPE_ADD_STROKE -> copy(
                strokes = strokes.filterNot { it.id == last.strokeId },
                erasedStrokeIds = erasedStrokeIds - last.strokeId,
                historyByPage = nextHistoryMap,
                updatedAt = now
            )
            PdfUndoRecord.TYPE_ERASE_STROKE -> copy(
                erasedStrokeIds = erasedStrokeIds - last.strokeId,
                historyByPage = nextHistoryMap,
                updatedAt = now
            )
            PdfUndoRecord.TYPE_SET_NOTE -> {
                val nextNotes = if (last.previousNote.isBlank()) notesByPage - page else notesByPage + (page to last.previousNote)
                copy(
                    notesByPage = nextNotes,
                    historyByPage = nextHistoryMap,
                    updatedAt = now
                )
            }
            else -> copy(historyByPage = nextHistoryMap, updatedAt = now)
        }
    }

    fun toJson(): JSONObject {
        val strokesArr = JSONArray()
        strokes.forEach { strokesArr.put(it.toJson()) }
        val erasedArr = JSONArray()
        erasedStrokeIds.sorted().forEach { erasedArr.put(it) }
        val notesObj = JSONObject()
        notesByPage.toSortedMap().forEach { (page, text) ->
            if (text.isNotBlank()) notesObj.put(page.toString(), text)
        }
        val historyObj = JSONObject()
        historyByPage.toSortedMap().forEach { (page, records) ->
            if (records.isNotEmpty()) {
                val arr = JSONArray()
                records.takeLast(200).forEach { arr.put(it.toJson()) }
                historyObj.put(page.toString(), arr)
            }
        }
        return JSONObject()
            .put("version", 1)
            .put("pdfId", pdfId)
            .put("strokes", strokesArr)
            .put("erasedStrokeIds", erasedArr)
            .put("notesByPage", notesObj)
            .put("historyByPage", historyObj)
            .put("updatedAt", updatedAt)
    }

    companion object {
        fun fromJson(pdfId: String, raw: String): PdfAnnotationDocument {
            val obj = JSONObject(raw)
            val strokesArr = obj.optJSONArray("strokes") ?: JSONArray()
            val strokes = buildList {
                for (i in 0 until strokesArr.length()) {
                    strokesArr.optJSONObject(i)?.let { PdfStroke.fromJson(it)?.let(::add) }
                }
            }
            val erasedArr = obj.optJSONArray("erasedStrokeIds") ?: JSONArray()
            val erased = buildSet {
                for (i in 0 until erasedArr.length()) {
                    erasedArr.optString(i).takeIf { it.isNotBlank() }?.let(::add)
                }
            }
            val notesObj = obj.optJSONObject("notesByPage") ?: JSONObject()
            val notes = buildMap {
                val keys = notesObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val page = k.toIntOrNull() ?: continue
                    val value = notesObj.optString(k).trim()
                    if (page >= 1 && value.isNotBlank()) put(page, value)
                }
            }
            val historyObj = obj.optJSONObject("historyByPage") ?: JSONObject()
            val history = buildMap {
                val keys = historyObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val page = k.toIntOrNull() ?: continue
                    val arr = historyObj.optJSONArray(k) ?: continue
                    val items = buildList {
                        for (i in 0 until arr.length()) {
                            arr.optJSONObject(i)?.let { PdfUndoRecord.fromJson(it)?.let(::add) }
                        }
                    }
                    if (page >= 1 && items.isNotEmpty()) put(page, items)
                }
            }
            return PdfAnnotationDocument(
                pdfId = pdfId,
                strokes = strokes,
                erasedStrokeIds = erased,
                notesByPage = notes,
                historyByPage = history,
                updatedAt = obj.optString("updatedAt")
            )
        }
    }
}

internal object PdfAnnotationStore {
    fun fileFor(dir: File, pdfId: String): File {
        val safe = pdfId.replace(Regex("[^a-zA-Z0-9_.-]"), "_").ifBlank { "default" }
        return File(dir, "annotations_$safe.json")
    }

    fun load(dir: File, pdfId: String): PdfAnnotationDocument = runCatching {
        val file = fileFor(dir, pdfId)
        if (!file.exists()) return@runCatching PdfAnnotationDocument(pdfId = pdfId)
        PdfAnnotationDocument.fromJson(pdfId, file.readText())
    }.getOrDefault(PdfAnnotationDocument(pdfId = pdfId))

    fun save(dir: File, doc: PdfAnnotationDocument) {
        dir.mkdirs()
        val target = fileFor(dir, doc.pdfId)
        val tmp = File(dir, "${target.name}.tmp")
        tmp.writeText(doc.toJson().toString())
        java.nio.file.Files.move(tmp.toPath(), target.toPath(),
            java.nio.file.StandardCopyOption.ATOMIC_MOVE,
            java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    }

    fun remove(dir: File, pdfId: String) {
        runCatching { fileFor(dir, pdfId).delete() }
        runCatching { File(dir, "${fileFor(dir, pdfId).name}.tmp").delete() }
    }
}

internal data class FittedPageRect(
    val left: Float,
    val top: Float,
    val width: Float,
    val height: Float
)

internal object PdfPageViewport {
    const val MIN_ZOOM = 0.8f
    const val MAX_ZOOM = 3.2f

    fun clampZoom(zoom: Float): Float = zoom.coerceIn(MIN_ZOOM, MAX_ZOOM)

    fun computeSafeTopInsetPx(statusBarTopPx: Int, cutoutTopPx: Int, minFallbackTopPx: Int = 0): Int =
        max(max(statusBarTopPx.coerceAtLeast(0), cutoutTopPx.coerceAtLeast(0)), minFallbackTopPx.coerceAtLeast(0))

    fun fittedPageRect(containerW: Float, containerH: Float, pageW: Float, pageH: Float): FittedPageRect {
        if (containerW <= 0f || containerH <= 0f || pageW <= 0f || pageH <= 0f) {
            return FittedPageRect(0f, 0f, 0f, 0f)
        }
        val scale = min(containerW / pageW, containerH / pageH)
        val w = pageW * scale
        val h = pageH * scale
        val left = (containerW - w) / 2f
        val top = (containerH - h) / 2f
        return FittedPageRect(left, top, w, h)
    }

    fun clampPan(panX: Float, panY: Float, containerW: Float, containerH: Float, zoom: Float): Pair<Float, Float> {
        if (zoom <= 1.01f || containerW <= 0f || containerH <= 0f) return 0f to 0f
        val maxX = (containerW * (zoom - 1f)) / 2f + containerW * 0.15f
        val maxY = (containerH * (zoom - 1f)) / 2f + containerH * 0.15f
        return panX.coerceIn(-maxX, maxX) to panY.coerceIn(-maxY, maxY)
    }

    fun screenToPageNorm(
        screenX: Float,
        screenY: Float,
        containerW: Float,
        containerH: Float,
        pageW: Float,
        pageH: Float,
        zoom: Float,
        panX: Float,
        panY: Float,
        clampInside: Boolean = false
    ): NormalizedPoint? {
        val rect = fittedPageRect(containerW, containerH, pageW, pageH)
        if (rect.width <= 0f || rect.height <= 0f || zoom <= 0f) return null
        val cx = containerW / 2f
        val cy = containerH / 2f
        val localX = (screenX - cx - panX) / zoom + cx
        val localY = (screenY - cy - panY) / zoom + cy
        val nx = (localX - rect.left) / rect.width
        val ny = (localY - rect.top) / rect.height
        if (!clampInside && (nx < 0f || nx > 1f || ny < 0f || ny > 1f)) return null
        return NormalizedPoint(nx, ny).clamped()
    }

    fun pageNormToScreen(
        normX: Float,
        normY: Float,
        containerW: Float,
        containerH: Float,
        pageW: Float,
        pageH: Float,
        zoom: Float,
        panX: Float,
        panY: Float
    ): Pair<Float, Float> {
        val rect = fittedPageRect(containerW, containerH, pageW, pageH)
        val localX = rect.left + normX.coerceIn(0f, 1f) * rect.width
        val localY = rect.top + normY.coerceIn(0f, 1f) * rect.height
        val cx = containerW / 2f
        val cy = containerH / 2f
        val screenX = (localX - cx) * zoom + cx + panX
        val screenY = (localY - cy) * zoom + cy + panY
        return screenX to screenY
    }

    fun hitTestStroke(
        strokes: List<PdfStroke>,
        normX: Float,
        normY: Float,
        toleranceNorm: Float = 0.032f
    ): PdfStroke? {
        for (i in strokes.indices.reversed()) {
            val stroke = strokes[i]
            val pts = stroke.points
            if (pts.isEmpty()) continue
            val radius = max(toleranceNorm, stroke.widthNorm * 0.75f)
            if (pts.size == 1) {
                if (hypot((normX - pts[0].x).toDouble(), (normY - pts[0].y).toDouble()) <= radius) {
                    return stroke
                }
                continue
            }
            for (j in 0 until pts.lastIndex) {
                val dist = pointToSegmentDistance(normX, normY, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y)
                if (dist <= radius) return stroke
            }
        }
        return null
    }

    private fun pointToSegmentDistance(px: Float, py: Float, ax: Float, ay: Float, bx: Float, by: Float): Float {
        val dx = bx - ax
        val dy = by - ay
        val lenSq = dx * dx + dy * dy
        if (lenSq <= 1e-8f) return hypot((px - ax).toDouble(), (py - ay).toDouble()).toFloat()
        val t = (((px - ax) * dx + (py - ay) * dy) / lenSq).coerceIn(0f, 1f)
        val projX = ax + t * dx
        val projY = ay + t * dy
        return hypot((px - projX).toDouble(), (py - projY).toDouble()).toFloat()
    }
}
