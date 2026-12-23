package br.com.gabaritei.piloto

import android.Manifest
import android.app.AlarmManager
import android.provider.Settings as SystemSettings
import android.os.Build
import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.LocalDate
import java.util.Locale
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

class MainActivity : ComponentActivity() {
    private var openTimerSession by mutableStateOf<String?>(null)
    override fun onNewIntent(intent:Intent){super.onNewIntent(intent);setIntent(intent);openTimerSession=intent.getStringExtra("timer_session")}

    override fun onResume(){super.onResume();DailyReminders.schedule(this)}
    override fun onWindowFocusChanged(hasFocus:Boolean){
        super.onWindowFocusChanged(hasFocus)
        if(hasFocus&&getSharedPreferences("native_display",MODE_PRIVATE).getBoolean("fullscreen",true)){
            WindowCompat.getInsetsController(window,window.decorView).apply{
                systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState); enableEdgeToEdge();openTimerSession=intent.getStringExtra("timer_session")
        TimerNotices.createChannel(this)
        val preferences=getSharedPreferences("native_display",MODE_PRIVATE)
        setContent {
            var mode by rememberSaveable{mutableStateOf(preferences.getString("theme","system")?:"system")}
            var fullscreen by rememberSaveable{mutableStateOf(preferences.getBoolean("fullscreen",true))}
            LaunchedEffect(fullscreen){val bars=WindowCompat.getInsetsController(window,window.decorView);bars.systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE;if(fullscreen)bars.hide(WindowInsetsCompat.Type.systemBars())else bars.show(WindowInsetsCompat.Type.systemBars())}
            GabariteiTheme(mode) {
                PilotApp(openTimerSession=openTimerSession,onTimerRequestHandled={openTimerSession=null},theme=mode,onTheme={mode=it;preferences.edit().putString("theme",it).apply()},fullscreen=fullscreen,onFullscreen={fullscreen=it;preferences.edit().putBoolean("fullscreen",it).apply()},onOpen={ url ->
                    if(StudyRules.safeLink(url))try { GranLinks.open(this,url,preferences.getBoolean("prefer_gran_app",true)) }
                    catch (_:ActivityNotFoundException){Toast.makeText(this,"Nenhum aplicativo disponível para abrir este link.",Toast.LENGTH_LONG).show()}
                })
            }
        }
    }
}
private fun duration(seconds:Long):String = "%02d:%02d:%02d".format(seconds/3600,(seconds%3600)/60,seconds%60)
@Composable internal fun Block(content:@Composable ColumnScope.()->Unit) {
    Card(Modifier.fillMaxWidth(),shape=RoundedCornerShape(18.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.surface)) {
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),content=content)
    }
}
@Composable internal fun ExpandableTitle(text:String,expanded:Boolean,onClick:()->Unit){
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).clickable(role=androidx.compose.ui.semantics.Role.Button,onClick=onClick).padding(horizontal=4.dp,vertical=8.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){
        Text(text,Modifier.weight(1f),color=MaterialTheme.colorScheme.onSurface,fontSize=14.sp,lineHeight=20.sp,fontWeight=FontWeight.SemiBold)
        Icon(if(expanded)Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,if(expanded)"Recolher"else"Expandir",Modifier.size(22.dp))
    }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun PilotApp(vm:PilotViewModel=viewModel(),theme:String="system",onTheme:(String)->Unit={},fullscreen:Boolean=true,onFullscreen:(Boolean)->Unit={},onOpen:(String)->Unit,openTimerSession:String?=null,onTimerRequestHandled:()->Unit={}) {
    val updates:AppUpdates=viewModel()
    var updateDialog by rememberSaveable{mutableStateOf(false)}
    var newsDialog by rememberSaveable{mutableStateOf(false)}
    val practiceBusy by vm.practice.busy.collectAsStateWithLifecycle()
    val practiceUnsaved by vm.practice.pendingBankSave.collectAsStateWithLifecycle()
    val plans by vm.plans.collectAsStateWithLifecycle()
    val settings by vm.settings.collectAsStateWithLifecycle()
    val sessions by vm.sessions.collectAsStateWithLifecycle()
    val progress by vm.progress.collectAsStateWithLifecycle()
    val personal by vm.links.collectAsStateWithLifecycle()
    val timer by vm.timer.collectAsStateWithLifecycle()
    val error by vm.error.collectAsStateWithLifecycle()
    val account by vm.account.collectAsStateWithLifecycle()
    val sync by vm.syncStatus.collectAsStateWithLifecycle()
    val studyIntro=rememberStudyIntro()
    val online by vm.online.collectAsStateWithLifecycle()
    val pending by vm.pendingCount.collectAsStateWithLifecycle()
    val guestCount by vm.guestRecords.collectAsStateWithLifecycle()
    var confirmImport by remember{mutableStateOf(false)}
    val ready by vm.ready.collectAsStateWithLifecycle()
    val context=LocalContext.current
    val raw by vm.rawSnapshot.collectAsStateWithLifecycle()
    val preferences=remember{context.getSharedPreferences("native_display",0)}
    var noticeAllowed by remember{mutableStateOf(TimerNotices.activeAllowed(context))}
    var precise by remember{mutableStateOf(TimerNotices.precise(context))}
    var notifications by remember{mutableStateOf(TimerNotices.optedIn(context)&&TimerNotices.alertAllowed(context))}
    var timerScreen by rememberSaveable{mutableStateOf(false)}
    var focusMinutes by rememberSaveable{mutableIntStateOf(preferences.getInt("focusMinutes",50))}
    var achievementDialog by remember{mutableStateOf(false)}
    var achievementFromSettings by remember{mutableStateOf(false)}
    var creatingPlan by remember{mutableStateOf<Plan?>(null)}
    var freeStudy by remember{mutableStateOf(false)}
    var startingMaterial by remember{mutableStateOf(MaterialDraft())}
    var recordInitialMinutes by remember{mutableStateOf<Int?>(null)}
    val pdfDir = remember { LocalPdfStore.storageDir(context) }
    var localPdfs by remember { mutableStateOf(LocalPdfStore.list(pdfDir)) }
    var activePdf by remember { mutableStateOf<LocalPdfEntry?>(null) }
    var activePdfTopicName by remember { mutableStateOf("") }
    var unavailableCloudPdf by remember { mutableStateOf<LibraryPdf?>(null) }
    var accountDialog by rememberSaveable{mutableStateOf(false)}
    var pendingCloudLink by remember { mutableStateOf<LibraryPdf?>(null) }
    var downloadingPdfId by remember { mutableStateOf<String?>(null) }
    var pendingDrivePdf by remember { mutableStateOf<LibraryPdf?>(null) }
    var pendingDriveToken by remember { mutableStateOf<Pair<LibraryPdf, String>?>(null) }
    var driveFailure by remember { mutableStateOf<Pair<LibraryPdf, String>?>(null) }
    var geminiNotebook by remember(account?.uid){mutableStateOf(false)}
    var preferGranApp by rememberSaveable{mutableStateOf(preferences.getBoolean("prefer_gran_app",true))}
    var reminderSettings by remember{mutableStateOf(false)}
    val catalogStatus by vm.catalogStatus.collectAsStateWithLifecycle()
    val catalogBusy by vm.catalogBusy.collectAsStateWithLifecycle()
    var recordCategory by remember{mutableStateOf("")}
    val notificationPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->noticeAllowed=TimerNotices.activeAllowed(context);notifications=granted&&TimerNotices.optedIn(context)&&TimerNotices.alertAllowed(context);vm.refreshTimerNotice()}
    fun enableTimerNotifications(){
        TimerNotices.optIn(context,true)
        if(Build.VERSION.SDK_INT>=33&&androidx.core.content.ContextCompat.checkSelfPermission(context,Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
            preferences.edit().putBoolean("timer_permission_asked",true).apply();notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }else if(!TimerNotices.activeAllowed(context)||!TimerNotices.alertAllowed(context))context.startActivity(Intent(SystemSettings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(SystemSettings.EXTRA_APP_PACKAGE,context.packageName))
        else {notifications=true;noticeAllowed=true;vm.refreshTimerNotice()}
    }
    var today by remember{mutableStateOf(LocalDate.now())}
    LaunchedEffect(Unit){while(true){today=LocalDate.now();kotlinx.coroutines.delay(30_000)}}
    val lifecycle=androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle){val observer=androidx.lifecycle.LifecycleEventObserver{_,event->if(event==androidx.lifecycle.Lifecycle.Event.ON_RESUME){today=LocalDate.now();noticeAllowed=TimerNotices.activeAllowed(context);notifications=TimerNotices.optedIn(context)&&TimerNotices.alertAllowed(context);precise=TimerNotices.precise(context);vm.refreshTimerNotice();vm.synchronizeIfStale()}};lifecycle.addObserver(observer);onDispose{lifecycle.removeObserver(observer)}}
    LaunchedEffect(timer?.sessionId){
        timerScreen=timer!=null
        if(timer!=null&&Build.VERSION.SDK_INT>=33&&!TimerNotices.allowed(context)&&!preferences.getBoolean("timer_permission_asked",false)){
            preferences.edit().putBoolean("timer_permission_asked",true).apply();notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
    LaunchedEffect(openTimerSession,timer?.sessionId){if(openTimerSession!=null&&timer?.sessionId==openTimerSession){timerScreen=true;onTimerRequestHandled()}}
    LaunchedEffect(timer?.sessionId,plans){if(timer!=null)vm.refreshTimerNotice()}


    val scope=rememberCoroutineScope()
    val profilePhoto=remember(raw){ProfilePhoto.value(raw)}
    var photoOwner by rememberSaveable{mutableStateOf("")};var photoBusy by remember{mutableStateOf(false)};var photoError by remember{mutableStateOf<String?>(null)}
    val driveAuthLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        val target = pendingDrivePdf
        pendingDrivePdf = null
        if (target == null) {
            downloadingPdfId = null
            return@rememberLauncherForActivityResult
        }
        val act = context as? Activity
        if (result.resultCode == Activity.RESULT_OK && act != null) {
            val token = runCatching { GoogleDrivePdfClient.tokenFromIntent(act, result.data) }.getOrNull()
            if (!token.isNullOrBlank()) {
                pendingDriveToken = target to token
            } else {
                downloadingPdfId = null
                driveFailure = target to "Não foi possível concluir a autorização do Google Drive."
            }
        } else {
            downloadingPdfId = null
            vm.error.value = "Autorização do Google Drive cancelada."
        }
    }
    fun downloadDrivePdfWithToken(pdf: LibraryPdf, token: String, allowReauth: Boolean) {
        val email = account?.email.orEmpty()
        GoogleDrivePdfClient.rememberToken(token, email)
        downloadingPdfId = pdf.id
        scope.launch {
            val res = runCatching {
                GoogleDrivePdfClient.downloadToLocalStore(
                    dir = pdfDir,
                    pdf = pdf,
                    accessToken = token,
                    planId = plans.find { it.id == settings?.planId }?.id.orEmpty()
                )
            }
            res.onSuccess { entry ->
                downloadingPdfId = null
                localPdfs = LocalPdfStore.list(pdfDir)
                activePdf = entry
            }.onFailure { err ->
                if (err is DriveUnauthorizedException && allowReauth) {
                    val act = context as? Activity
                    if (act != null) {
                        val authRes = runCatching { GoogleDrivePdfClient.authorize(act) }
                        authRes.onSuccess { authorization ->
                            val resolution = authorization.pendingIntent
                            val freshToken = authorization.accessToken
                            when {
                                authorization.hasResolution() && resolution != null -> {
                                    pendingDrivePdf = pdf
                                    driveAuthLauncher.launch(IntentSenderRequest.Builder(resolution.intentSender).build())
                                }
                                !freshToken.isNullOrBlank() -> pendingDriveToken = pdf to freshToken
                                else -> {
                                    downloadingPdfId = null
                                    driveFailure = pdf to (err.message ?: "Não foi possível autorizar o Google Drive.")
                                }
                            }
                        }.onFailure { authErr ->
                            downloadingPdfId = null
                            driveFailure = pdf to (authErr.message ?: "Não foi possível autorizar o Google Drive.")
                        }
                        return@launch
                    }
                }
                downloadingPdfId = null
                driveFailure = pdf to (err.message ?: "Não foi possível baixar o PDF do Google Drive.")
            }
        }
    }
    LaunchedEffect(pendingDriveToken) {
        val readyToken = pendingDriveToken ?: return@LaunchedEffect
        pendingDriveToken = null
        downloadDrivePdfWithToken(readyToken.first, readyToken.second, allowReauth = false)
    }
    fun startDrivePdfDownload(pdf: LibraryPdf) {
        if (downloadingPdfId != null) return
        if (account == null) {
            vm.error.value = "Entre com sua conta Google para baixar PDFs do Google Drive."
            accountDialog = true
            return
        }
        if (!online) {
            driveFailure = pdf to "Sem conexão com a internet para baixar este PDF do Google Drive."
            return
        }
        val cached = GoogleDrivePdfClient.cachedAccessToken(account!!.email)
        if (!cached.isNullOrBlank()) {
            downloadDrivePdfWithToken(pdf, cached, allowReauth = true)
            return
        }
        val act = context as? Activity ?: return
        downloadingPdfId = pdf.id
        scope.launch {
            val authRes = runCatching { GoogleDrivePdfClient.authorize(act) }
            authRes.onSuccess { authorization ->
                val resolution = authorization.pendingIntent
                val token = authorization.accessToken
                when {
                    authorization.hasResolution() && resolution != null -> {
                        pendingDrivePdf = pdf
                        driveAuthLauncher.launch(IntentSenderRequest.Builder(resolution.intentSender).build())
                    }
                    !token.isNullOrBlank() -> downloadDrivePdfWithToken(pdf, token, allowReauth = false)
                    else -> {
                        downloadingPdfId = null
                        driveFailure = pdf to "Não foi possível obter permissão do Google Drive."
                    }
                }
            }.onFailure { err ->
                downloadingPdfId = null
                driveFailure = pdf to (err.message ?: "Não foi possível conectar ao Google Drive.")
            }
        }
    }
    val pdfPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val linkTarget = pendingCloudLink
        pendingCloudLink = null
        if (uri != null) {
            scope.launch {
                val res = withContext(Dispatchers.IO) {
                    runCatching {
                        LocalPdfStore.importFromUri(
                            context = context,
                            uri = uri,
                            planId = plans.find { it.id == settings?.planId }?.id.orEmpty(),
                            topicId = linkTarget?.topic.orEmpty(),
                            linkedId = linkTarget?.id,
                            linkedName = linkTarget?.name,
                            initialPage = linkTarget?.page ?: 1
                        )
                    }
                }
                res.onSuccess { entry ->
                    localPdfs = LocalPdfStore.list(pdfDir)
                    activePdf = entry
                }.onFailure { err ->
                    vm.error.value = err.message ?: "Não foi possível abrir o PDF selecionado."
                }
            }
        }
    }
    val photoPicker=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->if(uri!=null){photoBusy=true;vm.setPhoto(uri,photoOwner){message->photoBusy=false;photoError=message}}}
    var exportOwner by rememberSaveable{mutableStateOf("")}
    val export=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")){uri->
        if(uri!=null)scope.launch{try{val text=vm.backupJson(exportOwner);withContext(Dispatchers.IO){context.contentResolver.openOutputStream(uri)?.bufferedWriter()?.use{it.write(text)}?:error("Arquivo indisponível")};vm.error.value="Cópia de segurança salva."}catch(_:Exception){vm.error.value="Não foi possível exportar. Confira a conta e tente novamente."}}
    }
    var confirmRemote by remember{mutableStateOf(false)}
    var confirmLocal by remember{mutableStateOf(false)}
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val scrollStates=(0..9).map{rememberLazyListState()}
    val pageScroll=scrollStates[tab]
    var moreMenu by remember{mutableStateOf(false)}
    var studyActions by remember{mutableStateOf(false)}
    var editalTopic by remember{mutableStateOf<Topic?>(null)}
    var picker by rememberSaveable { mutableStateOf(false) }
    var record by remember { mutableStateOf<Pair<Plan,Topic>?>(null) }
    var recordingTimer by remember { mutableStateOf<Timer?>(null) }
    var recordingBlock by remember {mutableStateOf("")}
    var editLink by remember { mutableStateOf<Topic?>(null) }
    var chooseLink by remember { mutableStateOf<Topic?>(null) }
    var discard by remember { mutableStateOf<Timer?>(null) }
    val plan=plans.find { it.id==settings?.planId } ?: plans.firstOrNull()
    var pendingRemoval by remember(plan?.id) { mutableStateOf<LocalPdfEntry?>(null) }
    val outline=remember(plan,raw){plan?.let{EditalOutline.read(it,raw)}}
    val notebookLinks=remember(raw,outline,personal){outline?.let{NotebookLinks.index(raw,it,personal)}.orEmpty()}
    var personalNotebook by rememberSaveable(plan?.id){mutableStateOf(false)}
    var notebookSection by rememberSaveable {mutableIntStateOf(0)}
    var organizeDisciplines by rememberSaveable {mutableStateOf(false)}
    var questionSearch by rememberSaveable(plan?.id){mutableStateOf("")}
    var historyDay by rememberSaveable{mutableStateOf<String?>(null)}
    var historyFree by rememberSaveable{mutableStateOf(false)}
    var howTo by remember{mutableStateOf(false)}
    val scheduled=remember(raw,plan,today){plan?.let{DailyStudyPlan.pending(raw,it,today)}.orEmpty()}
    val pdfs=remember(raw,plan?.id){plan?.let{libraryPdfs(raw,it.id)}.orEmpty()}
    val unifiedLibrary=remember(plan,pdfs,localPdfs){plan?.let{buildUnifiedLibrary(it,pdfs,localPdfs)}}
    val allowReviews=remember(raw,plan?.id){runCatching{
        val state=JSONObject(raw)
        val entry=state.array("planos").objects().firstOrNull{it.optString("id")==plan?.id}
        revisionEnabled(state,entry?.optJSONObject("plano") ?: JSONObject())
    }.getOrDefault(true)}
    val nextStudy=scheduled.firstOrNull()
    val activeTopics=plan?.disciplines?.filter{!it.paused&&!it.archived}?.flatMap{it.topics}.orEmpty()
    val selected=nextStudy?.topic ?: activeTopics.find { it.id==settings?.topicId } ?: activeTopics.firstOrNull { t -> progress.none { it.planId==plan?.id && it.topicId==t.id && it.completed } } ?: plan?.topics?.firstOrNull() ?: plan?.let{Topic("","Nenhum tópico ativo",null,"")}
    val studyGoalMinutes=nextStudy?.remainingMinutes?:focusMinutes
    LaunchedEffect(account?.uid,plan?.id){moreMenu=false;studyActions=false;editalTopic=null;chooseLink=null;record=null;recordingTimer=null;editLink=null;picker=false;discard=null;freeStudy=false;recordingBlock="";recordCategory="";startingMaterial=MaterialDraft()}
    val nextSuggested=scheduled.drop(1).firstOrNull()
    val current=sessions.filter { it.planId==plan?.id }
    val historyRecords=if(historyFree)sessions.filter{it.planId.isEmpty()} else current
    val activities=remember(plan,current,raw){if(plan==null)emptyList() else StudyMetrics.activities(plan,current,raw)}
    val freeActivities=remember(sessions,raw){StudyMetrics.freeActivities(sessions,raw)}
    val recentMaterials=remember(activities){materialProgress(activities)}
    val recentFreeMaterials=remember(freeActivities){materialProgress(freeActivities)}
    val achievements=remember(plan,plans,sessions,progress,raw){StudyMetrics.achievements(plan,plans,sessions,progress,raw)}
    val completed=remember(outline,progress){outline?.let{EditalOutline.completed(it,progress)}.orEmpty()}
    val snackbar=remember { SnackbarHostState() }
    LaunchedEffect(error){error?.let { snackbar.showSnackbar(it);vm.error.value=null }}
    val destinations=listOf("Hoje","Planos","Materiais","Estatísticas","Histórico","Planejamento","Disciplinas","Revisões","Edital","Redações")
    BackHandler(moreMenu||studyActions||tab!=0){when{moreMenu->moreMenu=false;studyActions->studyActions=false;tab==5&&organizeDisciplines->organizeDisciplines=false;else->tab=0}}
    fun finishTimer(t:Timer){
        val p=plans.firstOrNull{it.id==t.planId};val topic=p?.topics?.firstOrNull{it.id==t.topicId}
        if(p==null||topic==null){vm.error.value="O plano ou tópico foi removido. O tempo permanece salvo no aparelho.";return}
        recordingBlock=t.blockReference;vm.pause(t);recordingTimer=t.copy(seconds=vm.elapsed(t),startedElapsed=null);record=p to topic
    }
    activePdf?.let { pdfEntry ->
        val linkedTopicName = activePdfTopicName.ifBlank { plan?.topics?.find { it.id == pdfEntry.topicId }?.name.orEmpty() }
        NativePdfReaderScreen(
            initialEntry = pdfEntry,
            annotationsDir = pdfDir,
            topicLabel = linkedTopicName,
            onPersistEntry = { updated ->
                localPdfs = LocalPdfStore.save(pdfDir, updated)
                activePdf = updated
            },
            onFinishStudy = { summary ->
                activePdf = null
                activePdfTopicName = ""
                startingMaterial = summary.materialDraft
                recordInitialMinutes = summary.minutes
                if (plan != null && selected != null) {
                    if (!plan.enrolled) {
                        creatingPlan = plan
                    } else {
                        val targetTopic = activeTopics.find { it.id == summary.entry.topicId } ?: selected
                        recordingTimer = null
                        recordingBlock = nextStudy?.takeIf { it.topic.id == targetTopic.id }?.reference.orEmpty()
                        recordCategory = "teoria"
                        record = plan to targetTopic
                    }
                } else {
                    freeStudy = true
                }
            },
            onClose = {
                activePdf = null
                activePdfTopicName = ""
            }
        )
        return
    }
    val visibleTimer=timer
    if(timerScreen&&visibleTimer!=null){
        val timerPlan=plans.find{it.id==visibleTimer.planId};val timerTopic=timerPlan?.topics?.find{it.id==visibleTimer.topicId}
        TimerScreen(visibleTimer,timerTopic?.name.orEmpty(),timerTopic?.let{timerPlan?.discipline(it)?.name}.orEmpty(),{vm.elapsed(visibleTimer)},noticeAllowed,notifications,precise,
            onBack={timerScreen=false},onPause={if(visibleTimer.startedElapsed==null)vm.resume(visibleTimer)else vm.pause(visibleTimer)},onFinish={finishTimer(visibleTimer)},onDiscard={discard=visibleTimer},
            onNotifications={enableTimerNotifications()},onPrecision={context.startActivity(Intent(SystemSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:${context.packageName}")))},snackbar=snackbar,
            syncFeedback={StudySyncFeedback(sync,pending,catalogBusy,account!=null,online){accountDialog=true};IconButton(onClick={accountDialog=true}){ProfileAvatar(profilePhoto,Modifier.size(28.dp).semantics{contentDescription="Conta e sincronização"})}})
    }else {
        val darkThemeNow = GabariteiTokens.isDark()
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = { PrimaryNavigation(tab, moreMenu, onNavigate = { tab = it }, onStudy = { studyActions = true }, onMore = { moreMenu = true }) },
            topBar = {
                StudyTopBar(
                    title = if (tab == 0) "Gabaritei OS" else destinations[tab],
                    photo = profilePhoto,
                    sync = sync,
                    pending = pending,
                    catalogBusy = catalogBusy,
                    connected = account != null,
                    online = online,
                    onHome = { tab = 0 },
                    onAccount = { accountDialog = true },
                    subtitle = if (tab == 0) plan?.name?.replace(Regex(" \\(.*?\\)"), "") else null,
                    onToggleTheme = { onTheme(if (darkThemeNow) "light" else "dark") },
                    extraActions = {
                        if (tab == 2) IconButton(onClick = { geminiNotebook = true }) { Icon(painterResource(R.drawable.book_outline), "Enviar PDF ao NotebookLM") }
                        if (tab == 2 || tab == 9) PersonalAIAction(vm.practice)
                    }
                )
            }
        ) { padding ->
            if(studyIntro||!ready)Box(Modifier.fillMaxSize().padding(padding),contentAlignment=Alignment.Center){if(error!=null)Text(error!!)else if(studyIntro)StudyLoading()else CircularProgressIndicator()}
            else if(tab==9)NativeEssaysScreen(vm.practice,Modifier.padding(padding))
            else if(tab==2&&(notebookSection!=0||plans.isEmpty()))NativeQuestionScreen(vm.practice,if(notebookSection==0)1 else notebookSection,{notebookSection=it},Modifier.padding(padding))
            else if(tab==8&&outline!=null)EditalScreen(outline,progress,pageScroll,Modifier.padding(padding),onTopic={editalTopic=it},onManage={organizeDisciplines=true;tab=5})
            else if(tab==3&&plan==null){
                LazyColumn(Modifier.padding(padding).fillMaxSize(),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                    item{Text("Estudos livres",style=MaterialTheme.typography.titleMedium)}
                    item{StudyMaterialStatistics(freeActivities){startingMaterial=it.draft();freeStudy=true}}
                }
            }
            else if(plans.isEmpty())Column(Modifier.padding(padding).padding(20.dp).fillMaxSize(),verticalArrangement=Arrangement.spacedBy(16.dp)){
                Text("Seus cadernos não dependem de um plano",style=MaterialTheme.typography.titleLarge)
                Text("Crie questões com seu material ou organize seus cadernos pessoais.")
                Button(onClick={tab=2;notebookSection=1}){Text("Abrir cadernos")}
                OutlinedButton(onClick={tab=2;notebookSection=2}){Text("Criar questões")}
            }
            else if(plan!=null&&selected!=null) LazyColumn(Modifier.padding(padding).fillMaxSize(),state=pageScroll,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                if (tab != 1) item {
                    Surface(
                        onClick = { tab = 1 },
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Icon(painterResource(R.drawable.book_outline), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary)
                            Text(
                                plan.name.replace(Regex(" \\(.*?\\)"), ""),
                                modifier = Modifier.weight(1f),
                                fontSize = 12.sp,
                                lineHeight = 16.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                            )
                            Text("Trocar", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                            Icon(Icons.Outlined.KeyboardArrowRight, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
                when(tab) {
                    0 -> {
                        timer?.let { t ->
                            val isPaused = t.startedElapsed == null
                            item(key = "home-active-timer") {
                                Surface(
                                    onClick = { timerScreen = true },
                                    shape = RoundedCornerShape(16.dp),
                                    color = if (isPaused) GabariteiTokens.warningBg() else GabariteiTokens.primarySoft(),
                                    border = BorderStroke(1.dp, if (isPaused) GabariteiTokens.warningBorder() else GabariteiTokens.primaryBorder())
                                ) {
                                    Row(
                                        Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        DisciplineDot(if (isPaused) GabariteiTokens.warning() else GabariteiTokens.success(), 9.dp)
                                        Column(Modifier.weight(1f)) {
                                            Text(if (isPaused) "Seu estudo está pausado" else "Estudo em andamento", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                            Text("Toque para abrir o cronômetro", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        Icon(Icons.AutoMirrored.Outlined.ArrowForward, "Abrir cronômetro", tint = MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }

                        val layout=HomeLayouts.read(raw)
                        if(layout.visible.isEmpty())item{Block{Text("Os cartões da inicial estão ocultos.");TextButton(onClick={accountDialog=true}){Text("Personalizar tela inicial")}}}
                        layout.visible.forEach{id->when(id){
                            "quote" -> {
                        item(key="home-quote") { MotivationCard(onOpen) }
                            }
                            "study" -> {
                        item(key="home-study") {
                            if (activeTopics.isEmpty()) {
                                GabariteiCard {
                                    Text("Suas disciplinas estão pausadas ou arquivadas.", fontWeight = FontWeight.SemiBold)
                                    TextButton(onClick = { organizeDisciplines = true; tab = 5 }) { Text("Organizar disciplinas") }
                                }
                            } else {
                                val selectedDiscipline = plan.discipline(selected)
                                val heroAccent = GabariteiTokens.disciplineAccent(selectedDiscipline.id.ifBlank { selectedDiscipline.name })
                                val cycleBlocks = DailyStudyPlan.cycle(raw, plan)
                                val cycleTotal = cycleBlocks.sumOf { it.minutes }
                                val cycleStudied = cycleBlocks.sumOf { it.studied.coerceAtMost(it.minutes) }
                                val cycleRatio = if (cycleTotal > 0) (cycleStudied / cycleTotal).toFloat().coerceIn(0f, 1f) else null

                                GabariteiCard(
                                    containerColor = GabariteiTokens.surfaceHigh(),
                                    borderColor = GabariteiTokens.primaryBorder(),
                                    radius = 20.dp
                                ) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        StatusPill(
                                            text = if (nextStudy == null) "Estudo livre" else if (nextStudy.cycle) "Próximo no ciclo" else "Próximo estudo",
                                            color = MaterialTheme.colorScheme.primary,
                                            backgroundColor = GabariteiTokens.primarySoft(),
                                            dotColor = heroAccent
                                        )
                                        Text(
                                            if (studyGoalMinutes > 0) "Meta · $studyGoalMinutes min" else today.format(DateTimeFormatter.ofPattern("dd MMM", Locale("pt", "BR"))),
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.SemiBold,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (nextStudy == null) {
                                        val finished = DailyStudyPlan.agenda(raw, plan, today).any { it.done } || cycleBlocks.any { it.done }
                                        Text(if (finished) "Planejamento concluído!" else "Nenhum estudo programado para hoje.", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = if (finished) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                            Text(
                                                selectedDiscipline.name,
                                                style = MaterialTheme.typography.titleMedium,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1,
                                                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                                            )
                                            Text(selected.name, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        IconButton(onClick = { if (nextStudy == null) picker = true else tab = 5 }) {
                                            Icon(Icons.Outlined.Edit, if (nextStudy == null) "Escolher tópico" else "Abrir planejamento", Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                    if (cycleRatio != null) {
                                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text("Progresso do ciclo atual", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                Text("${(cycleRatio * 100).toInt()}% · ${StudyMetrics.time(cycleStudied)} / ${StudyMetrics.time(cycleTotal)}", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
                                            }
                                            GabariteiProgressBar(progress = cycleRatio, color = GabariteiTokens.PrimaryAction, height = 7.dp)
                                        }
                                    }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Button(
                                            onClick = { if (!plan.enrolled) creatingPlan = plan else vm.start(plan, selected, nextStudy?.reference) },
                                            enabled = timer == null && activeTopics.isNotEmpty(),
                                            modifier = Modifier.weight(1.25f).height(46.dp),
                                            shape = RoundedCornerShape(14.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = GabariteiTokens.PrimaryAction, contentColor = Color.White)
                                        ) {
                                            Icon(Icons.Outlined.PlayArrow, null, Modifier.size(18.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("Iniciar estudo", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                        OutlinedButton(
                                            enabled = activeTopics.isNotEmpty(),
                                            onClick = { if (!plan.enrolled) creatingPlan = plan else { recordingTimer = null; recordingBlock = nextStudy?.reference.orEmpty(); recordCategory = nextStudy?.kind.orEmpty(); record = plan to selected } },
                                            modifier = Modifier.weight(0.95f).height(46.dp),
                                            shape = RoundedCornerShape(14.dp),
                                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                        ) {
                                            Text("Registrar", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        TextButton(onClick = { tab = 2 }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                                            Text("Materiais e questões →", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                        TextButton(onClick = { tab = 5 }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                                            Text("Ver ciclo", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                    if (nextSuggested != null) {
                                        val nextAccent = GabariteiTokens.disciplineAccent(nextSuggested.discipline.id.ifBlank { nextSuggested.discipline.name })
                                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                        Row(
                                            Modifier.fillMaxWidth().clickable { tab = 5 }.padding(top = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                                        ) {
                                            DisciplineDot(nextAccent, 8.dp)
                                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text(
                                                    "${if (nextSuggested.cycle) "Depois no ciclo" else "Ainda hoje"} · ${nextSuggested.remainingMinutes} min",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                                )
                                                Text(
                                                    nextSuggested.discipline.name,
                                                    style = MaterialTheme.typography.labelLarge,
                                                    fontWeight = FontWeight.SemiBold,
                                                    maxLines = 1,
                                                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                                                )
                                                Text(nextSuggested.topic.name, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                                            }
                                            Icon(Icons.Outlined.KeyboardArrowRight, "Ver planejamento completo", Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                }
                            }
                        }
                            }
                            "metrics" -> {
                        item(key="home-metrics") { val totals=StatisticsModel.total(activities);val content=outline?:plan
                            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                DashboardMetric("Desempenho",StatisticsModel.percent(totals.accuracy),"${totals.questions} questões",totals.accuracy?.div(100)?.toFloat(),Modifier.weight(1f),onClick={tab=3})
                                DashboardMetric("Progresso no edital",StatisticsModel.percent(if(content.topics.isEmpty())null else completed.size*100.0/content.topics.size),"${completed.size} de ${content.topics.size} tópicos",if(content.topics.isEmpty())0f else completed.size.toFloat()/content.topics.size,Modifier.weight(1f),onClick={tab=8})
                            }
                        }
                            }
                            "achievements" -> {
                        item(key="home-achievements") { AchievementCarousel(achievements){achievementFromSettings=false;achievementDialog=true} }
                            }
                            "constancy" -> {
                        item(key="home-constancy") { ConstancyCard(activities,LocalDate.now().minusDays(29),LocalDate.now(),LocalDate.now(),false,plan.name,achievements) }
                            }
                            "goals" -> {
                        item(key="home-goals") { WeeklyGoals(activities) }
                            }
                            "reviews" -> {
                        val due=runCatching{JSONObject(raw).array("revisoes").objects().count{it.optString("planoId")==plan.id&&(allowReviews||it.optString("origem")=="manual")&&it.isNull("dataConcluida")&&it.optString("dataAgendada")<=LocalDate.now().toString()}}.getOrDefault(0)
                        if (due > 0) item {
                            GabariteiCard(
                                containerColor = GabariteiTokens.warningBg(),
                                borderColor = GabariteiTokens.warningBorder(),
                                radius = 16.dp,
                                onClick = { tab = 7 }
                            ) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    DisciplineDot(GabariteiTokens.warning(), 9.dp)
                                    Column(Modifier.weight(1f)) {
                                        Text("$due ${if (due == 1) "revisão pendente" else "revisões pendentes"}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                        Text("Toque para abrir sua fila programada", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Text("Revisar →", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = GabariteiTokens.warning())
                                }
                            }
                        }
                            }
                        }}
                    }
                    1 -> item{PlanCatalogCards(plans,plan.id,catalogStatus,catalogBusy,onRefresh={vm.refreshCatalog()},onChoose={p->if(!p.enrolled)creatingPlan=p else {vm.select(p);tab=0}},onNotebook={p->personalNotebook=false;vm.preview(p);tab=2},onManage={p->vm.preview(p);organizeDisciplines=true;tab=5},onOpen=onOpen)}
                    2 -> {
                        val currentUnified = unifiedLibrary ?: buildUnifiedLibrary(plan, pdfs, localPdfs)
                        fun openUnifiedPdf(item: UnifiedPdfItem) {
                            when {
                                item.localEntry != null -> {
                                    activePdfTopicName = item.topicName
                                    activePdf = item.localEntry
                                }
                                downloadingPdfId == item.id -> Unit
                                item.cloudPdf != null && item.cloudPdf.hasDriveFile -> {
                                    activePdfTopicName = item.topicName
                                    startDrivePdfDownload(item.cloudPdf)
                                }
                                item.cloudPdf != null -> {
                                    unavailableCloudPdf = item.cloudPdf
                                }
                            }
                        }
                        item { NotebookSections(0) { notebookSection = it } }
                        currentUnified.resumeTarget?.let { target ->
                            item(key = "library-resume") {
                                LibraryResumeBar(
                                    target = target,
                                    downloadingPdfId = downloadingPdfId,
                                    onActivate = ::openUnifiedPdf
                                )
                            }
                        }
                        item(key = "library-search") {
                            OutlinedTextField(
                                value = questionSearch,
                                onValueChange = { questionSearch = it },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                                shape = RoundedCornerShape(14.dp),
                                leadingIcon = { Icon(Icons.Outlined.Search, null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                                placeholder = { Text("Buscar disciplina, assunto ou PDF") },
                                trailingIcon = {
                                    if (questionSearch.isNotBlank()) IconButton(onClick = { questionSearch = "" }) {
                                        Icon(Icons.Outlined.Clear, "Limpar busca")
                                    }
                                }
                            )
                        }
                        item(key = "library-actions") {
                            LibraryQuickActionsBar(
                                onPickNewPdf = { pendingCloudLink = null; activePdfTopicName = ""; pdfPicker.launch(arrayOf("application/pdf")) },
                                onOpenWebLibrary = { onOpen(LIBRARY_URL) }
                            )
                        }
                        val q = searchKey(questionSearch)
                        val filteredDisciplines = plan.disciplines.filter { d ->
                            q.isBlank() ||
                                searchKey(d.name).contains(q) ||
                                d.topics.any { t ->
                                    searchKey(t.name).contains(q) ||
                                        currentUnified.pdfsByTopic[t.id].orEmpty().any { searchKey(it.name).contains(q) } ||
                                        notebookLinks[t.id].orEmpty().any { searchKey(it.label).contains(q) }
                                }
                        }
                        val filteredUnlinked = currentUnified.unlinkedLocalPdfs.filter {
                            q.isBlank() || searchKey(it.name).contains(q)
                        }
                        val filteredUnmatched = currentUnified.unmatchedCloudPdfs.filter {
                            q.isBlank() || searchKey(it.name).contains(q)
                        }
                        if (filteredDisciplines.isEmpty() && filteredUnlinked.isEmpty() && filteredUnmatched.isEmpty()) {
                            item { GabariteiCard { Text("Nenhum material ou assunto encontrado.", fontWeight = FontWeight.SemiBold) } }
                        }
                        val firstDiscId = filteredDisciplines.firstOrNull()?.id
                        items(filteredDisciplines, key = { it.id }) { d ->
                            var expanded by rememberSaveable(plan.id, d.id) { mutableStateOf(d.id == firstDiscId) }
                            val accent = GabariteiTokens.disciplineAccent(d.id.ifBlank { d.name })
                            val discMatch = q.isBlank() || searchKey(d.name).contains(q)
                            val visibleTopics = d.topics.filter { t ->
                                discMatch ||
                                    searchKey(t.name).contains(q) ||
                                    currentUnified.pdfsByTopic[t.id].orEmpty().any { searchKey(it.name).contains(q) } ||
                                    notebookLinks[t.id].orEmpty().any { searchKey(it.label).contains(q) }
                            }
                            GabariteiCard(accentColor = accent, radius = 16.dp) {
                                ExpandableTitle("${d.name} · ${d.topics.size}", expanded || q.isNotBlank()) { expanded = !expanded }
                                if (expanded || q.isNotBlank()) {
                                    visibleTopics.forEach { t ->
                                        val options = notebookLinks[t.id].orEmpty().distinctBy { it.url }
                                        val topicPdfs = currentUnified.pdfsByTopic[t.id].orEmpty()
                                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                        UnifiedTopicBlock(
                                            topic = t,
                                            topicNote = if (options.size == 1 && options.single().id == "reference") t.note else "",
                                            topicPdfs = topicPdfs,
                                            questionLinks = options,
                                            downloadingPdfId = downloadingPdfId,
                                            onActivatePdf = ::openUnifiedPdf,
                                            onRemoveLocalPdf = { entry -> pendingRemoval = entry },
                                            onOpenLink = onOpen,
                                            onEditLinks = { if (plan.enrolled) editLink = t else creatingPlan = plan }
                                        )
                                    }
                                }
                            }
                        }
                        if (filteredUnlinked.isNotEmpty()) {
                            item(key = "library-unlinked-local") {
                                LibraryLoosePdfsSection(
                                    title = "PDFs no aparelho (sem assunto)",
                                    subtitle = "Arquivos abertos diretamente do celular, preservados aqui com progresso e anotações.",
                                    items = filteredUnlinked,
                                    downloadingPdfId = downloadingPdfId,
                                    onActivatePdf = ::openUnifiedPdf,
                                    onRemoveLocalPdf = { entry -> pendingRemoval = entry }
                                )
                            }
                        }
                        if (filteredUnmatched.isNotEmpty()) {
                            item(key = "library-unmatched-cloud") {
                                LibraryLoosePdfsSection(
                                    title = "Outros PDFs do plano",
                                    subtitle = "Materiais salvos no plano sem assunto correspondente ativo.",
                                    items = filteredUnmatched,
                                    downloadingPdfId = downloadingPdfId,
                                    onActivatePdf = ::openUnifiedPdf,
                                    onRemoveLocalPdf = { entry -> pendingRemoval = entry }
                                )
                            }
                        }
                    }
                    3 -> {item{StatisticsScreen(outline?:plan,activities,progress,raw,sessions,onOpen,achievements){material->
                        startingMaterial=material.draft()
                        if(material.topicId==null)freeStudy=true
                        else{
                            recordingTimer=null;recordingBlock="";recordCategory="teoria"
                            record=plan to (activeTopics.find{it.id==material.topicId}?:selected)
                        }
                    }}}
                    5 -> {item{Column(verticalArrangement=Arrangement.spacedBy(12.dp)){
                        if(organizeDisciplines){TextButton(onClick={organizeDisciplines=false}){Icon(Icons.AutoMirrored.Outlined.ArrowBack,null);Text("Voltar ao planejamento")};DisciplineManager(plan,raw,vm)}
                        else{OutlinedButton(onClick={organizeDisciplines=true},modifier=Modifier.fillMaxWidth()){Icon(painterResource(R.drawable.book_outline),null,Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Organizar disciplinas")};PlanningScreen(plan,raw,vm,onRecord={topic,reference->recordingTimer=null;recordingBlock=reference;recordCategory=DailyStudyPlan.pending(raw,plan,today).find{it.reference==reference}?.kind.orEmpty();record=plan to topic},onStart={topic,blockId->vm.start(plan,topic,blockId);tab=0})}
                    }}}
                    6 -> {item{DisciplineManager(plan,raw,vm)}}
                    7 -> {
                        val removed=runCatching{JSONObject(raw).obj("config").array("removidos").let{a->(0 until a.length()).map{a.optString(it)}}}.getOrDefault(emptyList())
                        val due=runCatching{JSONObject(raw).array("revisoes").objects().filter{it.optString("planoId")==plan.id&&(allowReviews||it.optString("origem")=="manual")&&it.isNull("dataConcluida")&&it.optString("id") !in removed}.sortedBy{it.optString("dataAgendada")}}.getOrDefault(emptyList())
                        val todayIso = LocalDate.now().toString()
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("Revisões programadas", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text("Registre cada revisão concluída para manter sua fila em dia.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        if (due.isEmpty()) item {
                            GabariteiCard {
                                Text("Nenhuma revisão pendente.", fontWeight = FontWeight.SemiBold)
                                Text("As revisões são agendadas automaticamente ao concluir um tópico.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        items(due, key = { it.optString("id") }) { r ->
                            val topic = plan.topics.find { it.id == r.optString("topicoId") }
                            if (topic != null) {
                                val disc = plan.discipline(topic)
                                val sched = r.optString("dataAgendada")
                                val late = sched.isNotBlank() && sched < todayIso
                                val isToday = sched == todayIso
                                val badgeColor = when { late -> GabariteiTokens.error(); isToday -> GabariteiTokens.warning(); else -> MaterialTheme.colorScheme.primary }
                                val badgeBg = when { late -> GabariteiTokens.errorBg(); isToday -> GabariteiTokens.warningBg(); else -> GabariteiTokens.primarySoft() }
                                val badgeText = when { late -> "Atrasada"; isToday -> "Hoje"; else -> "Programada" }
                                GabariteiCard(
                                    accentColor = GabariteiTokens.disciplineAccent(disc.id.ifBlank { disc.name }),
                                    borderColor = if (late) GabariteiTokens.errorBorder() else if (isToday) GabariteiTokens.warningBorder() else MaterialTheme.colorScheme.outlineVariant,
                                    radius = 16.dp
                                ) {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(disc.name, Modifier.weight(1f), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                                        StatusPill(badgeText, color = badgeColor, backgroundColor = badgeBg, dotColor = badgeColor)
                                    }
                                    Text(topic.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                    Text("$sched · ${r.optString("tipo").ifBlank { "Revisão" }}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Button(
                                            onClick = { recordCategory = "revisao"; recordingBlock = ""; recordingTimer = null; record = plan to topic },
                                            modifier = Modifier.weight(1f),
                                            shape = RoundedCornerShape(12.dp),
                                            colors = ButtonDefaults.buttonColors(containerColor = GabariteiTokens.PrimaryAction, contentColor = Color.White)
                                        ) { Text("Registrar revisão", fontSize = 12.sp, fontWeight = FontWeight.SemiBold) }
                                        topic.link?.let { url ->
                                            OutlinedButton(onClick = { onOpen(url) }, shape = RoundedCornerShape(12.dp)) {
                                                Text("Questões ↗", fontSize = 12.sp)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    4 -> {
                        item {
                            SegmentedTabs(
                                options = listOf("plan" to "Plano atual", "free" to "Estudos livres"),
                                selected = if (historyFree) "free" else "plan",
                                onSelect = { historyFree = (it == "free"); historyDay = null }
                            )
                        }
                        item {
                            GabariteiCard(containerColor = GabariteiTokens.surfaceHigh(), radius = 16.dp, padding = PaddingValues(14.dp)) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                                    Column {
                                        Text("Total no histórico", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(duration(historyRecords.sumOf { it.seconds }), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                                    }
                                    StatusPill(
                                        text = "${historyRecords.size} ${if (historyRecords.size == 1) "sessão" else "sessões"}",
                                        color = MaterialTheme.colorScheme.primary,
                                        backgroundColor = GabariteiTokens.primarySoft()
                                    )
                                }
                            }
                        }
                        if (historyRecords.isEmpty()) item {
                            GabariteiCard {
                                Text("Seu primeiro registro aparecerá aqui.", fontWeight = FontWeight.SemiBold)
                                Text("Quando você registrar ou cronometrar um estudo, ele fica salvo nesta linha do tempo.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Button(
                                    onClick = { if (!plan.enrolled) creatingPlan = plan else { recordingTimer = null; recordingBlock = nextStudy?.reference.orEmpty(); recordCategory = nextStudy?.kind.orEmpty(); record = plan to selected } },
                                    shape = RoundedCornerShape(12.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = GabariteiTokens.PrimaryAction, contentColor = Color.White)
                                ) { Text("Registrar estudo") }
                            }
                        }
                        if (historyDay != null) item {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Registros de $historyDay", Modifier.weight(1f), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                TextButton(onClick = { historyDay = null }) { Text("Ver todos") }
                            }
                        }
                        items(historyRecords.filter { historyDay == null || Instant.ofEpochMilli(it.endedAt).atZone(ZoneId.systemDefault()).toLocalDate().toString() == historyDay }, key = { it.id }) { s ->
                            val title = StudyMetrics.sessionTitle(plan, s, raw)
                            val accent = GabariteiTokens.disciplineAccent(s.topicId.ifBlank { title })
                            val acc = if (s.questions > 0) (s.correct * 100.0 / s.questions) else null
                            GabariteiCard(accentColor = accent, radius = 16.dp) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                                    if (acc != null) {
                                        StatusPill(
                                            text = "${acc.toInt()}%",
                                            color = GabariteiTokens.accuracyColor(acc),
                                            backgroundColor = GabariteiTokens.accuracyBg(acc)
                                        )
                                    }
                                }
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        DateTimeFormatter.ofPattern("dd/MM/yyyy · HH:mm").format(Instant.ofEpochMilli(s.endedAt).atZone(ZoneId.systemDefault())),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    Text(
                                        if (s.questions > 0) "${duration(s.seconds)} · ${s.correct}/${s.questions} acertos" else duration(s.seconds),
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        if(moreMenu)MoreNavigationSheet(onClose={moreMenu=false},onNavigate={tab=it},onProfile={accountDialog=true},onReminders={reminderSettings=true},onEssays={tab=9})
    }
    if(studyActions&&plan!=null&&selected!=null)StudyActionsSheet(selected.name,onClose={studyActions=false},onStart={if(!plan.enrolled)creatingPlan=plan else{vm.start(plan,selected,nextStudy?.reference);tab=0}},onOpenPdf={val latest=localPdfs.firstOrNull(); if(latest!=null) activePdf=latest else { pendingCloudLink=null; pdfPicker.launch(arrayOf("application/pdf")) }},onRecord={if(!plan.enrolled)creatingPlan=plan else{recordingTimer=null;recordInitialMinutes=null;recordingBlock=nextStudy?.reference.orEmpty();recordCategory=nextStudy?.kind.orEmpty();record=plan to selected}},onFree={freeStudy=true},canStart=timer==null&&activeTopics.isNotEmpty())
    editalTopic?.let { t ->
        if (outline != null) {
            val disc = outline.discipline(t)
            val isDone = t.id in completed
            ModalBottomSheet(
                onDismissRequest = { editalTopic = null },
                sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
                shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
                containerColor = MaterialTheme.colorScheme.surface
            ) {
                Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                            DisciplineDot(GabariteiTokens.disciplineAccent(disc.id.ifBlank { disc.name }), 9.dp)
                            Text(disc.name, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        }
                        StatusPill(
                            text = if (isDone) "Concluído" else "Pendente",
                            color = if (isDone) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant,
                            backgroundColor = if (isDone) GabariteiTokens.successBg() else MaterialTheme.colorScheme.surfaceVariant
                        )
                    }
                    Text(t.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    if (t.studyNotes.isNotBlank()) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = GabariteiTokens.inputContainer(),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("Observações do tópico", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(t.studyNotes, style = MaterialTheme.typography.bodyMedium, maxLines = 8, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            }
                        }
                    }
                    val active = activeTopics.any { it.id == t.id }
                    Button(
                        onClick = { editalTopic = null; if (active && plan != null) { vm.select(plan, t); tab = 0 } else tab = 6 },
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = GabariteiTokens.PrimaryAction, contentColor = Color.White)
                    ) { Text(if (active) "Escolher para estudar" else "Organizar na rotina", fontWeight = FontWeight.SemiBold) }
                    val links = notebookLinks[t.id].orEmpty().distinctBy { it.url }
                    if (links.isNotEmpty()) {
                        OutlinedButton(
                            onClick = { editalTopic = null; if (links.size == 1) onOpen(links.single().url) else chooseLink = t },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                            shape = RoundedCornerShape(14.dp)
                        ) { Text("Resolver questões", fontWeight = FontWeight.SemiBold) }
                    }
                }
            }
        }
    }
    if(freeStudy)FreeStudyDialog(vm,startingMaterial,recentFreeMaterials){freeStudy=false;startingMaterial=MaterialDraft()}
    if(geminiNotebook)GeminiNotebookDialog(account?.email,onClose={geminiNotebook=false},onOpen=onOpen)
    if(accountDialog)SettingsCenter(profilePhoto,account?.name?:"Perfil local",fullscreen,onClose={accountDialog=false},onStatistics={accountDialog=false;tab=3;scope.launch{scrollStates[3].scrollToItem(0)}},onPlanning={accountDialog=false;tab=5},onRevisions={accountDialog=false;tab=7},onNotebook={accountDialog=false;tab=2},home={if(ready)HomeLayoutEditor(raw,account?.uid.orEmpty()){value,done->vm.setHomeLayout(value,account?.uid.orEmpty(),done)}else Text("Carregando preferências…")},profile={
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            ProfileAvatar(profilePhoto,Modifier.size(64.dp))
            Column{TextButton(enabled=!photoBusy,onClick={photoOwner=account?.uid.orEmpty();photoError=null;photoPicker.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text(if(photoBusy)"Salvando foto…" else "Escolher foto")}
                if(profilePhoto.isNotEmpty())TextButton(enabled=!photoBusy,onClick={photoBusy=true;vm.setPhoto(null,account?.uid.orEmpty()){message->photoBusy=false;photoError=message}}){Text("Remover foto")}}
        }
        Text(if(account==null)"Foto salva neste aparelho." else "Foto compartilhada com o site nesta conta.",style=MaterialTheme.typography.bodySmall)
        photoError?.let{Text(it,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)}
        Button(onClick={accountDialog=false;achievementFromSettings=true;achievementDialog=true},modifier=Modifier.fillMaxWidth()){Icon(Icons.Outlined.Star,null,Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Conquistas · ${achievements.count{it.earned}}/${achievements.size}")}
        AppUpdateProfile(updates,onNews={newsDialog=true}){updateDialog=true;if(!updates.state.value.ready)updates.check(true)}
    },appearance={
        Text("Aparência",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold)
        Row(horizontalArrangement=Arrangement.spacedBy(5.dp)){listOf("system" to "Auto","light" to "Claro","dark" to "Escuro").forEach{(key,label)->FilterChip(selected=theme==key,onClick={onTheme(key)},label={Text(label,fontSize=11.sp,lineHeight=15.sp)})}}
        Row(verticalAlignment=Alignment.CenterVertically){Text("Tela cheia",Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium);Switch(checked=fullscreen,onCheckedChange=onFullscreen)}
    },study={
        Text("Meta do cronômetro",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold)
        Row(horizontalArrangement=Arrangement.spacedBy(5.dp)){(listOf(0,25,50)+focusMinutes).distinct().sorted().forEach{min->FilterChip(selected=focusMinutes==min,onClick={focusMinutes=min;preferences.edit().putInt("focusMinutes",min).apply()},label={Text(if(min==0)"Livre" else "${min}min",fontSize=11.sp,lineHeight=15.sp)})}}
    },notifications={
        Text("O cronômetro em andamento aparece nas notificações. Toque nele para abrir a tela de estudo.",style=MaterialTheme.typography.bodySmall)
        Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text("Aviso ao atingir a meta",style=MaterialTheme.typography.bodyMedium);Text("Receber um alerta ao terminar o tempo planejado",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)};Switch(checked=notifications,onCheckedChange={enabled->if(enabled)enableTimerNotifications()else{notifications=false;TimerNotices.optIn(context,false);vm.refreshTimerNotice()}})}
        if(!noticeAllowed)TextButton(onClick={enableTimerNotifications()}){Text("Ativar notificações do cronômetro")}
        TextButton(onClick={context.startActivity(Intent(SystemSettings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(SystemSettings.EXTRA_APP_PACKAGE,context.packageName).putExtra(SystemSettings.EXTRA_CHANNEL_ID,TimerNotices.CHANNEL))}){Text("Som do fim do tempo no Android")}
        if(notifications){TextButton(onClick={TimerNotices.show(context,true)}){Text("Testar alerta")};if(Build.VERSION.SDK_INT>=31&&!context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms())TextButton(onClick={context.startActivity(Intent(SystemSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:${context.packageName}")))}){Text("Permitir avisos precisos")}}
        OutlinedButton(onClick={reminderSettings=true},modifier=Modifier.fillMaxWidth()){Text("Lembretes de estudo")}
        Text(if(DailyReminders.read(context).enabled)"Lembretes configurados neste aparelho."else"Lembretes diários desativados.",style=MaterialTheme.typography.bodySmall)
    },integrations={
        Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text("Preferir app do Gran",style=MaterialTheme.typography.bodyMedium);Text("Abrir questões com os filtros do caderno",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)};Switch(preferGranApp,{preferGranApp=it;preferences.edit().putBoolean("prefer_gran_app",it).apply()})}
    },account={
        HorizontalDivider()
        if(account==null){
            Text("Entre com a mesma conta Google usada no site para compartilhar planos, estudos e links.")
            Text("Os registros feitos no modo local continuam separados da conta.",style=MaterialTheme.typography.bodySmall)
            Button(onClick={vm.signIn(context as Activity)}){Text("Entrar com Google")}
        }else{
            Text(account!!.name,fontWeight=FontWeight.Bold);Text(account!!.email,style=MaterialTheme.typography.bodySmall)
            Text(sync.text,color=if(sync.failed)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
            Text(if(pending==0)"Nenhuma alteração aguardando envio." else "$pending alterações aguardando envio.",style=MaterialTheme.typography.bodySmall)
            if(sync.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            Button(enabled=!sync.busy,onClick={vm.synchronize()}){Text("Sincronizar agora")}
            if(sync.conflict){
                OutlinedButton(onClick={confirmLocal=true}){Text("Reaplicar alterações locais")}
                TextButton(onClick={confirmRemote=true}){Text("Manter versão do site")}
            }
            if(guestCount>0)OutlinedButton(onClick={confirmImport=true}){Text("Trazer $guestCount registros deste aparelho")}
            TextButton(onClick={exportOwner=account!!.uid;export.launch("gabaritei-backup-${LocalDate.now()}.json")}){Text("Exportar cópia de segurança")}
            TextButton(onClick={GoogleDrivePdfClient.clearToken();vm.signOut();accountDialog=false}){Text("Sair desta conta")}
        }
    })
    AppUpdateHost(updates,updateDialog,allowPrompt=account!=null&&ready&&!studyIntro&&tab==0&&!accountDialog&&!newsDialog&&!moreMenu&&!achievementDialog&&timer?.startedElapsed==null&&!practiceBusy&&record==null&&!freeStudy&&creatingPlan==null&&!timerScreen&&activePdf==null,installationBlock=when{timer?.startedElapsed!=null->"Pause o cronômetro antes de instalar a atualização.";activePdf!=null->"Feche o leitor de PDF antes de instalar a atualização.";practiceBusy->"Aguarde a operação de estudo terminar antes de instalar.";practiceUnsaved->"Salve o progresso do caderno antes de instalar.";record!=null||freeStudy||creatingPlan!=null->"Salve o registro antes de instalar.";else->null}){updateDialog=false}
    if(newsDialog)ReleaseNewsDialog(updates){newsDialog=false}
    if(reminderSettings)ReminderSettingsDialog{reminderSettings=false}
    if(achievementDialog)AchievementsDialog(achievements){achievementDialog=false;accountDialog=achievementFromSettings}
    creatingPlan?.let{p->CreatePlanDialog(p,onClose={creatingPlan=null},onCreate={routine,done->vm.createPlan(p,routine){message->if(message==null){creatingPlan=null;tab=0;focusMinutes=routine.blockMinutes}else done(message)}})}
    if(confirmImport)AlertDialog(onDismissRequest={confirmImport=false},title={Text("Trazer os estudos locais?")},text={Text("Os $guestCount registros locais serão incluídos na conta ${account?.email.orEmpty()}. A cópia local será mantida e repetir a importação não duplicará os mesmos registros.")},confirmButton={TextButton(onClick={confirmImport=false;vm.importGuest()}){Text("Trazer estudos")}},dismissButton={TextButton(onClick={confirmImport=false}){Text("Cancelar")}})
    if(confirmLocal)AlertDialog(onDismissRequest={confirmLocal=false},title={Text("Reaplicar alterações locais?")},text={Text("Os registros e links pendentes serão aplicados sobre o histórico atual. Exclusões de planos e tópicos feitas no site continuam protegidas.")},confirmButton={TextButton(onClick={confirmLocal=false;vm.synchronize(true)}){Text("Reaplicar")}},dismissButton={TextButton(onClick={confirmLocal=false}){Text("Cancelar")}})
    if(confirmRemote)AlertDialog(onDismissRequest={confirmRemote=false},title={Text("Manter os dados do site?")},text={Text("As alterações pendentes serão guardadas em uma cópia local de recuperação e deixarão de ser enviadas. O app baixará o histórico do site.")},confirmButton={TextButton(onClick={confirmRemote=false;vm.keepRemote()}){Text("Manter versão do site")}},dismissButton={TextButton(onClick={confirmRemote=false}){Text("Cancelar")}})
    pendingRemoval?.let { entry ->
        fun resolveRemoval(confirmed: Boolean) {
            pendingRemoval = null
            localPdfs = LocalPdfStore.resolveRemoval(pdfDir, entry, confirmed)
        }
        AlertDialog(
            onDismissRequest = { resolveRemoval(false) },
            title = { Text("Remover PDF do aparelho?") },
            text = { Text("Ao remover “${entry.name}”, você perderá os grifos, desenhos, notas, favoritos e o progresso local em todos os assuntos. As anotações só existem neste aparelho. Essa ação é permanente.") },
            dismissButton = { TextButton(onClick = { resolveRemoval(false) }) { Text("Cancelar") } },
            confirmButton = {
                TextButton(onClick = { resolveRemoval(true) }) {
                    Text("Remover cópia e anotações", color = MaterialTheme.colorScheme.error)
                }
            }
        )
    }
    unavailableCloudPdf?.let { pdf ->
        LibraryPdfUnavailableDialog(
            pdf = pdf,
            onDismiss = { unavailableCloudPdf = null },
            onLinkLocalPdf = { target ->
                pendingCloudLink = target
                activePdfTopicName = plan?.topics?.find { it.id == target.topic }?.name.orEmpty()
                pdfPicker.launch(arrayOf("application/pdf"))
            },
            onOpenWeb = onOpen
        )
    }
    driveFailure?.let { (failedPdf, reason) ->
        AlertDialog(
            onDismissRequest = { driveFailure = null },
            title = { Text("Não foi possível baixar do Drive") },
            text = { Text("$reason\n\nVocê pode tentar novamente, vincular uma cópia salva no celular ou abrir na versão web.") },
            confirmButton = {
                TextButton(onClick = { val target = failedPdf; driveFailure = null; startDrivePdfDownload(target) }) {
                    Text("Tentar novamente")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = { val target = failedPdf; driveFailure = null; pendingCloudLink = target; pdfPicker.launch(arrayOf("application/pdf")) }) {
                        Text("Escolher no celular")
                    }
                    TextButton(onClick = { val target = failedPdf; driveFailure = null; onOpen(target.url) }) {
                        Text("Web")
                    }
                    TextButton(onClick = { driveFailure = null }) {
                        Text("Fechar")
                    }
                }
            }
        )
    }
    if(howTo)AlertDialog(onDismissRequest={howTo=false},title={Text("Como usar?")},text={Text("Toque no subtópico para resolver. Se houver mais de um link, escolha a plataforma. Pressione o subtópico para editar ou adicionar links.")},confirmButton={TextButton(onClick={howTo=false}){Text("Fechar")}})
    if(picker&&plan!=null) TopicPicker(plan,progress.filter{it.planId==plan.id},selected?.id,onClose={picker=false},onSelect={vm.select(plan,it);picker=false})
    record?.let { (p,t) -> StudyRecordBottomSheet(p,t,recordingTimer,vm,recordCategory,recordingBlock,startingMaterial,recentMaterials,initialMinutes=recordInitialMinutes,onClose={record=null;recordingTimer=null;recordInitialMinutes=null;recordCategory="";recordingBlock="";startingMaterial=MaterialDraft()}) }
    chooseLink?.let{t->if(plan!=null)NotebookChooser(t,notebookLinks[t.id].orEmpty().distinctBy{it.url},onClose={chooseLink=null},onOpen={chooseLink=null;onOpen(it)})}
    editLink?.let{t->if(plan!=null)NotebookLinksDialog(t,notebookLinks[t.id].orEmpty(),onClose={editLink=null},onSave={old,url,name,remove,done->vm.saveNotebookLink(plan,t,old,url,name,remove,done)})}
    discard?.let { t -> AlertDialog(onDismissRequest={discard=null},title={Text("Descartar cronômetro?")},text={Text("Este tempo não será registrado no histórico.")},confirmButton={TextButton(onClick={vm.discard(t);discard=null}){Text("Descartar")}},dismissButton={TextButton(onClick={discard=null}){Text("Continuar estudando")}}) }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun TopicPicker(plan:Plan,progress:List<Progress>,selected:String?,onClose:()->Unit,onSelect:(Topic)->Unit) {
    var search by rememberSaveable{mutableStateOf("")}
    Dialog(onDismissRequest=onClose,properties=DialogProperties(usePlatformDefaultWidth=false)) {
        Surface(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),color=MaterialTheme.colorScheme.background) {
            Column(Modifier.padding(16.dp)) {
                Row(verticalAlignment=Alignment.CenterVertically){Text("O que estudar?",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge);IconButton(onClick=onClose){Icon(Icons.Outlined.Close,"Fechar")}}
                OutlinedTextField(search,{search=it},label={Text("Buscar tópico do edital")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp),contentPadding=PaddingValues(vertical=12.dp)) {
                    val ds=plan.disciplines.filter { d -> d.topics.any{it.name.contains(search,true)}||d.name.contains(search,true) }
                    if(ds.isEmpty())item{Text("Nenhum tópico encontrado.")}
                    items(ds,key={it.id}) { d ->
                        var expanded by rememberSaveable(d.id){mutableStateOf(false)}
                        Block {
                            ExpandableTitle(d.name,expanded){expanded=!expanded}
                            if(expanded||search.isNotBlank())d.topics.filter{it.name.contains(search,true)||d.name.contains(search,true)}.forEach { t ->
                                TextButton(onClick={onSelect(t)},contentPadding=PaddingValues(horizontal=8.dp,vertical=6.dp),shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()) {
                                    RadioButton(selected=t.id==selected,onClick=null)
                                    Column(Modifier.weight(1f)){Text(t.name,color=MaterialTheme.colorScheme.onSurface);if(progress.any{it.topicId==t.id&&it.completed})Text("Concluído",style=MaterialTheme.typography.labelSmall)}
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
@Composable private fun RecordDialog(plan:Plan,topic:Topic,timer:Timer?,vm:PilotViewModel,initialCategory:String,blockReference:String,initialMaterial:MaterialDraft,recent:List<MaterialProgress>,onClose:()->Unit) {
    val id=remember{timer?.sessionId?:UUID.randomUUID().toString()}
    var minutes by rememberSaveable{mutableStateOf("")};var questions by rememberSaveable{mutableStateOf("0")};var correct by rememberSaveable{mutableStateOf("0")}
    var completed by rememberSaveable{mutableStateOf(false)};var saving by remember{mutableStateOf(false)}
    var validationMessage by remember{mutableStateOf<String?>(null)}
    var category by rememberSaveable{mutableStateOf(initialCategory)}
    var studyDate by rememberSaveable{mutableStateOf(LocalDate.now().toString())}
    var materialDraft by rememberSaveable(stateSaver=MaterialDraft.saver){mutableStateOf(initialMaterial)}
    var studyNotes by rememberSaveable{mutableStateOf(topic.studyNotes)}
    AlertDialog(onDismissRequest={if(!saving)onClose()},title={Text("Registrar estudo")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(topic.name)
            Choice("Categoria",category,listOf("" to "Automática","teoria" to "Teoria","questoes" to "Questões","revisao" to "Revisão")){category=it}
            if(timer==null)StudyDateField("Data do estudo",studyDate){studyDate=it}
            if(timer==null)OutlinedTextField(minutes,{minutes=it},label={Text("Minutos estudados")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),singleLine=true)
            else Text("Tempo estudado: ${duration(timer.seconds)}")
            OutlinedTextField(questions,{questions=it},label={Text("Questões resolvidas")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),singleLine=true)
            OutlinedTextField(correct,{correct=it},label={Text("Acertos")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),singleLine=true)
            StudyMaterialFields(materialDraft,recent){materialDraft=it}
            Row(verticalAlignment=Alignment.CenterVertically){Checkbox(completed,{completed=it});Text("Concluir tópico no edital")}
            if(completed)OutlinedTextField(studyNotes,{studyNotes=it.take(2000)},Modifier.fillMaxWidth(),
                label={Text("Observações do tópico (opcional)")},placeholder={Text("Pontos importantes, dúvidas ou o que revisar")},minLines=3,maxLines=6)
            validationMessage?.let{Text(it,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)}
        }
    },confirmButton={TextButton(enabled=!saving,onClick={
        val m=minutes.toLongOrNull();val q=questions.toIntOrNull();val c=correct.toIntOrNull()
        if((timer==null&&(m==null||m !in 1..1440))||q==null||c==null){validationMessage="Informe de 1 a 1.440 minutos e quantidades válidas de questões.";return@TextButton}
        val input=StudyInput(timer?.seconds?:((m?:0)*60),q,c)
        val validation=StudyRules.error(input)
        if(validation!=null){validationMessage=validation;return@TextButton}
        val day=runCatching{LocalDate.parse(studyDate)}.getOrNull();if(day==null||day.isAfter(LocalDate.now())){validationMessage="Confira a data do estudo.";return@TextButton}
        val material=try{materialDraft.parse()}catch(e:IllegalArgumentException){validationMessage=e.message;return@TextButton}
        validationMessage=null;saving=true;vm.save(plan,topic,input,completed,timer,id,category,day,blockReference=blockReference,material=material,studyNotes=studyNotes,failed={saving=false;validationMessage="Não foi possível salvar. Tente novamente."}){onClose()}
    }){Text(if(saving)"Salvando…" else "Salvar registro")}},dismissButton={TextButton(enabled=!saving,onClick=onClose){Text("Cancelar")}})
}
internal fun searchKey(value:String)=java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}"),"").lowercase(Locale.ROOT)
@Composable private fun WeekSummary(sessions: List<StudyActivity>, onDay: (LocalDate) -> Unit) {
    val today = LocalDate.now()
    val monday = today.minusDays((today.dayOfWeek.value - 1).toLong())
    GabariteiCard {
        Text("Sua semana", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            (0..6).forEach { i ->
                val day = monday.plusDays(i.toLong())
                val min = sessions.filter { it.date == day }.sumOf { it.minutes }.toInt()
                val isToday = day == today
                val studied = min > 0
                Surface(
                    onClick = { onDay(day) },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(14.dp),
                    color = when {
                        isToday -> GabariteiTokens.PrimaryAction
                        studied -> GabariteiTokens.successBg()
                        else -> GabariteiTokens.inputContainer()
                    },
                    border = BorderStroke(
                        1.dp,
                        when {
                            isToday -> GabariteiTokens.PrimaryAction
                            studied -> GabariteiTokens.successBorder()
                            else -> MaterialTheme.colorScheme.outlineVariant
                        }
                    )
                ) {
                    Column(Modifier.padding(vertical = 9.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            listOf("Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom")[i],
                            fontSize = 10.sp,
                            color = if (isToday) Color.White.copy(alpha = 0.85f) else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            "${day.dayOfMonth}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = if (isToday) Color.White else MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            "${min}m",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isToday) Color.White else if (studied) GabariteiTokens.success() else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable internal fun PlanLogo(plan:Plan,modifier:Modifier=Modifier){
    val context=LocalContext.current
    val photo=remember(plan.details){runCatching{JSONObject(plan.details).optString("foto")}.getOrDefault("")}
    val bitmap by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null,plan.logoAsset,photo){value=withContext(Dispatchers.IO){OrgLogos.load(context,plan.logoAsset,photo)?.asImageBitmap()}}
    if(bitmap==null)Icon(painterResource(R.drawable.book_outline),null,modifier,tint=MaterialTheme.colorScheme.primary)else Image(bitmap!!,null,modifier)
}
