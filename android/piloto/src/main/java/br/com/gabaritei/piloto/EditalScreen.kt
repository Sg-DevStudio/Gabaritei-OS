package br.com.gabaritei.piloto

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun EditalScreen(
    plan: Plan,
    progress: List<Progress>,
    state: LazyListState,
    modifier: Modifier = Modifier,
    onTopic: (Topic) -> Unit,
    onManage: () -> Unit
) {
    var search by rememberSaveable(plan.id) { mutableStateOf("") }
    var filter by rememberSaveable(plan.id) { mutableStateOf("all") }
    var collapsed by rememberSaveable(plan.id) { mutableStateOf(emptyList<String>()) }
    var help by remember { mutableStateOf(false) }

    val priorities = remember(plan) { TopicEmphasis.priorities(plan) }
    val completed = remember(plan, progress) { EditalOutline.completed(plan, progress) }
    val query = searchKey(search)
    val ratio = if (plan.topics.isEmpty()) 0f else completed.size.toFloat() / plan.topics.size
    val percentText = StatisticsModel.percent(if (plan.topics.isEmpty()) null else completed.size * 100.0 / plan.topics.size)
    val groups = plan.disciplines.map { d ->
        d to d.topics.filter { t ->
            (query.isEmpty() || searchKey(d.name).contains(query) || searchKey(t.name).contains(query)) &&
                (filter == "all" || if (filter == "done") t.id in completed else t.id !in completed)
        }
    }.filter { it.second.isNotEmpty() }

    LazyColumn(
        modifier.fillMaxSize(),
        state = state,
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
        // Coverage Hero Card
        item {
            GabariteiCard(
                containerColor = GabariteiTokens.surfaceHigh(),
                borderColor = GabariteiTokens.primaryBorder(),
                radius = 20.dp
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Cobertura do edital", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text(
                            plan.name.replace(Regex(""" \(.*?\)"""), ""),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Text(
                        percentText,
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                GabariteiProgressBar(
                    progress = ratio,
                    color = GabariteiTokens.PrimaryAction,
                    height = 8.dp
                )
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        "${completed.size} de ${plan.topics.size} tópicos concluídos",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        TextButton(onClick = onManage, contentPadding = PaddingValues(horizontal = 8.dp)) {
                            Text("Organizar", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        TextButton(onClick = { help = true }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                            Text("Ajuda", fontSize = 12.sp)
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }

        // Search
        item {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                leadingIcon = { Icon(Icons.Outlined.Search, null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                trailingIcon = {
                    if (search.isNotBlank()) {
                        IconButton(onClick = { search = "" }) { Icon(Icons.Outlined.Clear, "Limpar busca") }
                    }
                },
                placeholder = { Text("Buscar disciplina ou tópico") }
            )
            Spacer(Modifier.height(10.dp))
        }

        // Filter pills + collapse toggle
        item {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf("all" to "Todos", "pending" to "Pendentes", "done" to "Concluídos").forEach { (key, label) ->
                    val active = filter == key
                    Surface(
                        onClick = { filter = key },
                        shape = CircleShape,
                        color = if (active) GabariteiTokens.PrimaryAction else MaterialTheme.colorScheme.surface,
                        border = if (active) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Text(
                            label,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (active) Color.White else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
                TextButton(
                    onClick = { collapsed = if (collapsed.isEmpty()) plan.disciplines.map { it.id } else emptyList() },
                    contentPadding = PaddingValues(horizontal = 8.dp)
                ) {
                    Text(if (collapsed.isEmpty()) "Recolher" else "Expandir", fontSize = 12.sp)
                }
            }
            Spacer(Modifier.height(12.dp))
        }

        if (groups.isEmpty()) {
            item {
                GabariteiCard {
                    Text("Nenhum tópico encontrado.", fontWeight = FontWeight.SemiBold)
                    Text("Tente ajustar a busca ou limpar os filtros ativos.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    TextButton(onClick = { search = ""; filter = "all" }) { Text("Limpar filtros") }
                }
            }
        }

        groups.forEach { (d, topics) ->
            val expanded = d.id !in collapsed || query.isNotEmpty()
            val doneCount = d.topics.count { it.id in completed }

            item(key = "discipline:${d.id}") {
                val accent = GabariteiTokens.disciplineAccent(d.id.ifBlank { d.name })
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(
                        topStart = 18.dp,
                        topEnd = 18.dp,
                        bottomStart = if (expanded) 0.dp else 18.dp,
                        bottomEnd = if (expanded) 0.dp else 18.dp
                    ),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { collapsed = if (d.id in collapsed) collapsed - d.id else collapsed + d.id }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        DisciplineDot(accent, 10.dp)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                d.name,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                "$doneCount de ${d.topics.size} concluídos${if (d.archived) " · Arquivada na rotina" else ""}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        StatusPill(
                            text = "${if (d.topics.isEmpty()) 0 else (doneCount * 100 / d.topics.size)}%",
                            color = accent,
                            backgroundColor = accent.copy(alpha = 0.12f)
                        )
                        Icon(
                            if (expanded) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                            if (expanded) "Recolher" else "Expandir",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (expanded) items(topics, key = { "topic:${it.id}" }) { t ->
                val isDone = t.id in completed
                val isPriority = t.id in priorities
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = if (t == topics.last()) RoundedCornerShape(bottomStart = 18.dp, bottomEnd = 18.dp) else RoundedCornerShape(0.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(onClickLabel = "Consultar tópico") { onTopic(t) }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Surface(
                            modifier = Modifier.size(26.dp),
                            shape = CircleShape,
                            color = if (isDone) GabariteiTokens.successBg() else MaterialTheme.colorScheme.surfaceVariant,
                            border = if (isDone) BorderStroke(1.dp, GabariteiTokens.successBorder()) else null
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                if (isDone) {
                                    Icon(Icons.Outlined.Check, null, Modifier.size(16.dp), tint = GabariteiTokens.success())
                                } else {
                                    Text(
                                        (d.topics.indexOf(t) + 1).toString(),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(t.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    if (t.note == "Arquivado na rotina") t.note else if (isDone) "Concluído" else "Pendente",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (isDone) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (isPriority) {
                                    StatusPill(
                                        text = "Prioridade",
                                        color = GabariteiTokens.warning(),
                                        backgroundColor = GabariteiTokens.warningBg()
                                    )
                                }
                            }
                        }
                        Icon(Icons.Outlined.KeyboardArrowRight, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item(key = "space:${d.id}") { Spacer(Modifier.height(12.dp)) }
        }
    }

    if (help) {
        AlertDialog(
            containerColor = MaterialTheme.colorScheme.surface,
            onDismissRequest = { help = false },
            title = { Text("Como usar?") },
            text = { Text("Toque em um tópico para estudar ou abrir suas questões. O selo Prioridade indica ênfase pedagógica do plano, não frequência comprovada em provas. Todos os demais tópicos seguem no edital.") },
            confirmButton = { TextButton(onClick = { help = false }) { Text("Entendi") } }
        )
    }
}
