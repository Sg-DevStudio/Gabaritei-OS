package br.com.gabaritei.piloto

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

internal fun timerTime(seconds: Long) = "%02d:%02d:%02d".format(seconds / 3600, (seconds % 3600) / 60, seconds % 60)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TimerScreen(
    t: Timer,
    topic: String,
    discipline: String,
    elapsedNow: () -> Long,
    noticeAllowed: Boolean,
    alerts: Boolean,
    precise: Boolean,
    onBack: () -> Unit,
    onPause: () -> Unit,
    onFinish: () -> Unit,
    onDiscard: () -> Unit,
    onNotifications: () -> Unit,
    onPrecision: () -> Unit,
    snackbar: SnackbarHostState,
    syncFeedback: @Composable () -> Unit = {}
) {
    var elapsed by remember(t) { mutableLongStateOf(elapsedNow()) }
    LaunchedEffect(t) { while (true) { elapsed = elapsedNow(); delay(1000) } }
    BackHandler(onBack = onBack)

    val paused = t.startedElapsed == null
    val reached = t.goalSeconds > 0 && elapsed >= t.goalSeconds
    val progress = if (t.goalSeconds <= 0) 0f else (elapsed.toFloat() / t.goalSeconds).coerceIn(0f, 1f)
    val accent = GabariteiTokens.disciplineAccent(discipline.ifBlank { topic })

    val statusText = when {
        reached -> "Meta atingida"
        paused -> "Estudo pausado"
        else -> "Focando agora"
    }
    val statusColor = when {
        reached -> GabariteiTokens.success()
        paused -> GabariteiTokens.warning()
        else -> MaterialTheme.colorScheme.primary
    }
    val statusBg = when {
        reached -> GabariteiTokens.successBg()
        paused -> GabariteiTokens.warningBg()
        else -> GabariteiTokens.primarySoft()
    }
    val statusBorder = when {
        reached -> GabariteiTokens.successBorder()
        paused -> GabariteiTokens.warningBorder()
        else -> GabariteiTokens.primaryBorder()
    }
    val ringColor = when {
        reached -> GabariteiTokens.success()
        paused -> GabariteiTokens.warning()
        else -> GabariteiTokens.PrimaryAction
    }
    val trackColor = MaterialTheme.colorScheme.surfaceVariant

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            Column {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    title = { Text("Cronômetro", fontWeight = FontWeight.Bold, fontSize = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Voltar à tela inicial")
                        }
                    },
                    actions = { syncFeedback() }
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            // Dynamic status pill
            StatusPill(
                text = statusText,
                color = statusColor,
                backgroundColor = statusBg,
                borderColor = statusBorder,
                dotColor = statusColor
            )

            // Discipline + topic identity
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (discipline.isNotBlank()) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        DisciplineDot(accent, 9.dp)
                        Text(
                            discipline,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                Text(
                    topic.ifBlank { "Seu estudo está salvo neste aparelho" },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center
                )
                Text(
                    "Papel, livro, aula ou questões · seu tempo conta igual no progresso",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.85f),
                    textAlign = TextAlign.Center
                )
            }

            // Focus ring
            Surface(
                shape = CircleShape,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Box(Modifier.size(252.dp).padding(12.dp), contentAlignment = Alignment.Center) {
                    Canvas(Modifier.fillMaxSize()) {
                        val strokePx = 11.dp.toPx()
                        val inset = strokePx / 2f
                        val arcSize = Size(size.width - strokePx, size.height - strokePx)
                        drawArc(
                            color = trackColor,
                            startAngle = -90f,
                            sweepAngle = 360f,
                            useCenter = false,
                            topLeft = Offset(inset, inset),
                            size = arcSize,
                            style = Stroke(width = strokePx, cap = StrokeCap.Round)
                        )
                        val sweep = if (t.goalSeconds <= 0) 360f * ((elapsed % 3600L) / 3600f) else 360f * progress
                        if (sweep > 0f) {
                            drawArc(
                                color = ringColor,
                                startAngle = -90f,
                                sweepAngle = sweep.coerceAtLeast(3f),
                                useCenter = false,
                                topLeft = Offset(inset, inset),
                                size = arcSize,
                                style = Stroke(width = strokePx, cap = StrokeCap.Round)
                            )
                        }
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            "Tempo estudado",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            timerTime(elapsed),
                            style = MaterialTheme.typography.displaySmall.copy(
                                fontSize = 38.sp,
                                lineHeight = 44.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = (-0.5).sp
                            ),
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            when {
                                t.goalSeconds <= 0 -> "Tempo livre"
                                reached -> "Meta de ${t.goalSeconds / 60} min concluída"
                                else -> "Faltam ${timerTime((t.goalSeconds - elapsed).coerceAtLeast(0))}"
                            },
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = if (reached) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (reached) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = GabariteiTokens.successBg(),
                    border = BorderStroke(1.dp, GabariteiTokens.successBorder())
                ) {
                    Text(
                        "Meta do bloco concluída. Você pode continuar focado ou concluir para abrir o registro preenchido.",
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center
                    )
                }
            }

            // Primary controls
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilledTonalButton(
                    onClick = onPause,
                    modifier = Modifier.weight(1f).height(52.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = MaterialTheme.colorScheme.surfaceVariant,
                        contentColor = MaterialTheme.colorScheme.onSurface
                    )
                ) {
                    Text(if (paused) "Retomar" else "Pausar", fontWeight = FontWeight.SemiBold)
                }
                Button(
                    onClick = onFinish,
                    modifier = Modifier.weight(1.35f).height(52.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = GabariteiTokens.PrimaryAction,
                        contentColor = GabariteiTokens.OnPrimaryAction
                    )
                ) {
                    Icon(Icons.Outlined.Check, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Concluir", fontWeight = FontWeight.SemiBold)
                }
            }

            if (!noticeAllowed || !alerts) {
                GabariteiCard(
                    containerColor = GabariteiTokens.warningBg(),
                    borderColor = GabariteiTokens.warningBorder(),
                    radius = 16.dp,
                    padding = PaddingValues(14.dp)
                ) {
                    Text(
                        if (!noticeAllowed) "Notificações desativadas" else "Aviso da meta desativado",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "Ative para acompanhar o tempo fora do app e receber o aviso ao atingir a meta.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    TextButton(onClick = onNotifications, contentPadding = PaddingValues(horizontal = 4.dp)) {
                        Text("Ativar notificações", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            if (noticeAllowed && alerts && t.goalSeconds > 0 && !precise) {
                GabariteiCard(
                    containerColor = MaterialTheme.colorScheme.surface,
                    radius = 16.dp,
                    padding = PaddingValues(14.dp)
                ) {
                    Text(
                        "Permita alarmes precisos para receber o aviso no horário exato, inclusive com a tela bloqueada.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    TextButton(onClick = onPrecision, contentPadding = PaddingValues(horizontal = 4.dp)) {
                        Text("Permitir aviso preciso", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            TextButton(onClick = onDiscard) {
                Text("Descartar cronômetro", color = GabariteiTokens.error(), fontWeight = FontWeight.Medium)
            }
            Text(
                "Voltar à tela inicial mantém seu estudo em andamento em segundo plano.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )
        }
    }
}
