package br.com.gabaritei.piloto

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.util.UUID
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

@Composable
internal fun GabariteiCard(
    modifier: Modifier = Modifier,
    accentColor: Color? = null,
    containerColor: Color = MaterialTheme.colorScheme.surface,
    borderColor: Color = MaterialTheme.colorScheme.outlineVariant,
    radius: Dp = 18.dp,
    padding: PaddingValues = PaddingValues(16.dp),
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val shape = RoundedCornerShape(radius)
    val railModifier = if (accentColor != null) {
        Modifier.drawBehind {
            val w = 4.dp.toPx()
            drawRect(color = accentColor, topLeft = Offset.Zero, size = Size(w, size.height))
        }
    } else Modifier
    val effectivePadding = if (accentColor != null) {
        PaddingValues(start = 18.dp, top = 14.dp, end = 16.dp, bottom = 14.dp)
    } else padding

    if (onClick != null) {
        Card(
            onClick = onClick,
            modifier = modifier.fillMaxWidth(),
            shape = shape,
            border = BorderStroke(1.dp, borderColor),
            colors = CardDefaults.cardColors(containerColor = containerColor)
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().then(railModifier).padding(effectivePadding),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                content = content
            )
        }
    } else {
        Card(
            modifier = modifier.fillMaxWidth(),
            shape = shape,
            border = BorderStroke(1.dp, borderColor),
            colors = CardDefaults.cardColors(containerColor = containerColor)
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().then(railModifier).padding(effectivePadding),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                content = content
            )
        }
    }
}

@Composable
internal fun StatusPill(
    text: String,
    color: Color = MaterialTheme.colorScheme.primary,
    backgroundColor: Color = GabariteiTokens.primarySoft(),
    borderColor: Color? = null,
    dotColor: Color? = null,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = backgroundColor,
        border = borderColor?.let { BorderStroke(1.dp, it) }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            if (dotColor != null) {
                Box(Modifier.size(6.dp).background(dotColor, CircleShape))
            }
            Text(
                text = text,
                color = color,
                fontSize = 11.sp,
                lineHeight = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
internal fun DisciplineDot(color: Color, size: Dp = 8.dp) {
    Box(Modifier.size(size).background(color, CircleShape))
}

@Composable
internal fun GabariteiProgressBar(
    progress: Float,
    modifier: Modifier = Modifier,
    color: Color = GabariteiTokens.PrimaryAction,
    trackColor: Color = MaterialTheme.colorScheme.surfaceVariant,
    height: Dp = 7.dp
) {
    val clamped = progress.coerceIn(0f, 1f)
    Canvas(modifier = modifier.fillMaxWidth().height(height)) {
        val corner = CornerRadius(size.height / 2f, size.height / 2f)
        drawRoundRect(color = trackColor, cornerRadius = corner)
        if (clamped > 0f) {
            drawRoundRect(
                color = color,
                size = Size(size.width * clamped, size.height),
                cornerRadius = corner
            )
        }
    }
}

@Composable
internal fun SegmentedTabs(
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = GabariteiTokens.inputContainer(),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            options.forEach { (key, label) ->
                val active = key == selected
                Surface(
                    onClick = { onSelect(key) },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                    color = if (active) MaterialTheme.colorScheme.surface else Color.Transparent,
                    border = if (active) BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant) else null
                ) {
                    Box(
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 9.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = label,
                            fontSize = 12.sp,
                            lineHeight = 15.sp,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            color = if (active) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun ThemeToggleIcon(dark: Boolean, tint: Color, modifier: Modifier = Modifier.size(18.dp)) {
    Canvas(modifier) {
        val cx = size.width / 2f
        val cy = size.height / 2f
        val r = size.minDimension * 0.28f
        if (dark) {
            // Sun icon to switch to light
            drawCircle(color = tint, radius = r, center = Offset(cx, cy), style = Stroke(width = 1.8.dp.toPx()))
            val inner = r + 2.2.dp.toPx()
            val outer = r + 4.4.dp.toPx()
            for (i in 0 until 8) {
                val angle = Math.toRadians(i * 45.0)
                val sx = cx + (inner * cos(angle)).toFloat()
                val sy = cy + (inner * sin(angle)).toFloat()
                val ex = cx + (outer * cos(angle)).toFloat()
                val ey = cy + (outer * sin(angle)).toFloat()
                drawLine(tint, Offset(sx, sy), Offset(ex, ey), strokeWidth = 1.6.dp.toPx(), cap = StrokeCap.Round)
            }
        } else {
            // Crescent moon to switch to dark
            drawArc(
                color = tint,
                startAngle = 35f,
                sweepAngle = 260f,
                useCenter = false,
                topLeft = Offset(cx - r * 1.25f, cy - r * 1.25f),
                size = Size(r * 2.5f, r * 2.5f),
                style = Stroke(width = 1.9.dp.toPx(), cap = StrokeCap.Round)
            )
            drawArc(
                color = tint,
                startAngle = 110f,
                sweepAngle = 140f,
                useCenter = false,
                topLeft = Offset(cx - r * 0.45f, cy - r * 1.15f),
                size = Size(r * 1.9f, r * 1.9f),
                style = Stroke(width = 1.9.dp.toPx(), cap = StrokeCap.Round)
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun StudyRecordBottomSheet(
    plan: Plan,
    topic: Topic,
    timer: Timer?,
    vm: PilotViewModel,
    initialCategory: String,
    blockReference: String,
    initialMaterial: MaterialDraft,
    recent: List<MaterialProgress>,
    initialMinutes: Int? = null,
    onClose: () -> Unit
) {
    val discipline = remember(plan, topic) { plan.discipline(topic) }
    val disciplineColor = GabariteiTokens.disciplineAccent(discipline.id.ifBlank { discipline.name })
    var category by remember(topic.id, initialCategory) { mutableStateOf(initialCategory) }
    var studyDate by rememberSaveable(topic.id) { mutableStateOf(LocalDate.now().toString()) }
    var minutes by rememberSaveable(topic.id, timer?.sessionId, initialMinutes) { mutableStateOf((initialMinutes ?: 45).toString()) }
    var solvedQuestions by rememberSaveable(topic.id, initialCategory) { mutableStateOf(initialCategory == "questoes") }
    var questions by rememberSaveable(topic.id) { mutableStateOf("") }
    var correct by rememberSaveable(topic.id) { mutableStateOf("") }
    var completed by rememberSaveable(topic.id) { mutableStateOf(false) }
    var studyNotes by rememberSaveable(topic.id) { mutableStateOf(topic.studyNotes) }
    var materialDraft by remember(topic.id, initialMaterial) { mutableStateOf(initialMaterial) }
    var materialExpanded by rememberSaveable(topic.id) { mutableStateOf(initialMaterial.name.isNotEmpty()) }
    var validationMessage by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val id = remember { timer?.sessionId ?: UUID.randomUUID().toString() }

    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val qInt = if (solvedQuestions) (questions.toIntOrNull() ?: 0) else 0
    val cInt = if (solvedQuestions) (correct.toIntOrNull() ?: 0) else 0
    val livePercent = if (qInt > 0 && cInt in 0..qInt) (cInt * 100.0 / qInt) else null
    val liveAccColor = GabariteiTokens.accuracyColor(livePercent)
    val liveAccBg = GabariteiTokens.accuracyBg(livePercent)

    val conclusionBg by animateColorAsState(
        targetValue = if (completed) GabariteiTokens.successBg() else GabariteiTokens.surfaceHigh(),
        label = "conclusion-bg"
    )
    val conclusionBorder by animateColorAsState(
        targetValue = if (completed) GabariteiTokens.successBorder() else MaterialTheme.colorScheme.outlineVariant,
        label = "conclusion-border"
    )

    val timerLabel = remember(timer?.seconds) {
        if (timer == null) null else {
            val s = timer.seconds
            "%02d:%02d:%02d".format(s / 3600, (s % 3600) / 60, s % 60)
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!saving) onClose() },
        sheetState = sheetState,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        dragHandle = {
            Box(
                Modifier.padding(top = 10.dp, bottom = 4.dp)
                    .size(width = 36.dp, height = 4.dp)
                    .background(MaterialTheme.colorScheme.outlineVariant, CircleShape)
            )
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.92f)
                .navigationBarsPadding()
                .imePadding()
        ) {
            // Fixed Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "Registrar estudo",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold
                        )
                        StatusPill(
                            text = if (timer == null) "Hoje" else "Cronometrado",
                            color = if (timer == null) MaterialTheme.colorScheme.primary else GabariteiTokens.success(),
                            backgroundColor = if (timer == null) GabariteiTokens.primarySoft() else GabariteiTokens.successBg()
                        )
                    }
                    Text(
                        if (timer != null) "Sessão cronometrada · $timerLabel" else "Registro manual · salve o tempo e o resultado",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Surface(
                    onClick = { if (!saving) onClose() },
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant
                ) {
                    Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) {
                        Icon(Icons.Outlined.Close, "Fechar", Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurface)
                    }
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            // Scrollable Cards
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // Card 1: Conteúdo estudado
                GabariteiCard(
                    accentColor = disciplineColor,
                    containerColor = GabariteiTokens.surfaceHigh(),
                    radius = 16.dp
                ) {
                    Text(
                        "Conteúdo estudado",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        DisciplineDot(disciplineColor, 9.dp)
                        Text(
                            discipline.name,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Text(
                        topic.name,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    if (timer == null) {
                        StudyDateField("Data do estudo", studyDate) { studyDate = it }
                    }
                }

                // Card 2: Formato e duração
                GabariteiCard(containerColor = GabariteiTokens.surfaceHigh(), radius = 16.dp, padding = PaddingValues(14.dp)) {
                    Text(
                        "Formato e duração",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    SegmentedTabs(
                        options = listOf("" to "Auto", "teoria" to "Teoria", "questoes" to "Questões", "revisao" to "Revisão"),
                        selected = category,
                        onSelect = {
                            category = it
                            if (it == "questoes" && !solvedQuestions) {
                                solvedQuestions = true
                                if (questions == "0") {
                                    questions = "20"
                                    correct = "16"
                                }
                            }
                        }
                    )
                    if (timer == null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            OutlinedTextField(
                                value = minutes,
                                onValueChange = { minutes = it.filter(Char::isDigit).take(4); validationMessage = null },
                                modifier = Modifier.width(104.dp),
                                label = { Text("Minutos") },
                                suffix = { Text("min", fontSize = 11.sp) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                            )
                            FlowRow(
                                modifier = Modifier.weight(1f),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf("15", "30", "45", "60", "90").forEach { preset ->
                                    val selectedPreset = minutes == preset
                                    Surface(
                                        onClick = { minutes = preset; validationMessage = null },
                                        shape = CircleShape,
                                        color = if (selectedPreset) GabariteiTokens.PrimaryAction else MaterialTheme.colorScheme.surfaceVariant,
                                        border = if (selectedPreset) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                    ) {
                                        Text(
                                            "${preset}m",
                                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = if (selectedPreset) Color.White else MaterialTheme.colorScheme.onSurface
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = GabariteiTokens.primarySoft(),
                            border = BorderStroke(1.dp, GabariteiTokens.primaryBorder())
                        ) {
                            Row(
                                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text("Tempo registrado pelo cronômetro", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(timerLabel.orEmpty(), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }

                // Card 3: Desempenho em questões
                GabariteiCard(containerColor = GabariteiTokens.surfaceHigh(), radius = 16.dp, padding = PaddingValues(14.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Resolvi questões?", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text("Opcional · atualiza suas métricas de acerto", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = GabariteiTokens.inputContainer(),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(Modifier.padding(3.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                listOf(true to "Sim", false to "Não").forEach { (flag, label) ->
                                    val active = solvedQuestions == flag
                                    Surface(
                                        onClick = {
                                            solvedQuestions = flag
                                            if (!flag) { questions = ""; correct = "" }
                                            validationMessage = null
                                        },
                                        shape = RoundedCornerShape(8.dp),
                                        color = if (active) GabariteiTokens.PrimaryAction else Color.Transparent
                                    ) {
                                        Text(
                                            label,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = if (active) Color.White else MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            }
                        }
                    }
                    AnimatedVisibility(visible = solvedQuestions) {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                OutlinedTextField(
                                    value = questions,
                                    onValueChange = { questions = it.filter(Char::isDigit).take(4); validationMessage = null },
                                    modifier = Modifier.weight(1f),
                                    label = { Text("Feitas") },
                                    placeholder = { Text("Ex.: 20") },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                                )
                                OutlinedTextField(
                                    value = correct,
                                    onValueChange = { correct = it.filter(Char::isDigit).take(4); validationMessage = null },
                                    modifier = Modifier.weight(1f),
                                    label = { Text("Acertos") },
                                    placeholder = { Text("Ex.: 16") },
                                    singleLine = true,
                                    isError = qInt > 0 && cInt > qInt,
                                    shape = RoundedCornerShape(12.dp),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                                )
                            }
                            if (livePercent != null) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = liveAccBg,
                                    border = BorderStroke(1.dp, liveAccColor.copy(alpha = 0.28f))
                                ) {
                                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text("Aproveitamento ao vivo", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            Text("${livePercent.roundToInt()}%", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = liveAccColor)
                                        }
                                        GabariteiProgressBar(
                                            progress = (livePercent / 100.0).toFloat(),
                                            color = liveAccColor,
                                            trackColor = liveAccColor.copy(alpha = 0.16f),
                                            height = 6.dp
                                        )
                                    }
                                }
                            } else if (qInt > 0 && cInt > qInt) {
                                Text(
                                    "Acertos não podem superar o total de questões feitas.",
                                    color = GabariteiTokens.error(),
                                    style = MaterialTheme.typography.labelSmall
                                )
                            }
                        }
                    }
                }

                // Card 4: PDF / Material (Retrátil)
                GabariteiCard(
                    containerColor = GabariteiTokens.surfaceHigh(),
                    radius = 16.dp,
                    padding = PaddingValues(14.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(role = Role.Button) { materialExpanded = !materialExpanded }
                            .padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Material estudado (PDF, livro ou impresso)", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (materialDraft.name.isNotBlank()) materialDraft.name else "Opcional · páginas, capítulo ou só o tempo",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Icon(
                            if (materialExpanded) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                            if (materialExpanded) "Recolher" else "Expandir",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    AnimatedVisibility(visible = materialExpanded) {
                        Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (recent.isNotEmpty()) {
                                Choice(
                                    "Continuar um material",
                                    "",
                                    listOf("" to "Escolher") + recent.map { it.name to it.name }
                                ) { name ->
                                    recent.firstOrNull { it.name == name }?.let { materialDraft = it.draft() }
                                }
                            }
                            OutlinedTextField(
                                value = materialDraft.name,
                                onValueChange = { materialDraft = materialDraft.copy(name = it.take(160)) },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Nome do material") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp)
                            )
                            val numeric = KeyboardOptions(keyboardType = KeyboardType.Number)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = materialDraft.first,
                                    onValueChange = { materialDraft = materialDraft.copy(first = it) },
                                    modifier = Modifier.weight(1f),
                                    label = { Text("Pág. inicial") },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    keyboardOptions = numeric
                                )
                                OutlinedTextField(
                                    value = materialDraft.last,
                                    onValueChange = { materialDraft = materialDraft.copy(last = it) },
                                    modifier = Modifier.weight(1f),
                                    label = { Text("Pág. final") },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    keyboardOptions = numeric
                                )
                            }
                            OutlinedTextField(
                                value = materialDraft.total,
                                onValueChange = { materialDraft = materialDraft.copy(total = it) },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Total de páginas (opcional)") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = numeric
                            )
                            OutlinedTextField(
                                value = materialDraft.section,
                                onValueChange = { materialDraft = materialDraft.copy(section = it.take(160)) },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Trecho ou capítulo estudado") },
                                placeholder = { Text("Ex.: Capítulo 3 (papel) ou vídeo até 18:30") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp)
                            )
                        }
                    }
                }

                // Card 5: Concluir tópico no edital
                GabariteiCard(
                    containerColor = conclusionBg,
                    borderColor = conclusionBorder,
                    radius = 16.dp,
                    padding = PaddingValues(14.dp)
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Concluir tópico no edital", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text("Marca como concluído e libera observações", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(
                            checked = completed,
                            onCheckedChange = { completed = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = GabariteiTokens.success()
                            )
                        )
                    }
                    AnimatedVisibility(visible = completed) {
                        OutlinedTextField(
                            value = studyNotes,
                            onValueChange = { studyNotes = it.take(2000) },
                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                            label = { Text("Observações do tópico (opcional)") },
                            placeholder = { Text("Pontos importantes, dúvidas ou o que revisar") },
                            minLines = 3,
                            maxLines = 6,
                            shape = RoundedCornerShape(12.dp)
                        )
                    }
                }

                validationMessage?.let { msg ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = GabariteiTokens.errorBg(),
                        border = BorderStroke(1.dp, GabariteiTokens.errorBorder())
                    ) {
                        Text(
                            msg,
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                            color = GabariteiTokens.error(),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }

            // Sticky Footer
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedButton(
                    enabled = !saving,
                    onClick = onClose,
                    modifier = Modifier.weight(1f).height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Text("Cancelar", fontWeight = FontWeight.SemiBold)
                }
                Button(
                    enabled = !saving,
                    onClick = {
                        val m = minutes.toLongOrNull()
                        val q = if (solvedQuestions) questions.toIntOrNull() else 0
                        val c = if (solvedQuestions) correct.toIntOrNull() else 0
                        if ((timer == null && (m == null || m !in 1..1440)) || q == null || c == null) {
                            validationMessage = "Informe de 1 a 1.440 minutos e quantidades válidas de questões."
                            return@Button
                        }
                        val input = StudyInput(timer?.seconds ?: ((m ?: 0) * 60), q, c)
                        val validation = StudyRules.error(input)
                        if (validation != null) {
                            validationMessage = validation
                            return@Button
                        }
                        val day = runCatching { LocalDate.parse(studyDate) }.getOrNull()
                        if (day == null || day.isAfter(LocalDate.now())) {
                            validationMessage = "Confira a data do estudo."
                            return@Button
                        }
                        val material = try {
                            materialDraft.parse()
                        } catch (e: IllegalArgumentException) {
                            validationMessage = e.message
                            return@Button
                        }
                        validationMessage = null
                        saving = true
                        vm.save(
                            plan, topic, input, completed, timer, id, category, day,
                            blockReference = blockReference,
                            material = material,
                            studyNotes = studyNotes,
                            failed = { saving = false; validationMessage = "Não foi possível salvar. Tente novamente." }
                        ) { onClose() }
                    },
                    modifier = Modifier.weight(1.7f).height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = GabariteiTokens.PrimaryAction,
                        contentColor = GabariteiTokens.OnPrimaryAction
                    )
                ) {
                    if (saving) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.White
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(if (saving) "Salvando…" else "Salvar registro", fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
