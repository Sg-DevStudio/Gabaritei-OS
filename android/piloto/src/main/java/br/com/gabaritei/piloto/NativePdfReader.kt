package br.com.gabaritei.piloto

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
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
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun NativePdfReaderScreen(
    initialEntry: LocalPdfEntry,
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
    var cleanMode by remember(initialEntry.id) { mutableStateOf(false) }

    // Cronômetro integrado (preciso por SystemClock.elapsedRealtime)
    var running by remember(initialEntry.id) { mutableStateOf(false) }
    var accumulatedMs by remember(initialEntry.id) { mutableLongStateOf(0L) }
    var startedAtElapsed by remember(initialEntry.id) { mutableStateOf<Long?>(null) }
    var elapsedSeconds by remember(initialEntry.id) { mutableLongStateOf(0L) }
    var sessionPages by remember(initialEntry.id) { mutableStateOf(setOf(currentPage)) }

    // Diálogos auxiliares
    var jumpDialog by remember { mutableStateOf(false) }
    var jumpInput by remember { mutableStateOf("") }
    var favoritesDialog by remember { mutableStateOf(false) }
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
        val updated = entry.copy(
            totalPages = safeTotal,
            currentPage = safePage,
            visitedPages = (entry.visitedPages + safePage).filter { it in 1..safeTotal }.toSet(),
            favoritePages = newFavorites.filter { it in 1..safeTotal }.toSet(),
            updatedAt = Instant.now().toString()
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
        }
        if (running) sessionPages = sessionPages + safe
        persistProgress(newPage = safe)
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
        } else {
            renderError = "Não foi possível renderizar a página $currentPage."
        }
        loadingPage = false
        persistProgress(newPage = currentPage)
    }

    fun handleBack() {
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
    val timerText = remember(elapsedSeconds) {
        val h = elapsedSeconds / 3600
        val m = (elapsedSeconds % 3600) / 60
        val s = elapsedSeconds % 60
        if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF0F172A)) {
        Box(Modifier.fillMaxSize().systemBarsPadding()) {
            // Área de leitura do PDF
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(top = if (cleanMode) 0.dp else 64.dp, bottom = if (cleanMode) 0.dp else 72.dp)
                    .pointerInput(currentPage) {
                        detectTapGestures(
                            onTap = { cleanMode = !cleanMode },
                            onDoubleTap = {
                                if (zoom > 1.05f) {
                                    zoom = 1f
                                    pan = Offset.Zero
                                } else {
                                    zoom = 1.9f
                                }
                            }
                        )
                    }
                    .pointerInput(currentPage) {
                        detectTransformGestures { _, dragPan, gestureZoom, _ ->
                            val nextZoom = (zoom * gestureZoom).coerceIn(1f, 3.2f)
                            zoom = nextZoom
                            if (nextZoom <= 1.01f) {
                                pan = Offset.Zero
                            } else {
                                val maxOffset = 720f * (nextZoom - 1f)
                                pan = Offset(
                                    (pan.x + dragPan.x).coerceIn(-maxOffset, maxOffset),
                                    (pan.y + dragPan.y).coerceIn(-maxOffset, maxOffset)
                                )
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
                        Image(
                            bitmap = pageBitmap!!.asImageBitmap(),
                            contentDescription = "Página $currentPage de $totalPages",
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = if (cleanMode) 4.dp else 10.dp, vertical = 6.dp)
                                .graphicsLayer(
                                    scaleX = zoom,
                                    scaleY = zoom,
                                    translationX = pan.x,
                                    translationY = pan.y
                                )
                        )
                    }
                }
                if (loadingPage) {
                    CircularProgressIndicator(color = Color.White.copy(alpha = 0.85f), strokeWidth = 2.5.dp)
                }
            }

            // Pílula discreta no modo leitura limpa (tela cheia)
            if (cleanMode) {
                Surface(
                    onClick = { cleanMode = false },
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp),
                    shape = RoundedCornerShape(999.dp),
                    color = Color(0xCC111827),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f))
                ) {
                    Row(
                        Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (running || elapsedSeconds > 0) {
                            Box(
                                Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (running) Color(0xFF4ADE80) else Color(0xFFFBBF24))
                            )
                            Text(timerText, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        Text("$currentPage/$totalPages", color = Color(0xFFCBD5E1), fontSize = 12.sp)
                    }
                }
            }

            // Barra superior com cronômetro integrado
            if (!cleanMode) {
                Surface(
                    modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth(),
                    color = Color(0xF2111827),
                    shadowElevation = 4.dp
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(64.dp)
                            .padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        IconButton(onClick = { handleBack() }) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Voltar", tint = Color.White)
                        }
                        Column(Modifier.weight(1f)) {
                            Text(
                                entry.name.removeSuffix(".pdf"),
                                color = Color.White,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                buildString {
                                    append("Pág. $currentPage/$totalPages · ${entry.progressPercent}%")
                                    if (topicLabel.isNotBlank()) append(" · $topicLabel")
                                },
                                color = Color(0xFF94A3B8),
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        // Pílula do Cronômetro Integrado
                        Surface(
                            onClick = { toggleTimer() },
                            shape = RoundedCornerShape(999.dp),
                            color = when {
                                running -> Color(0xFF14532D)
                                elapsedSeconds > 0 -> Color(0xFF78350F)
                                else -> Color(0xFF1E3A8A)
                            },
                            border = BorderStroke(
                                1.dp,
                                when {
                                    running -> Color(0xFF4ADE80).copy(alpha = 0.55f)
                                    elapsedSeconds > 0 -> Color(0xFFFBBF24).copy(alpha = 0.55f)
                                    else -> Color(0xFF60A5FA).copy(alpha = 0.55f)
                                }
                            )
                        ) {
                            Row(
                                Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                if (running) {
                                    Box(Modifier.size(7.dp).clip(CircleShape).background(Color(0xFF4ADE80)))
                                    Text("⏸ $timerText", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                } else if (elapsedSeconds > 0) {
                                    Box(Modifier.size(7.dp).clip(CircleShape).background(Color(0xFFFBBF24)))
                                    Text("▶ $timerText", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                } else {
                                    Icon(Icons.Outlined.PlayArrow, null, Modifier.size(16.dp), tint = Color.White)
                                    Text("Iniciar", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }

                        // Botão Finalizar estudo
                        Surface(
                            onClick = { finishNow() },
                            shape = RoundedCornerShape(999.dp),
                            color = GabariteiTokens.PrimaryAction
                        ) {
                            Row(
                                Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(Icons.Outlined.Check, "Finalizar estudo", Modifier.size(15.dp), tint = Color.White)
                                Text("Salvar", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            // Barra inferior: paginação, slider, zoom e favoritos
            if (!cleanMode) {
                Surface(
                    modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth(),
                    color = Color(0xF2111827),
                    shadowElevation = 6.dp
                ) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        if (totalPages > 1) {
                            Slider(
                                value = currentPage.toFloat(),
                                onValueChange = { v -> goToPage(v.toInt()) },
                                valueRange = 1f..totalPages.toFloat(),
                                modifier = Modifier.fillMaxWidth().height(26.dp),
                                colors = SliderDefaults.colors(
                                    thumbColor = Color(0xFF60A5FA),
                                    activeTrackColor = Color(0xFF3B82F6),
                                    inactiveTrackColor = Color(0xFF334155)
                                )
                            )
                        }
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                IconButton(
                                    onClick = { goToPage(currentPage - 1) },
                                    enabled = currentPage > 1,
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, "Página anterior", tint = if (currentPage > 1) Color.White else Color(0xFF475569))
                                }
                                Surface(
                                    onClick = { jumpInput = currentPage.toString(); jumpDialog = true },
                                    shape = RoundedCornerShape(10.dp),
                                    color = Color(0xFF1E293B),
                                    border = BorderStroke(1.dp, Color(0xFF334155))
                                ) {
                                    Text(
                                        "$currentPage / $totalPages",
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                        color = Color.White,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                                IconButton(
                                    onClick = { goToPage(currentPage + 1) },
                                    enabled = currentPage < totalPages,
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, "Próxima página", tint = if (currentPage < totalPages) Color.White else Color(0xFF475569))
                                }
                            }

                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                // Favoritar página
                                Surface(
                                    onClick = {
                                        val nextFav = if (isFavorite) entry.favoritePages - currentPage else entry.favoritePages + currentPage
                                        persistProgress(newFavorites = nextFav)
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (isFavorite) Color(0xFF422006) else Color(0xFF1E293B),
                                    border = BorderStroke(1.dp, if (isFavorite) Color(0xFFFACC15).copy(alpha = 0.5f) else Color(0xFF334155))
                                ) {
                                    Row(
                                        Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                                    ) {
                                        Icon(
                                            Icons.Outlined.Star,
                                            if (isFavorite) "Remover favorita" else "Favoritar página",
                                            Modifier.size(15.dp),
                                            tint = if (isFavorite) Color(0xFFFACC15) else Color(0xFFCBD5E1)
                                        )
                                        if (entry.favoritePages.isNotEmpty()) {
                                            Text(
                                                "${entry.favoritePages.size}",
                                                color = Color(0xFFFDE68A),
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.clickable { favoritesDialog = true }
                                            )
                                        }
                                    }
                                }

                                // Zoom - / +
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = Color(0xFF1E293B),
                                    border = BorderStroke(1.dp, Color(0xFF334155))
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            "−",
                                            color = Color.White,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier
                                                .clickable {
                                                    zoom = (zoom - 0.35f).coerceAtLeast(1f)
                                                    if (zoom <= 1.01f) pan = Offset.Zero
                                                }
                                                .padding(horizontal = 9.dp, vertical = 5.dp)
                                        )
                                        Text(
                                            "${(zoom * 100).toInt()}%",
                                            color = Color(0xFFCBD5E1),
                                            fontSize = 11.sp,
                                            modifier = Modifier.clickable { zoom = 1f; pan = Offset.Zero }
                                        )
                                        Text(
                                            "+",
                                            color = Color.White,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier
                                                .clickable { zoom = (zoom + 0.35f).coerceAtMost(3.2f) }
                                                .padding(horizontal = 9.dp, vertical = 5.dp)
                                        )
                                    }
                                }

                                // Tela cheia / Leitura limpa
                                Surface(
                                    onClick = { cleanMode = true },
                                    shape = RoundedCornerShape(10.dp),
                                    color = Color(0xFF1E293B),
                                    border = BorderStroke(1.dp, Color(0xFF334155))
                                ) {
                                    Text(
                                        "Foco",
                                        color = Color(0xFFCBD5E1),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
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
                    Text("Toque na estrela na barra inferior para marcar páginas importantes.")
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
