package br.com.gabaritei.piloto

import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import org.json.JSONArray
import java.time.LocalDate
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import kotlin.math.roundToInt
import java.util.UUID

@Composable fun DisciplineManager(plan:Plan,raw:String,vm:PilotViewModel){
    var search by rememberSaveable{mutableStateOf("")};var archived by rememberSaveable{mutableStateOf(false)}
    var form by remember{mutableStateOf<JSONObject?>(null)};var confirmation by remember{mutableStateOf<JSONObject?>(null)}
    var order by remember(plan){mutableStateOf(plan.disciplines.map{it.id})}
    val threshold=with(LocalDensity.current){64.dp.toPx()}
    fun move(id:String,delta:Int){val rows=order.toMutableList();val from=rows.indexOf(id);val to=(from+delta).coerceIn(0,rows.lastIndex);if(from>=0&&from!=to){java.util.Collections.swap(rows,from,to);order=rows}}
    fun saveOrder(){vm.edit(plan,JSONObject().put("action","order").put("ids",JSONArray(order)))}
    Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
        Row(verticalAlignment=Alignment.CenterVertically){Text("Disciplinas",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);TextButton(onClick={form=JSONObject().put("action","add-discipline").put("disciplineId","android-disc-${UUID.randomUUID()}").put("newTopicId","android-top-${UUID.randomUUID()}")}){Text("Adicionar")}}
        OutlinedTextField(search,{search=it},Modifier.fillMaxWidth(),label={Text("Buscar disciplina")},singleLine=true)
        Row(verticalAlignment=Alignment.CenterVertically){Checkbox(archived,{archived=it});Text("Mostrar arquivadas",style=MaterialTheme.typography.bodySmall)}
        if(search.isBlank())Text("Segure a alça para mover ou use as setas.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        order.mapNotNull{id->plan.disciplines.find{it.id==id}}.filter{(archived||!it.archived)&&searchKey(it.name).contains(searchKey(search))}.forEach{d->
            var expanded by rememberSaveable(d.id){mutableStateOf(false)}
            Block{
                Row(verticalAlignment=Alignment.CenterVertically){
                    Icon(Icons.Outlined.Menu,"Segure para mover ${d.name}",Modifier.size(48.dp).pointerInput(d.id){var amount=0f;detectDragGesturesAfterLongPress(onDragStart={amount=0f},onDragEnd={saveOrder()},onDragCancel={order=plan.disciplines.map{it.id}},onDrag={change,drag->change.consume();amount+=drag.y;if(kotlin.math.abs(amount)>threshold){move(d.id,if(amount>0)1 else -1);amount=0f}})}.padding(12.dp))
                    Spacer(Modifier.width(10.dp));Column(Modifier.weight(1f)){Text(d.name,fontSize=14.sp,lineHeight=20.sp,fontWeight=FontWeight.SemiBold);Text("${d.topics.size} tópicos${if(d.archived)" · Arquivada" else if(d.paused)" · Pausada" else ""}",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)}
                    IconButton(onClick={expanded=!expanded}){Icon(if(expanded)Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,"Opções de ${d.name}")}
                }
                if(expanded){
                    Row{IconButton(onClick={move(d.id,-1);saveOrder()},enabled=order.firstOrNull()!=d.id){Icon(Icons.Outlined.KeyboardArrowUp,"Mover ${d.name} para cima")};IconButton(onClick={move(d.id,1);saveOrder()},enabled=order.lastOrNull()!=d.id){Icon(Icons.Outlined.KeyboardArrowDown,"Mover ${d.name} para baixo")};TextButton(onClick={form=JSONObject().put("action","discipline").put("disciplineId",d.id).put("name",d.name).put("beforeName",d.name).put("color",d.color)}){Text("Editar")}}
                    Row{TextButton(onClick={vm.edit(plan,JSONObject().put("action","discipline").put("disciplineId",d.id).put("paused",!d.paused))}){Text(if(d.paused)"Retomar" else "Pausar")};TextButton(onClick={confirmation=JSONObject().put("action","discipline").put("disciplineId",d.id).put("archived",!d.archived)}){Text(if(d.archived)"Restaurar" else "Arquivar")}}
                    HorizontalDivider()
                    val source=runCatching{JSONObject(raw).array("planos").objects().find{it.optString("id")==plan.id}?.array("disciplinas")?.objects()?.find{it.optString("id")==d.id}?.array("topicos")?.objects()}.getOrNull()
                    val topics=source?:d.topics.map{JSONObject().put("id",it.id).put("nome",it.name)}
                    topics.forEach{t->Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(t.optString("nome"),fontSize=12.sp,lineHeight=17.sp);if(t.optBoolean("androidArquivado"))Text("Arquivado",style=MaterialTheme.typography.labelSmall)};IconButton(onClick={form=JSONObject().put("action","topic").put("disciplineId",d.id).put("topicId",t.getString("id")).put("name",t.optString("nome")).put("beforeName",t.optString("nome"))}){Icon(Icons.Outlined.Edit,"Editar tópico ${t.optString("nome")}",Modifier.size(18.dp))};IconButton(onClick={confirmation=JSONObject().put("action","topic").put("disciplineId",d.id).put("topicId",t.getString("id")).put("archived",!t.optBoolean("androidArquivado"))}){Icon(if(t.optBoolean("androidArquivado"))Icons.Outlined.Refresh else Icons.Outlined.Delete,if(t.optBoolean("androidArquivado"))"Restaurar tópico" else "Arquivar tópico",Modifier.size(18.dp))}}}
                    TextButton(onClick={form=JSONObject().put("action","topic").put("disciplineId",d.id).put("topicId","android-top-${UUID.randomUUID()}").put("new",true)}){Text("Adicionar tópico")}
                }
            }
        }
    }
    form?.let{payload->var value by remember(payload){mutableStateOf(payload.optString("name"))};var color by remember(payload){mutableStateOf(payload.optString("color","#3B82F6"))};var message by remember{mutableStateOf<String?>(null)};var saving by remember{mutableStateOf(false)}
        AlertDialog(containerColor=MaterialTheme.colorScheme.surface,onDismissRequest={if(!saving)form=null},title={Text(if(payload.optString("action")=="topic")"Editar tópico" else "Disciplina")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){OutlinedTextField(value,{value=it},label={Text("Nome")},modifier=Modifier.fillMaxWidth(),isError=value.isBlank());if(payload.optString("action")!="topic")Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){listOf("#3B82F6","#14B8A6","#A855F7","#F59E0B").forEachIndexed{i,c->FilterChip(selected=color==c,onClick={color=c},label={Text(listOf("Azul","Verde","Roxo","Ouro")[i],fontSize=10.sp)})}};message?.let{Text(it,color=MaterialTheme.colorScheme.error)} }},confirmButton={TextButton(enabled=value.isNotBlank()&&!saving,onClick={saving=true;payload.put("name",value.trim());if(payload.optString("action")!="topic")payload.put("color",color);vm.edit(plan,payload){err->saving=false;if(err==null)form=null else message=err}}){Text("Salvar")}},dismissButton={TextButton(enabled=!saving,onClick={form=null}){Text("Cancelar")}})
    }
    confirmation?.let{p->AlertDialog(onDismissRequest={confirmation=null},title={Text(if(p.optBoolean("archived"))"Arquivar na sua rotina?" else "Restaurar?")},text={Text("O histórico de estudos será preservado. Você pode restaurar o conteúdo depois. O edital original do catálogo não será alterado.")},confirmButton={TextButton(onClick={vm.edit(plan,p);confirmation=null}){Text("Confirmar")}},dismissButton={TextButton(onClick={confirmation=null}){Text("Cancelar")}})}
}

@Composable internal fun FreeStudyDialog(vm:PilotViewModel,initialMaterial:MaterialDraft=MaterialDraft(),recent:List<MaterialProgress> = emptyList(),onClose:()->Unit){
    val id=remember{UUID.randomUUID().toString()};var title by rememberSaveable{mutableStateOf("")};var minutes by rememberSaveable{mutableStateOf("")};var q by rememberSaveable{mutableStateOf("0")};var c by rememberSaveable{mutableStateOf("0")};var date by rememberSaveable{mutableStateOf(LocalDate.now().toString())};var type by rememberSaveable{mutableStateOf("teoria")};var error by remember{mutableStateOf<String?>(null)};var saving by remember{mutableStateOf(false)}
    var materialDraft by rememberSaveable(stateSaver=MaterialDraft.saver){mutableStateOf(initialMaterial)}
    AlertDialog(containerColor=MaterialTheme.colorScheme.surface,onDismissRequest={if(!saving)onClose()},title={Text("Estudo livre")},text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text("Fica separado das estatísticas do concurso.",style=MaterialTheme.typography.bodySmall)
        OutlinedTextField(title,{title=it},label={Text("O que você estudou?")});StudyDateField("Data",date){date=it}
        Row(horizontalArrangement=Arrangement.spacedBy(5.dp)){listOf("teoria" to "Teoria","questoes" to "Questões","revisao" to "Revisão").forEach{(key,label)->FilterChip(type==key,{type=key},label={Text(label,fontSize=11.sp)})}}
        OutlinedTextField(minutes,{minutes=it},label={Text("Minutos estudados")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number))
        OutlinedTextField(q,{q=it},label={Text("Questões")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number));OutlinedTextField(c,{c=it},label={Text("Acertos")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number))
        StudyMaterialFields(materialDraft,recent){materialDraft=it}
        error?.let{Text(it,color=MaterialTheme.colorScheme.error)}
    }},confirmButton={TextButton(enabled=!saving,onClick={val day=runCatching{LocalDate.parse(date)}.getOrNull();val input=StudyInput((minutes.toLongOrNull()?:0)*60,q.toIntOrNull()?:-1,c.toIntOrNull()?:-1);val bad=StudyRules.error(input)
        if(day==null||day.isAfter(LocalDate.now())||title.isBlank()||bad!=null)error=bad?:"Confira o nome e a data." else {
            val material=try{materialDraft.parse()}catch(e:IllegalArgumentException){error=e.message;return@TextButton}
            saving=true;vm.saveFree(title,input,type,day,id,material){err->saving=false;if(err==null)onClose()else error=err}
        }
    }){Text(if(saving)"Salvando…" else "Salvar estudo")}},dismissButton={TextButton(enabled=!saving,onClick=onClose){Text("Cancelar")}})
}

@Composable
fun PlanningScreen(
    plan: Plan,
    raw: String,
    vm: PilotViewModel,
    onRecord: (Topic, String) -> Unit,
    onStart: (Topic, String) -> Unit
) {
    var date by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var duration by remember { mutableStateOf<JSONObject?>(null) }
    val blocks = DailyStudyPlan.agenda(raw, plan, LocalDate.parse(date))
    val cycle = DailyStudyPlan.cycle(raw, plan)
    var mode by rememberSaveable(plan.id) { mutableStateOf(if (cycle.isNotEmpty()) "cycle" else "agenda") }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SegmentedTabs(
            options = listOf("cycle" to "Ciclo de estudos", "agenda" to "Agenda do dia"),
            selected = mode,
            onSelect = { mode = it }
        )

        if (mode == "cycle") {
            if (cycle.isEmpty()) {
                GabariteiCard {
                    Text("Nenhum ciclo ativo neste plano", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Text(
                        "Você pode estudar pela aba Agenda do dia ou escolher qualquer tópico na tela Hoje.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                val round = runCatching { DailyStudyPlan.metadata(JSONObject(raw), plan.id).obj("ciclo").optInt("volta", 1) }.getOrDefault(1)
                val totalMin = cycle.sumOf { it.minutes }.coerceAtLeast(1.0)
                val studiedMin = cycle.sumOf { it.studied.coerceAtMost(it.minutes) }
                val cycleRatio = (studiedMin / totalMin).toFloat().coerceIn(0f, 1f)
                val currentBlock = cycle.firstOrNull { !it.done }

                GabariteiCard(
                    containerColor = GabariteiTokens.surfaceHigh(),
                    borderColor = GabariteiTokens.primaryBorder(),
                    radius = 20.dp
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Ciclo · volta $round", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text(
                                "${StudyMetrics.time(studiedMin)} de ${StudyMetrics.time(totalMin)} concluídos",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(
                            "${(cycleRatio * 100).roundToInt()}%",
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    GabariteiProgressBar(progress = cycleRatio, color = GabariteiTokens.PrimaryAction, height = 8.dp)
                }

                Text(
                    "Sequência dos estudos",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface
                )

                cycle.forEach { b ->
                    val accent = GabariteiTokens.disciplineAccent(b.discipline.id.ifBlank { b.discipline.name })
                    val isNow = currentBlock?.id == b.id
                    val blockRatio = if (b.minutes <= 0) 0f else (b.studied / b.minutes).toFloat().coerceIn(0f, 1f)

                    GabariteiCard(
                        accentColor = accent,
                        containerColor = if (isNow) GabariteiTokens.surfaceHigh() else MaterialTheme.colorScheme.surface,
                        borderColor = if (isNow) GabariteiTokens.primaryBorder() else MaterialTheme.colorScheme.outlineVariant,
                        radius = 16.dp
                    ) {
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        b.discipline.name,
                                        modifier = Modifier.weight(1f, fill = false),
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (isNow) {
                                        StatusPill("Agora", color = MaterialTheme.colorScheme.primary, backgroundColor = GabariteiTokens.primarySoft())
                                    } else if (b.done) {
                                        StatusPill("Concluído", color = GabariteiTokens.success(), backgroundColor = GabariteiTokens.successBg())
                                    }
                                }
                                Text(
                                    b.topic.name,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(
                                        "${b.studied.toInt()} / ${b.minutes.toInt()} min",
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (b.done) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    Box(Modifier.weight(1f)) {
                                        GabariteiProgressBar(
                                            progress = blockRatio,
                                            color = if (b.done) GabariteiTokens.success() else accent,
                                            height = 5.dp
                                        )
                                    }
                                }
                            }
                            if (!b.done) {
                                Surface(
                                    onClick = { onStart(b.topic, b.reference) },
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (isNow) GabariteiTokens.PrimaryAction else GabariteiTokens.primarySoft()
                                ) {
                                    Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                                        Icon(
                                            Icons.Outlined.PlayArrow,
                                            "Estudar ${b.discipline.name}",
                                            tint = if (isNow) Color.White else MaterialTheme.colorScheme.primary
                                        )
                                    }
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (!b.done) {
                                TextButton(
                                    onClick = { onRecord(b.topic, b.reference) },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text("Registrar", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                            TextButton(
                                onClick = { duration = JSONObject().put("id", b.id).put("cycleBlock", true).put("duracaoMin", b.minutes.toInt()) },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text("Ajustar etapa", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        } else {
            // Agenda do dia
            GabariteiCard(padding = PaddingValues(horizontal = 10.dp, vertical = 8.dp), radius = 16.dp) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { date = LocalDate.parse(date).minusDays(1).toString() }) {
                        Icon(Icons.Outlined.KeyboardArrowLeft, "Dia anterior")
                    }
                    Text(
                        LocalDate.parse(date).format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy")),
                        modifier = Modifier.weight(1f),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    IconButton(onClick = { date = LocalDate.parse(date).plusDays(1).toString() }) {
                        Icon(Icons.Outlined.KeyboardArrowRight, "Próximo dia")
                    }
                    TextButton(onClick = { date = LocalDate.now().toString() }) {
                        Text("Hoje", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            if (blocks.isEmpty()) {
                GabariteiCard {
                    Text("Nenhum bloco programado neste dia.", fontWeight = FontWeight.SemiBold)
                    Text("Escolha um tópico para estudar no seu ritmo ou volte ao Ciclo.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            blocks.forEach { b ->
                val accent = GabariteiTokens.disciplineAccent(b.discipline.id.ifBlank { b.discipline.name })
                val blockRatio = if (b.minutes <= 0) 0f else (b.studied / b.minutes).toFloat().coerceIn(0f, 1f)
                GabariteiCard(accentColor = accent, radius = 16.dp) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(
                                b.discipline.name,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(b.topic.name, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(
                                "${b.studied.toInt()} / ${b.minutes.toInt()} min${if (b.done) " · Concluído" else if (b.studied > 0) " · faltam ${b.remainingMinutes} min" else ""}",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (b.done) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        if (!b.done) {
                            Surface(
                                onClick = { onStart(b.topic, b.reference) },
                                shape = RoundedCornerShape(12.dp),
                                color = GabariteiTokens.PrimaryAction
                            ) {
                                Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                                    Icon(Icons.Outlined.PlayArrow, "Estudar", tint = Color.White)
                                }
                            }
                        }
                    }
                    GabariteiProgressBar(progress = blockRatio, color = if (b.done) GabariteiTokens.success() else accent, height = 5.dp)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        TextButton(onClick = { onRecord(b.topic, b.reference) }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                            Text("Registrar", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        if (!b.done) {
                            TextButton(
                                onClick = { duration = JSONObject().put("id", b.id).put("duracaoMin", b.minutes.toInt()) },
                                contentPadding = PaddingValues(horizontal = 8.dp)
                            ) {
                                Text("Ajustar tempo", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
    }

    duration?.let { b ->
        var value by remember { mutableStateOf(b.optInt("duracaoMin").toString()) }
        var error by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            containerColor = MaterialTheme.colorScheme.surface,
            onDismissRequest = { duration = null },
            title = { Text("Tempo deste bloco") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.filter(Char::isDigit).take(4); error = null },
                        label = { Text("Minutos") },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                    )
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val m = value.toIntOrNull()
                    if (m == null || m !in 1..720) error = "Use de 1 a 720 minutos."
                    else vm.edit(
                        plan,
                        JSONObject()
                            .put("action", if (b.optBoolean("cycleBlock")) "cycle-block" else "agenda")
                            .put("blockId", b.getString("id"))
                            .put("minutes", m)
                    ) { err -> if (err == null) duration = null else error = err }
                }) { Text("Salvar", fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = { TextButton(onClick = { duration = null }) { Text("Cancelar") } }
        )
    }
}

@Composable
fun WeeklyGoals(activities: List<StudyActivity>) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val preferences = remember { context.getSharedPreferences("native_goals", 0) }
    var minutes by rememberSaveable { mutableIntStateOf(preferences.getInt("minutes", 600)) }
    var questions by rememberSaveable { mutableIntStateOf(preferences.getInt("questions", 100)) }
    var edit by remember { mutableStateOf(false) }

    val start = LocalDate.now().with(java.time.DayOfWeek.MONDAY)
    val rows = activities.filter { !it.date.isBefore(start) && !it.date.isAfter(LocalDate.now()) }
    val m = rows.sumOf { it.minutes }
    val q = rows.sumOf { it.questions }
    val timeRatio = (m / minutes.coerceAtLeast(1)).toFloat().coerceIn(0f, 1f)
    val questionRatio = (q.toFloat() / questions.coerceAtLeast(1)).coerceIn(0f, 1f)

    GabariteiCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Metas da semana", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            IconButton(onClick = { edit = true }, modifier = Modifier.size(34.dp)) {
                Icon(Icons.Outlined.Settings, "Editar metas semanais", Modifier.size(19.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        // Horas da semana
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Horas da semana", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    "${StudyMetrics.time(m)} / ${StudyMetrics.time(minutes.toDouble())} (${(timeRatio * 100).roundToInt()}%)",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            GabariteiProgressBar(progress = timeRatio, color = GabariteiTokens.PrimaryAction, height = 7.dp)
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f))

        // Questões da semana
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Questões da semana", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    "$q / $questions (${(questionRatio * 100).roundToInt()}%)",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            GabariteiProgressBar(progress = questionRatio, color = GabariteiTokens.success(), height = 7.dp)
        }
    }

    if (edit) {
        var h by remember { mutableStateOf((minutes / 60).toString()) }
        var count by remember { mutableStateOf(questions.toString()) }
        var error by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            containerColor = MaterialTheme.colorScheme.surface,
            onDismissRequest = { edit = false },
            title = { Text("Metas semanais do app") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(h, { h = it.filter(Char::isDigit).take(3) }, label = { Text("Horas por semana") }, singleLine = true, shape = RoundedCornerShape(12.dp), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                    OutlinedTextField(count, { count = it.filter(Char::isDigit).take(5) }, label = { Text("Questões por semana") }, singleLine = true, shape = RoundedCornerShape(12.dp), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                    Text("Preferência deste aparelho; não altera sua agenda.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val hours = h.toIntOrNull(); val n = count.toIntOrNull()
                    if (hours == null || hours !in 1..168 || n == null || n !in 1..10000) error = "Confira as quantidades."
                    else {
                        minutes = hours * 60; questions = n
                        preferences.edit().putInt("minutes", minutes).putInt("questions", questions).apply()
                        edit = false
                    }
                }) { Text("Salvar", fontWeight = FontWeight.SemiBold) }
            },
            dismissButton = { TextButton(onClick = { edit = false }) { Text("Cancelar") } }
        )
    }
}
