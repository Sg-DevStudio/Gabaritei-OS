package br.com.gabaritei.piloto

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroidSize
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Create
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun NativePdfReaderScreen(
    initialEntry: LocalPdfEntry,
    annotationsDir: File,
    topicLabel: String = "",
    onPersistEntry: (LocalPdfEntry) -> Unit,
    onFinishStudy: (PdfReadingSummary) -> Unit,
    onClose: () -> Unit
) {
    var entry by remember(initialEntry.id) { mutableStateOf(initialEntry) }
    var currentPage by remember(initialEntry.id) { mutableIntStateOf(initialEntry.currentPage.coerceAtLeast(1)) }
    var totalPages by remember(initialEntry.id) { mutableIntStateOf(initialEntry.totalPages.coerceAtLeast(1)) }
    var zoom by remember(initialEntry.id) { mutableFloatStateOf(1f) }
    var pan by remember(initialEntry.id) { mutableStateOf(Offset.Zero) }
    var quietMode by remember(initialEntry.id) { mutableStateOf(false) }

    // Ferramentas de anotação local (nunca alteram o arquivo PDF original)
    var activeTool by remember(initialEntry.id) { mutableStateOf(PdfReaderTool.NONE) }
    var highlightColorHex by remember(initialEntry.id) { mutableStateOf(PdfAnnotationPalette.highlightColors.first().hex) }
    var penColorHex by remember(initialEntry.id) { mutableStateOf(PdfAnnotationPalette.penColors.first().hex) }
    var annotations by remember(initialEntry.id) {
        mutableStateOf(PdfAnnotationStore.load(annotationsDir, initialEntry.id))
    }
    var draftPoints by remember(initialEntry.id, currentPage) { mutableStateOf<List<NormalizedPoint>>(emptyList()) }
    var draftKind by remember(initialEntry.id, currentPage) { mutableStateOf(PdfStroke.KIND_HIGHLIGHT) }
    var draftColorHex by remember(initialEntry.id, currentPage) { mutableStateOf(highlightColorHex) }
    var containerSize by remember { mutableStateOf(IntSize.Zero) }

    // Cronômetro integrado (SystemClock.elapsedRealtime)
    var running by remember(initialEntry.id) { mutableStateOf(false) }
    var accumulatedMs by remember(initialEntry.id) { mutableLongStateOf(0L) }
    var startedAtElapsed by remember(initialEntry.id) { mutableStateOf<Long?>(null) }
    var elapsedSeconds by remember(initialEntry.id) { mutableLongStateOf(0L) }
    var sessionPages by remember(initialEntry.id) { mutableStateOf(setOf(currentPage)) }

    // Diálogos auxiliares
    var jumpDialog by remember { mutableStateOf(false) }
    var jumpInput by remember { mutableStateOf("") }
    var favoritesDialog by remember { mutableStateOf(false) }
    var noteDialog by remember { mutableStateOf(false) }
    var noteInput by remember { mutableStateOf("") }
    var exitConfirmDialog by remember { mutableStateOf(false) }

    // Renderização PDF
    var pageBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var renderError by remember { mutableStateOf<String?>(null) }
    var loadingPage by remember { mutableStateOf(true) }
    val renderMutex = remember { Mutex() }

    val rendererHolder = remember(initialEntry.filePath) {
        runCatching {
            val pfd = ParcelFileDescriptor.open(File(initialEntry.filePath), ParcelFileDescriptor.MODE_READ_ONLY)
            val renderer = PdfRenderer(pfd)
            pfd to renderer
        }.getOrElse {
            renderError = "Não foi possível abrir este PDF no aparelho."
            null
        }
    }

    DisposableEffect(rendererHolder) {
        if (rendererHolder != null) {
            totalPages = rendererHolder.second.pageCount.coerceAtLeast(1)
            currentPage = currentPage.coerceIn(1, totalPages)
        }
        onDispose {
            runCatching { rendererHolder?.second?.close() }
            runCatching { rendererHolder?.first?.close() }
        }
    }

    val readerContext = androidx.compose.ui.platform.LocalContext.current
    fun persistAnnotations(updated: PdfAnnotationDocument) {
        runCatching { PdfAnnotationStore.save(annotationsDir, updated) }
            .onSuccess { annotations = updated }
            .onFailure { android.widget.Toast.makeText(readerContext, "Não foi possível salvar a anotação. Confira o espaço disponível.", android.widget.Toast.LENGTH_LONG).show() }
    }

    fun currentElapsedSeconds(): Long {
        val active = startedAtElapsed?.let { (SystemClock.elapsedRealtime() - it).coerceAtLeast(0L) } ?: 0L
        return (accumulatedMs + active) / 1000L
    }

    fun toggleTimer() {
        if (running) {
            startedAtElapsed?.let { accumulatedMs += (SystemClock.elapsedRealtime() - it).coerceAtLeast(0L) }
            startedAtElapsed = null
            running = false
            elapsedSeconds = accumulatedMs / 1000L
        } else {
            startedAtElapsed = SystemClock.elapsedRealtime()
            running = true
            sessionPages = sessionPages + currentPage
        }
    }

    fun pauseTimer(): Long {
        if (running) {
            startedAtElapsed?.let { accumulatedMs += (SystemClock.elapsedRealtime() - it).coerceAtLeast(0L) }
            startedAtElapsed = null
            running = false
        }
        val secs = accumulatedMs / 1000L
        elapsedSeconds = secs
        return secs
    }

    LaunchedEffect(running, startedAtElapsed) {
        while (running) {
            elapsedSeconds = currentElapsedSeconds()
            delay(500)
        }
    }

    fun persistProgress(newPage: Int = currentPage, newFavorites: Set<Int> = entry.favoritePages) {
        val safeTotal = totalPages.coerceAtLeast(1)
        val safePage = newPage.coerceIn(1, safeTotal)
        val now = Instant.now().toString()
        val updated = entry.copy(
            totalPages = safeTotal,
            currentPage = safePage,
            visitedPages = (entry.visitedPages + safePage).filter { it in 1..safeTotal }.toSet(),
            favoritePages = newFavorites.filter { it in 1..safeTotal }.toSet(),
            updatedAt = now,
            lastReadAt = now
        )
        entry = updated
        onPersistEntry(updated)
    }

    fun goToPage(target: Int) {
        val safe = target.coerceIn(1, totalPages.coerceAtLeast(1))
        if (safe != currentPage) {
            currentPage = safe
            zoom = 1f
            pan = Offset.Zero
            draftPoints = emptyList()
        }
        if (running) sessionPages = sessionPages + safe
        persistProgress(newPage = safe)
    }

    fun applyZoomDelta(delta: Float) {
        val next = PdfPageViewport.clampZoom(zoom + delta)
        zoom = next
        if (next <= 1.01f) {
            pan = Offset.Zero
        } else {
            val (px, py) = PdfPageViewport.clampPan(
                pan.x,
                pan.y,
                containerSize.width.toFloat(),
                containerSize.height.toFloat(),
                next
            )
            pan = Offset(px, py)
        }
    }

    LaunchedEffect(rendererHolder, currentPage) {
        val holder = rendererHolder ?: return@LaunchedEffect
        loadingPage = true
        renderError = null
        val bmp = withContext(Dispatchers.IO) {
            renderMutex.withLock {
                runCatching {
                    val idx = (currentPage - 1).coerceIn(0, holder.second.pageCount - 1)
                    holder.second.openPage(idx).use { page ->
                        val targetWidth = 1440
                        val scale = (targetWidth.toFloat() / page.width.coerceAtLeast(1)).coerceIn(1f, 3f)
                        val w = (page.width * scale).toInt().coerceIn(320, 2200)
                        val h = (page.height * scale).toInt().coerceIn(320, 3200)
                        Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
                            eraseColor(AndroidColor.WHITE)
                            page.render(this, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        }
                    }
                }.getOrNull()
            }
        }
        if (bmp != null) {
            pageBitmap = bmp
            loadingPage = false
            persistProgress(newPage = currentPage)
        } else {
            renderError = "Não foi possível renderizar a página $currentPage."
            loadingPage = false
        }
    }

    fun handleBack() {
        if (renderError == null && rendererHolder != null) {
            persistProgress(newPage = currentPage)
        }
        val secs = currentElapsedSeconds()
        if (secs >= 5L) exitConfirmDialog = true else onClose()
    }

    fun finishNow() {
        val secs = pauseTimer()
        persistProgress(newPage = currentPage)
        val summary = LocalPdfStore.summarizeSession(
            entry = entry,
            visitedInSession = sessionPages + currentPage,
            elapsedSeconds = secs.coerceAtLeast(60L)
        )
        onFinishStudy(summary)
    }

    BackHandler(onBack = { handleBack() })

    val isFavorite = currentPage in entry.favoritePages
    val pageStrokes = remember(annotations, currentPage) { annotations.activeStrokes(currentPage) }
    val pageNote = remember(annotations, currentPage) { annotations.noteForPage(currentPage) }
    val hasPageNote = pageNote.isNotBlank()
    val canUndoPage = remember(annotations, currentPage) { annotations.canUndo(currentPage) }

    val timerText = remember(elapsedSeconds) {
        val h = elapsedSeconds / 3600
        val m = (elapsedSeconds % 3600) / 60
        val s = elapsedSeconds % 60
        if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
    }

    val headerTitle = remember(topicLabel, entry.name) {
        val cleanName = entry.name.removeSuffix(".pdf").trim().ifBlank { "Material" }
        if (topicLabel.isNotBlank() && !cleanName.contains(topicLabel, ignoreCase = true)) {
            "$topicLabel · $cleanName"
        } else {
            cleanName
        }
    }

    val latestTool by rememberUpdatedState(activeTool)
    val latestBitmap by rememberUpdatedState(pageBitmap)
    val latestContainerSize by rememberUpdatedState(containerSize)
    val latestAnnotations by rememberUpdatedState(annotations)
    val latestPage by rememberUpdatedState(currentPage)
    val latestHighlightColor by rememberUpdatedState(highlightColorHex)
    val latestPenColor by rememberUpdatedState(penColorHex)

    var lastTapTimeMs by remember { mutableLongStateOf(0L) }

    val readerBg = Color(0xFF0F1A2C)
    val deskBg = Color(0xFF060D17)
    val borderLine = Color(0xFF273751)
    val activeToolBg = Color(0xFF264878)

    Surface(modifier = Modifier.fillMaxSize(), color = readerBg) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Cabeçalho protegido contra status bar E recorte da câmera (inclusive com fullscreen=true)
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = readerBg,
                shadowElevation = 2.dp
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .windowInsetsPadding(
                            WindowInsets.statusBarsIgnoringVisibility
                                .union(WindowInsets.displayCutout)
                                .only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)
                        )
                        .padding(start = 6.dp, end = 8.dp, top = 6.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    IconButton(
                        onClick = { handleBack() },
                        modifier = Modifier.size(42.dp)
                    ) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Voltar", tint = Color.White)
                    }
                    Text(
                        text = headerTitle,
                        modifier = Modifier.weight(1f),
                        color = Color(0xFFF5F8FF),
                        fontSize = 15.sp,
                        lineHeight = 20.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    // Pílula compacta de cronômetro integrado
                    Surface(
                        onClick = { toggleTimer() },
                        shape = RoundedCornerShape(10.dp),
                        color = when {
                            running -> Color(0xFF14532D)
                            elapsedSeconds > 0 -> Color(0xFF78350F)
                            else -> Color(0xFF1A2A42)
                        },
                        border = BorderStroke(
                            1.dp,
                            when {
                                running -> Color(0xFF4ADE80).copy(alpha = 0.55f)
                                elapsedSeconds > 0 -> Color(0xFFFBBF24).copy(alpha = 0.55f)
                                else -> borderLine
                            }
                        )
                    ) {
                        Row(
                            modifier = Modifier.heightIn(min = 38.dp).padding(horizontal = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (running) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(Color(0xFF4ADE80)))
                                Text(timerText, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            } else if (elapsedSeconds > 0) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(Color(0xFFFBBF24)))
                                Text(timerText, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            } else {
                                Icon(Icons.Outlined.PlayArrow, "Iniciar cronômetro", Modifier.size(16.dp), tint = Color(0xFFC2D2EB))
                            }
                        }
                    }

                    // Botão Modo leitura (esconde barra de navegação e ferramentas, mantém título seguro)
                    Surface(
                        onClick = {
                            quietMode = !quietMode
                            if (quietMode) {
                                activeTool = PdfReaderTool.NONE
                                draftPoints = emptyList()
                            }
                        },
                        shape = RoundedCornerShape(10.dp),
                        color = if (quietMode) activeToolBg else Color.Transparent,
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                painter = painterResource(R.drawable.book_outline),
                                contentDescription = if (quietMode) "Sair do modo leitura" else "Modo leitura",
                                modifier = Modifier.size(20.dp),
                                tint = if (quietMode) Color.White else Color(0xFFC2D2EB)
                            )
                        }
                    }
                }
            }

            // Sub-barra: paginação, zoom, favoritos e salvar estudo (oculta no modo leitura)
            if (!quietMode) {
                HorizontalDivider(color = borderLine, thickness = 1.dp)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(readerBg)
                        .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    // Paginação: ‹  13 / 40  ›
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        IconButton(
                            onClick = { goToPage(currentPage - 1) },
                            enabled = currentPage > 1,
                            modifier = Modifier.size(38.dp)
                        ) {
                            Icon(
                                Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                                "Página anterior",
                                tint = if (currentPage > 1) Color.White else Color(0xFF475569)
                            )
                        }
                        Surface(
                            onClick = { jumpInput = currentPage.toString(); jumpDialog = true },
                            shape = RoundedCornerShape(8.dp),
                            color = Color.Transparent
                        ) {
                            Text(
                                text = "$currentPage / $totalPages",
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 6.dp),
                                color = Color.White,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        IconButton(
                            onClick = { goToPage(currentPage + 1) },
                            enabled = currentPage < totalPages,
                            modifier = Modifier.size(38.dp)
                        ) {
                            Icon(
                                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                                "Próxima página",
                                tint = if (currentPage < totalPages) Color.White else Color(0xFF475569)
                            )
                        }
                    }

                    // Zoom: −  100%  +
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        TextButton(
                            onClick = { applyZoomDelta(-0.2f) },
                            enabled = zoom > PdfPageViewport.MIN_ZOOM + 0.01f,
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("−", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        }
                        Text(
                            text = "${(zoom * 100).toInt()}%",
                            color = Color(0xFFC2D2EB),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { zoom = 1f; pan = Offset.Zero }
                                .padding(horizontal = 4.dp, vertical = 4.dp)
                        )
                        TextButton(
                            onClick = { applyZoomDelta(0.2f) },
                            enabled = zoom < PdfPageViewport.MAX_ZOOM - 0.01f,
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("+", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    // Favorito + Salvar estudo
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        IconButton(
                            onClick = {
                                val nextFav = if (isFavorite) entry.favoritePages - currentPage else entry.favoritePages + currentPage
                                persistProgress(newFavorites = nextFav)
                            },
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(
                                Icons.Outlined.Star,
                                contentDescription = if (isFavorite) "Remover favorita" else "Favoritar página",
                                modifier = Modifier.size(18.dp),
                                tint = if (isFavorite) Color(0xFFFACC15) else Color(0xFF94A3B8)
                            )
                        }
                        if (entry.favoritePages.isNotEmpty()) {
                            Text(
                                text = "${entry.favoritePages.size}",
                                color = Color(0xFFFDE68A),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier
                                    .clickable { favoritesDialog = true }
                                    .padding(end = 2.dp)
                            )
                        }
                        Surface(
                            onClick = { finishNow() },
                            shape = RoundedCornerShape(9.dp),
                            color = GabariteiTokens.PrimaryAction
                        ) {
                            Row(
                                modifier = Modifier.heightIn(min = 34.dp).padding(horizontal = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Icon(Icons.Outlined.Check, "Salvar estudo", Modifier.size(14.dp), tint = Color.White)
                                if (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 420) Text("Salvar", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                            }
                        }
                    }
                }
            }

            // Área de leitura do PDF + camada de anotações sincronizada com zoom e pan
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .background(deskBg)
                    .clipToBounds()
                    .onSizeChanged { containerSize = it }
                    .pointerInput(initialEntry.id) {
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            var multiTouch = false
                            var movedTotal = 0f
                            var currentDraft = mutableListOf<NormalizedPoint>()
                            val toolAtStart = latestTool

                            fun tryMap(pos: Offset, clamp: Boolean): NormalizedPoint? {
                                val bmp = latestBitmap ?: return null
                                val sz = latestContainerSize
                                return PdfPageViewport.screenToPageNorm(
                                    screenX = pos.x,
                                    screenY = pos.y,
                                    containerW = sz.width.toFloat(),
                                    containerH = sz.height.toFloat(),
                                    pageW = bmp.width.toFloat(),
                                    pageH = bmp.height.toFloat(),
                                    zoom = zoom,
                                    panX = pan.x,
                                    panY = pan.y,
                                    clampInside = clamp
                                )
                            }

                            val pendingErase = mutableSetOf<String>()
                            fun eraseAt(pos: Offset) {
                                val pt = tryMap(pos, clamp = false) ?: return
                                val hit = PdfPageViewport.hitTestStroke(
                                    strokes = latestAnnotations.activeStrokes(latestPage),
                                    normX = pt.x,
                                    normY = pt.y
                                )
                                if (hit != null) {
                                    pendingErase.add(hit.id)
                                }
                            }

                            if (toolAtStart == PdfReaderTool.HIGHLIGHT || toolAtStart == PdfReaderTool.PEN) {
                                val startPt = tryMap(down.position, clamp = false)
                                if (startPt != null) {
                                    currentDraft.add(startPt)
                                    draftKind = if (toolAtStart == PdfReaderTool.HIGHLIGHT) PdfStroke.KIND_HIGHLIGHT else PdfStroke.KIND_PEN
                                    draftColorHex = if (toolAtStart == PdfReaderTool.HIGHLIGHT) latestHighlightColor else latestPenColor
                                    draftPoints = currentDraft.toList()
                                }
                            } else if (toolAtStart == PdfReaderTool.ERASER) {
                                eraseAt(down.position)
                            }

                            while (true) {
                                val event = awaitPointerEvent()
                                val pressedCount = event.changes.count { it.pressed }
                                if (pressedCount >= 2) {
                                    if (!multiTouch) {
                                        pendingErase.clear()
                                        multiTouch = true
                                        if (currentDraft.isNotEmpty()) {
                                            currentDraft.clear()
                                            draftPoints = emptyList()
                                        }
                                    }
                                    val zoomChange = event.calculateZoom()
                                    val panChange = event.calculatePan()
                                    val centroid = event.calculateCentroidSize(useCurrent = false)
                                    if (zoomChange != 1f || panChange != Offset.Zero || centroid > 0f) {
                                        val nextZoom = PdfPageViewport.clampZoom(zoom * zoomChange)
                                        zoom = nextZoom
                                        val (px, py) = PdfPageViewport.clampPan(
                                            pan.x + panChange.x,
                                            pan.y + panChange.y,
                                            latestContainerSize.width.toFloat(),
                                            latestContainerSize.height.toFloat(),
                                            nextZoom
                                        )
                                        pan = Offset(px, py)
                                    }
                                    event.changes.forEach { if (it.positionChanged()) it.consume() }
                                } else if (pressedCount == 1 && !multiTouch) {
                                    val change = event.changes.firstOrNull { it.pressed } ?: break
                                    val delta = change.position - change.previousPosition
                                    movedTotal += delta.getDistance()
                                    when (toolAtStart) {
                                        PdfReaderTool.HIGHLIGHT, PdfReaderTool.PEN -> {
                                            val mapped = tryMap(change.position, clamp = true)
                                            if (mapped != null) {
                                                val last = currentDraft.lastOrNull()
                                                if (last == null || kotlin.math.hypot((mapped.x - last.x).toDouble(), (mapped.y - last.y).toDouble()) >= 0.004) {
                                                    currentDraft.add(mapped)
                                                    draftPoints = currentDraft.toList()
                                                }
                                            }
                                            change.consume()
                                        }
                                        PdfReaderTool.ERASER -> {
                                            eraseAt(change.position)
                                            change.consume()
                                        }
                                        PdfReaderTool.NONE -> {
                                            if (zoom > 1.01f && delta != Offset.Zero) {
                                                val (px, py) = PdfPageViewport.clampPan(
                                                    pan.x + delta.x,
                                                    pan.y + delta.y,
                                                    latestContainerSize.width.toFloat(),
                                                    latestContainerSize.height.toFloat(),
                                                    zoom
                                                )
                                                pan = Offset(px, py)
                                                change.consume()
                                            }
                                        }
                                    }
                                } else if (pressedCount == 0) {
                                    break
                                }
                            }

                            if (!multiTouch) {
                                if (pendingErase.isNotEmpty()) {
                                    persistAnnotations(pendingErase.fold(annotations) { doc, id -> doc.eraseStroke(latestPage, id) })
                                }
                                if ((toolAtStart == PdfReaderTool.HIGHLIGHT || toolAtStart == PdfReaderTool.PEN) && currentDraft.isNotEmpty()) {
                                    val stroke = PdfStroke.newStroke(
                                        page = latestPage,
                                        kind = if (toolAtStart == PdfReaderTool.HIGHLIGHT) PdfStroke.KIND_HIGHLIGHT else PdfStroke.KIND_PEN,
                                        colorHex = if (toolAtStart == PdfReaderTool.HIGHLIGHT) latestHighlightColor else latestPenColor,
                                        points = currentDraft.toList()
                                    )
                                    draftPoints = emptyList()
                                    persistAnnotations(latestAnnotations.addStroke(stroke))
                                } else if (toolAtStart == PdfReaderTool.NONE && movedTotal < 14f) {
                                    val now = SystemClock.uptimeMillis()
                                    if (now - lastTapTimeMs <= 280L) {
                                        lastTapTimeMs = 0L
                                        if (zoom > 1.05f) {
                                            zoom = 1f
                                            pan = Offset.Zero
                                        } else {
                                            zoom = 1.9f
                                        }
                                    } else {
                                        lastTapTimeMs = now
                                    }
                                }
                            } else {
                                draftPoints = emptyList()
                            }
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                when {
                    renderError != null -> {
                        Column(
                            Modifier.padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(renderError!!, color = Color.White, style = MaterialTheme.typography.bodyMedium)
                            OutlinedButton(onClick = onClose) { Text("Voltar", color = Color.White) }
                        }
                    }
                    pageBitmap != null -> {
                        val bmp = pageBitmap!!
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .graphicsLayer(
                                    scaleX = zoom,
                                    scaleY = zoom,
                                    translationX = pan.x,
                                    translationY = pan.y
                                )
                        ) {
                            Image(
                                bitmap = bmp.asImageBitmap(),
                                contentDescription = "Página $currentPage de $totalPages",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxSize()
                            )

                            // Camada vetorial sincronizada exatamente ao retângulo FittedPageRect da folha
                            Canvas(modifier = Modifier.fillMaxSize()) {
                                val rect = PdfPageViewport.fittedPageRect(
                                    containerW = size.width,
                                    containerH = size.height,
                                    pageW = bmp.width.toFloat(),
                                    pageH = bmp.height.toFloat()
                                )
                                if (rect.width <= 0f || rect.height <= 0f) return@Canvas

                                fun drawStroke(stroke: PdfStroke) {
                                    if (stroke.points.isEmpty()) return
                                    val baseColor = Color(
                                        PdfAnnotationPalette.colorArgb(
                                            stroke.colorHex,
                                            if (stroke.isHighlight) 0xFFFFCB00L else 0xFF225BDDL
                                        )
                                    )
                                    val strokeColor = if (stroke.isHighlight) baseColor.copy(alpha = 0.42f) else baseColor
                                    val strokePx = (stroke.widthNorm * rect.width).coerceAtLeast(if (stroke.isHighlight) 8f else 2f)
                                    if (stroke.points.size == 1) {
                                        val p = stroke.points.first()
                                        drawCircle(
                                            color = strokeColor,
                                            radius = strokePx / 2f,
                                            center = Offset(rect.left + p.x * rect.width, rect.top + p.y * rect.height)
                                        )
                                    } else {
                                        val path = Path()
                                        stroke.points.forEachIndexed { idx, pt ->
                                            val x = rect.left + pt.x * rect.width
                                            val y = rect.top + pt.y * rect.height
                                            if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
                                        }
                                        drawPath(
                                            path = path,
                                            color = strokeColor,
                                            style = Stroke(width = strokePx, cap = StrokeCap.Round, join = StrokeJoin.Round)
                                        )
                                    }
                                }

                                pageStrokes.forEach(::drawStroke)
                                if (draftPoints.isNotEmpty()) {
                                    drawStroke(
                                        PdfStroke.newStroke(
                                            page = currentPage,
                                            kind = draftKind,
                                            colorHex = draftColorHex,
                                            points = draftPoints,
                                            id = "draft"
                                        )
                                    )
                                }
                            }
                        }
                    }
                }

                if (loadingPage) {
                    CircularProgressIndicator(color = Color.White.copy(alpha = 0.85f), strokeWidth = 2.5.dp)
                }

                // Indicador discreto de nota salva na página atual
                if (hasPageNote && !quietMode) {
                    Surface(
                        onClick = { noteInput = pageNote; noteDialog = true },
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(10.dp),
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xE6193462),
                        border = BorderStroke(1.dp, Color(0xFF98BCFF).copy(alpha = 0.45f))
                    ) {
                        Text(
                            text = "Nota salva",
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            color = Color(0xFFDCEAFF),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            // Seletor de cores compacto quando Grifar ou Caneta está ativo
            if (!quietMode && activeTool != PdfReaderTool.NONE) {
                val options = if (activeTool == PdfReaderTool.HIGHLIGHT) PdfAnnotationPalette.highlightColors else PdfAnnotationPalette.penColors
                val selectedHex = if (activeTool == PdfReaderTool.HIGHLIGHT) highlightColorHex else penColorHex
                HorizontalDivider(color = borderLine, thickness = 1.dp)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(readerBg)
                        .height(44.dp).padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        text = when (activeTool) {
                            PdfReaderTool.HIGHLIGHT -> "Grifo"
                            PdfReaderTool.PEN -> "Caneta"
                            else -> "Toque ou arraste para apagar"
                        },
                        color = Color(0xFFA6B8D3),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (activeTool != PdfReaderTool.ERASER) options.forEach { opt ->
                        val chosen = opt.hex.equals(selectedHex, ignoreCase = true)
                        Surface(
                            onClick = {
                                if (activeTool == PdfReaderTool.HIGHLIGHT) highlightColorHex = opt.hex
                                else penColorHex = opt.hex
                            },
                            shape = CircleShape,
                            color = Color(opt.argb),
                            border = BorderStroke(if (chosen) 2.5.dp else 1.dp, if (chosen) Color.White else Color.White.copy(alpha = 0.35f)),
                            modifier = Modifier
                                .size(if (chosen) 26.dp else 22.dp)
                                .semantics { contentDescription = opt.label }
                        ) {}
                    }
                    Spacer(Modifier.weight(1f))
                    Text(
                        text = "2 dedos: zoom",
                        color = Color(0xFF7D93B2),
                        fontSize = 10.sp
                    )
                }
            }

            // Barra inferior de 5 ferramentas (fiel à prévia Leitor.png)
            if (!quietMode) {
                HorizontalDivider(color = borderLine, thickness = 1.dp)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(readerBg)
                        .windowInsetsPadding(
                            WindowInsets.navigationBars
                                .union(WindowInsets.displayCutout)
                                .only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
                        )
                        .padding(horizontal = 6.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val activeHighlightDot = Color(PdfAnnotationPalette.colorArgb(highlightColorHex, 0xFFFFCB00L))
                    val activePenDot = Color(PdfAnnotationPalette.colorArgb(penColorHex, 0xFF225BDDL))

                    ReaderToolButton(
                        label = "Grifar",
                        selected = activeTool == PdfReaderTool.HIGHLIGHT,
                        accentDot = activeHighlightDot,
                        modifier = Modifier.weight(1f),
                        icon = { Icon(Icons.Outlined.Create, null, Modifier.size(20.dp)) },
                        onClick = {
                            activeTool = if (activeTool == PdfReaderTool.HIGHLIGHT) PdfReaderTool.NONE else PdfReaderTool.HIGHLIGHT
                            draftPoints = emptyList()
                        }
                    )
                    ReaderToolButton(
                        label = "Caneta",
                        selected = activeTool == PdfReaderTool.PEN,
                        accentDot = activePenDot,
                        modifier = Modifier.weight(1f),
                        icon = { Icon(Icons.Outlined.Edit, null, Modifier.size(20.dp)) },
                        onClick = {
                            activeTool = if (activeTool == PdfReaderTool.PEN) PdfReaderTool.NONE else PdfReaderTool.PEN
                            draftPoints = emptyList()
                        }
                    )
                    ReaderToolButton(
                        label = if (hasPageNote) "Nota •" else "Nota",
                        selected = noteDialog,
                        modifier = Modifier.weight(1f),
                        icon = { Icon(painterResource(R.drawable.book_outline), null, Modifier.size(20.dp)) },
                        onClick = {
                            noteInput = pageNote
                            noteDialog = true
                        }
                    )
                    ReaderToolButton(
                        label = "Borracha",
                        selected = activeTool == PdfReaderTool.ERASER,
                        modifier = Modifier.weight(1f),
                        icon = { Icon(Icons.Outlined.Delete, null, Modifier.size(20.dp)) },
                        onClick = {
                            activeTool = if (activeTool == PdfReaderTool.ERASER) PdfReaderTool.NONE else PdfReaderTool.ERASER
                            draftPoints = emptyList()
                        }
                    )
                    ReaderToolButton(
                        label = "Desfazer",
                        selected = false,
                        enabled = canUndoPage,
                        modifier = Modifier.weight(1f),
                        icon = { Icon(Icons.Outlined.Refresh, null, Modifier.size(20.dp)) },
                        onClick = {
                            persistAnnotations(annotations.undo(currentPage))
                        }
                    )
                }
            }
        }
    }

    // Diálogo de Nota por página
    if (noteDialog) {
        AlertDialog(
            onDismissRequest = { noteDialog = false },
            title = { Text("Nota · página $currentPage") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (topicLabel.isNotBlank()) {
                        Text(topicLabel, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    OutlinedTextField(
                        value = noteInput,
                        onValueChange = { noteInput = it.take(2000) },
                        label = { Text("Anotação desta página") },
                        placeholder = { Text("Escreva um resumo, dúvida ou artigo importante…") },
                        minLines = 4,
                        maxLines = 8,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    persistAnnotations(annotations.setNote(currentPage, noteInput))
                    noteDialog = false
                }) { Text("Salvar nota") }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (hasPageNote) {
                        TextButton(onClick = {
                            persistAnnotations(annotations.setNote(currentPage, ""))
                            noteDialog = false
                        }) { Text("Limpar", color = MaterialTheme.colorScheme.error) }
                    }
                    TextButton(onClick = { noteDialog = false }) { Text("Fechar") }
                }
            }
        )
    }

    if (jumpDialog) {
        AlertDialog(
            onDismissRequest = { jumpDialog = false },
            title = { Text("Ir para página") },
            text = {
                OutlinedTextField(
                    value = jumpInput,
                    onValueChange = { jumpInput = it.filter(Char::isDigit).take(5) },
                    label = { Text("Página (1 a $totalPages)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    jumpInput.toIntOrNull()?.let { goToPage(it) }
                    jumpDialog = false
                }) { Text("Abrir") }
            },
            dismissButton = {
                TextButton(onClick = { jumpDialog = false }) { Text("Cancelar") }
            }
        )
    }

    if (favoritesDialog) {
        val favs = entry.favoritePages.sorted()
        AlertDialog(
            onDismissRequest = { favoritesDialog = false },
            title = { Text("Páginas favoritas (${favs.size})") },
            text = {
                if (favs.isEmpty()) {
                    Text("Toque na estrela para marcar páginas importantes.")
                } else {
                    LazyColumn(Modifier.heightIn(max = 280.dp)) {
                        items(favs) { p ->
                            TextButton(
                                onClick = { goToPage(p); favoritesDialog = false },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("★ Página $p", modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { favoritesDialog = false }) { Text("Fechar") } }
        )
    }

    if (exitConfirmDialog) {
        AlertDialog(
            onDismissRequest = { exitConfirmDialog = false },
            title = { Text("Registrar estudo antes de sair?") },
            text = { Text("Você já acumulou $timerText de leitura neste PDF. Quer abrir o registro preenchido ou sair sem salvar este tempo?") },
            confirmButton = {
                TextButton(onClick = { exitConfirmDialog = false; finishNow() }) {
                    Text("Registrar estudo")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(onClick = { exitConfirmDialog = false }) { Text("Continuar") }
                    TextButton(onClick = { exitConfirmDialog = false; onClose() }) {
                        Text("Descartar", color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        )
    }
}

@Composable
private fun ReaderToolButton(
    label: String,
    selected: Boolean,
    enabled: Boolean = true,
    accentDot: Color? = null,
    modifier: Modifier = Modifier,
    icon: @Composable () -> Unit,
    onClick: () -> Unit
) {
    val bg = if (selected) Color(0xFF264878) else Color.Transparent
    val fg = when {
        !enabled -> Color(0xFF64748B)
        selected -> Color.White
        else -> Color(0xFFC2D2EB)
    }
    Surface(
        onClick = { if (enabled) onClick() },
        enabled = enabled,
        modifier = modifier.heightIn(min = 52.dp),
        shape = RoundedCornerShape(10.dp),
        color = bg
    ) {
        CompositionLocalProvider(LocalContentColor provides fg) {
            Column(
                modifier = Modifier.padding(vertical = 6.dp, horizontal = 2.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Box(contentAlignment = Alignment.BottomEnd) {
                    icon()
                    if (accentDot != null && enabled) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(accentDot)
                        )
                    }
                }
                Text(
                    text = label,
                    fontSize = 11.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}
