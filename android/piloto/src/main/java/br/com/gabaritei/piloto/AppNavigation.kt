package br.com.gabaritei.piloto

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun PrimaryNavigation(
    tab: Int,
    more: Boolean,
    onNavigate: (Int) -> Unit,
    onStudy: () -> Unit,
    onMore: () -> Unit
) {
    Column {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        NavigationBar(
            containerColor = MaterialTheme.colorScheme.surface,
            tonalElevation = 0.dp
        ) {
            listOf(0 to "Hoje", 8 to "Edital", -1 to "Estudar", 2 to "Materiais", -2 to "Mais").forEach { (id, label) ->
                val isSelected = if (id == -2) more || tab !in listOf(0, 2, 8) else id == tab
                NavigationBarItem(
                    selected = isSelected && id != -1,
                    onClick = {
                        when (id) {
                            -1 -> onStudy()
                            -2 -> onMore()
                            else -> onNavigate(id)
                        }
                    },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = MaterialTheme.colorScheme.primary,
                        selectedTextColor = MaterialTheme.colorScheme.primary,
                        indicatorColor = GabariteiTokens.primarySoft(),
                        unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant
                    ),
                    label = {
                        Text(
                            label,
                            fontSize = 10.sp,
                            lineHeight = 14.sp,
                            fontWeight = if (isSelected || id == -1) FontWeight.SemiBold else FontWeight.Medium
                        )
                    },
                    icon = {
                        when (id) {
                            0 -> Icon(Icons.Outlined.Home, null)
                            2 -> Icon(painterResource(R.drawable.book_outline), null)
                            -1 -> Surface(
                                modifier = Modifier.size(40.dp),
                                shape = RoundedCornerShape(14.dp),
                                color = GabariteiTokens.PrimaryAction,
                                shadowElevation = 4.dp
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Outlined.Add, null, Modifier.size(22.dp), tint = Color.White)
                                }
                            }
                            8 -> Icon(Icons.Outlined.DateRange, null)
                            else -> Icon(Icons.Outlined.Menu, null)
                        }
                    }
                )
            }
        }
    }
}

private data class MoreGridItem(
    val id: Int,
    val title: String,
    val subtitle: String,
    val tint: Color,
    val icon: @Composable () -> Unit,
    val onClick: () -> Unit
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MoreNavigationSheet(
    onClose: () -> Unit,
    onNavigate: (Int) -> Unit,
    onProfile: () -> Unit,
    onReminders: () -> Unit,
    onEssays: () -> Unit = {}
) {
    val primary = MaterialTheme.colorScheme.primary
    val success = GabariteiTokens.success()
    val warning = GabariteiTokens.warning()
    val items = listOf(
        MoreGridItem(5, "Planejamento", "Ciclo e agenda", primary, { Icon(Icons.Outlined.DateRange, null, tint = primary) }) { onClose(); onNavigate(5) },
        MoreGridItem(3, "Estatísticas", "Gráficos e acertos", success, { Icon(painterResource(R.drawable.stats_outline), null, tint = success) }) { onClose(); onNavigate(3) },
        MoreGridItem(4, "Histórico", "Sessões salvas", primary, { Icon(painterResource(R.drawable.history_outline), null, tint = primary) }) { onClose(); onNavigate(4) },
        MoreGridItem(7, "Revisões", "Fila programada", warning, { Icon(Icons.Outlined.Refresh, null, tint = warning) }) { onClose(); onNavigate(7) },
        MoreGridItem(1, "Planos", "Catálogo e troca", primary, { Icon(painterResource(R.drawable.book_outline), null, tint = primary) }) { onClose(); onNavigate(1) },
        MoreGridItem(9, "Redações", "Prática e IA", success, { Icon(Icons.Outlined.Edit, null, tint = success) }) { onClose(); onEssays() },
        MoreGridItem(-1, "Lembretes", "Avisos diários", warning, { Icon(Icons.Outlined.Notifications, null, tint = warning) }) { onClose(); onReminders() },
        MoreGridItem(-2, "Perfil", "Conta e tema", primary, { Icon(Icons.Outlined.AccountCircle, null, tint = primary) }) { onClose(); onProfile() }
    )

    ModalBottomSheet(
        onDismissRequest = onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Mais opções", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("Acesse todas as áreas do Gabaritei OS", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = onClose) {
                    Icon(Icons.Outlined.Close, "Fechar")
                }
            }

            items.chunked(2).forEach { rowItems ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    rowItems.forEach { item ->
                        Card(
                            onClick = item.onClick,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(16.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            colors = CardDefaults.cardColors(containerColor = GabariteiTokens.surfaceHigh())
                        ) {
                            Column(
                                Modifier.fillMaxWidth().padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = item.tint.copy(alpha = 0.12f)
                                ) {
                                    Box(Modifier.size(34.dp), contentAlignment = Alignment.Center) {
                                        item.icon()
                                    }
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(item.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(item.subtitle, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StudyActionsSheet(
    title: String,
    onClose: () -> Unit,
    onStart: () -> Unit,
    onOpenPdf: () -> Unit = {},
    onRecord: () -> Unit,
    onFree: () -> Unit,
    canStart: Boolean
) {
    ModalBottomSheet(
        onDismissRequest = onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("Vamos estudar?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = GabariteiTokens.inputContainer(),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DisciplineDot(MaterialTheme.colorScheme.primary, 8.dp)
                    Text(
                        title,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            // Primary action card: Iniciar cronômetro
            Surface(
                onClick = { if (canStart) { onClose(); onStart() } },
                enabled = canStart,
                shape = RoundedCornerShape(16.dp),
                color = if (canStart) GabariteiTokens.PrimaryAction else MaterialTheme.colorScheme.surfaceVariant
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(shape = CircleShape, color = Color.White.copy(alpha = 0.18f)) {
                        Box(Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                            Icon(Icons.Outlined.PlayArrow, null, tint = if (canStart) Color.White else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Iniciar estudo no cronômetro",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = if (canStart) Color.White else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            if (canStart) "Papel, livro impresso, aula ou questões · tempo salvo ao vivo" else "Finalize ou pause o cronômetro ativo",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (canStart) Color.White.copy(alpha = 0.85f) else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Icon(Icons.Outlined.KeyboardArrowRight, null, tint = if (canStart) Color.White else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            // Secondary action card: Ler PDF com cronômetro
            Card(
                onClick = { onClose(); onOpenPdf() },
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                colors = CardDefaults.cardColors(containerColor = GabariteiTokens.surfaceHigh())
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(shape = CircleShape, color = GabariteiTokens.primarySoft()) {
                        Box(Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                            Icon(painterResource(R.drawable.book_outline), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Ler PDF com cronômetro", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text("Abra um PDF do celular com timer integrado na tela", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Icon(Icons.Outlined.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            // Secondary action card: Registrar estudo
            Card(
                onClick = { onClose(); onRecord() },
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                colors = CardDefaults.cardColors(containerColor = GabariteiTokens.surfaceHigh())
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(shape = CircleShape, color = GabariteiTokens.primarySoft()) {
                        Box(Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                            Icon(Icons.Outlined.Edit, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Registrar estudo manual", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text("Lance duração, questões, livro/PDF e conclusão do tópico", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Icon(Icons.Outlined.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            // Tertiary action card: Estudo livre
            Card(
                onClick = { onClose(); onFree() },
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                colors = CardDefaults.cardColors(containerColor = GabariteiTokens.surfaceHigh())
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceVariant) {
                        Box(Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                            Icon(Icons.Outlined.Add, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Registrar estudo livre", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text("Estudo fora do edital ou material avulso", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Icon(Icons.Outlined.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
internal fun DashboardMetric(
    label: String,
    value: String,
    detail: String,
    ratio: Float?,
    modifier: Modifier,
    onClick: () -> Unit
) {
    Card(
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    label,
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Icon(Icons.Outlined.KeyboardArrowRight, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
            }
            Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            GabariteiProgressBar(
                progress = ratio ?: 0f,
                color = MaterialTheme.colorScheme.primary,
                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                height = 5.dp
            )
        }
    }
}
