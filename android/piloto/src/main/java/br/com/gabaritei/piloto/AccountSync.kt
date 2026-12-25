package br.com.gabaritei.piloto

import android.app.Activity
import android.content.Context
import android.util.Base64
import androidx.credentials.*
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.firestore.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import org.json.JSONObject
import java.security.SecureRandom
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

data class Account(val uid:String,val email:String,val name:String)
data class SyncStatus(val text:String="Entrar para sincronizar",val busy:Boolean=false,val conflict:Boolean=false,val failed:Boolean=false)

internal data class SnapshotFingerprint(val rev:Long,val syncGeneration:String,val updatedAt:String)

internal object SyncFastPath {
    fun fingerprintFromJson(json:String?):SnapshotFingerprint? {
        if(json.isNullOrBlank())return null
        val cfg=runCatching{JSONObject(json).optJSONObject("config")}.getOrNull()?:return null
        val rev=cfg.optLong("rev",0L)
        val gen=cfg.optString("syncGeneration")
        val updatedAt=cfg.optString("atualizadoEm")
        if(rev<=0L||gen.isBlank()||updatedAt.isBlank())return null
        return SnapshotFingerprint(rev,gen,updatedAt)
    }
    fun fingerprintFromMeta(meta:Map<String,Any>?):SnapshotFingerprint? {
        if(meta==null)return null
        if((meta["formato"] as? Number)?.toInt()!=2)return null
        val rev=(meta["rev"] as? Number)?.toLong()?:0L
        val gen=(meta["syncGeneration"] as? String).orEmpty()
        val updatedAt=(meta["updatedAt"] as? String).orEmpty()
        if(rev<=0L||gen.isBlank()||updatedAt.isBlank())return null
        return SnapshotFingerprint(rev,gen,updatedAt)
    }
    fun shouldIgnoreSnapshot(meta:Map<String,Any>?,localClientId:String,known:SnapshotFingerprint?):Boolean {
        if(meta==null)return true
        if((meta["clientId"] as? String)==localClientId)return true
        val fp=fingerprintFromMeta(meta)
        return fp!=null&&known!=null&&fp==known
    }
    fun metaMatchesLocal(meta:Map<String,Any>?,localJson:String?):Boolean {
        val remoteFp=fingerprintFromMeta(meta)?:return false
        val localFp=fingerprintFromJson(localJson)?:return false
        return remoteFp==localFp
    }
}

class AccountSync(private val context:Context, firebaseApp:FirebaseApp?=null) {
    val auth:FirebaseAuth
    private val cloud:FirebaseFirestore
    val account=MutableStateFlow<Account?>(null)
    val status=MutableStateFlow(SyncStatus())
    private val lock=Mutex()
    private val backgroundScope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private val clientId="android-"+UUID.randomUUID().toString()
    private var listener:ListenerRegistration?=null
    private var authListener:FirebaseAuth.AuthStateListener
    @Volatile private var lastConfirmedUid:String?=null
    @Volatile private var lastConfirmed:SnapshotFingerprint?=null
    init {
        if(firebaseApp==null&&FirebaseApp.getApps(context).none{it.name==FirebaseApp.DEFAULT_APP_NAME})FirebaseApp.initializeApp(context,FirebaseOptions.Builder()
            .setApplicationId(context.getString(R.string.firebase_app_id)).setApiKey(context.getString(R.string.firebase_api_key)).setProjectId(context.getString(R.string.firebase_project_id)).build())
        val app=firebaseApp?:FirebaseApp.getInstance()
        auth=FirebaseAuth.getInstance(app);cloud=FirebaseFirestore.getInstance(app)
        account.value=auth.currentUser?.let{Account(it.uid,it.email.orEmpty(),it.displayName.orEmpty())}
        authListener=FirebaseAuth.AuthStateListener{a->
            val next=a.currentUser?.let{Account(it.uid,it.email.orEmpty(),it.displayName.orEmpty())}
            if(next?.uid!=lastConfirmedUid){lastConfirmedUid=null;lastConfirmed=null}
            account.value=next
        }
        auth.addAuthStateListener(authListener)
    }
    suspend fun publicCatalog():org.json.JSONArray {
        val rows=cloud.document("public/catalogo").get(Source.SERVER).await().data?.get("editais") as? List<*> ?: error("Catálogo público indisponível.")
        return org.json.JSONArray(rows)
    }
    suspend fun signIn(activity:Activity) {
        val nonce=ByteArray(32).also{SecureRandom().nextBytes(it)}.let{Base64.encodeToString(it,Base64.NO_WRAP or Base64.URL_SAFE or Base64.NO_PADDING)}
        val request=GetCredentialRequest.Builder().addCredentialOption(GetGoogleIdOption.Builder().setServerClientId(context.getString(R.string.firebase_web_client_id)).setFilterByAuthorizedAccounts(false).setAutoSelectEnabled(false).setNonce(nonce).build()).build()
        val result=CredentialManager.create(activity).getCredential(activity,request).credential
        require(result is CustomCredential && result.type==GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL){"Não foi possível obter a conta Google."}
        val token=GoogleIdTokenCredential.createFrom(result.data).idToken
        require(JSONObject(String(Base64.decode(token.split('.')[1],Base64.URL_SAFE))).optString("nonce")==nonce){"A resposta do login não corresponde a este pedido."}
        auth.signInWithCredential(GoogleAuthProvider.getCredential(token,null)).await()
    }
    suspend fun signOut(){
        lastConfirmedUid=null;lastConfirmed=null
        auth.signOut();runCatching{CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())};status.value=SyncStatus()
    }
    fun observe(uid:String,onRemote:(Map<String,Any>?)->Unit) {
        listener?.remove()
        listener=cloud.document("users/$uid/state/current").addSnapshotListener{snap,error->
            if(account.value?.uid!=uid)return@addSnapshotListener
            if(error!=null){status.value=SyncStatus("Não foi possível atualizar a nuvem. Seus dados continuam no aparelho.",failed=true)}
            else if(snap!=null&&!snap.metadata.isFromCache){
                val data=snap.data
                val known=if(lastConfirmedUid==uid)lastConfirmed else null
                if(SyncFastPath.shouldIgnoreSnapshot(data,clientId,known))return@addSnapshotListener
                onRemote(data)
            }
        }
    }
    private fun validateParts(parts:List<String>,meta:Map<String,Any>):String {
        val json=parts.joinToString("");val cfg=JSONObject(json).optJSONObject("config")
        require((cfg?.optLong("rev")?:0)==(meta["rev"] as? Number)?.toLong()){ "Versões inconsistentes do histórico." }
        if(meta["syncGeneration"]!=null)require(cfg?.optString("syncGeneration")==meta["syncGeneration"]){"Versão principal inconsistente."}
        return json
    }
    private fun read(tx:Transaction,ref:DocumentReference,meta:Map<String,Any>?):String? {
        if(meta==null)return null
        if(meta["formato"]==null){val value=meta["state"] as? Map<*,*> ?: error("Histórico remoto inválido.");return JSONObject(value).toString()}
        require((meta["formato"] as? Number)?.toInt()==2){"Atualize o aplicativo para ler este formato de histórico."}
        val n=(meta["chunks"] as? Number)?.toInt()?:0;require(n in 1..24){"Metadados do histórico inválidos."}
        val parts=(0 until n).map{i->
            val d=tx.get(ref.parent.document("${ref.id}-chunk-${i.toString().padStart(2,'0')}")).data?:error("Falta uma parte do histórico.")
            require((d["index"] as? Number)?.toInt()==i&&d["rev"]==meta["rev"]&&d["payload"] is String){"Uma parte do histórico está corrompida."}
            d["payload"] as String
        }
        return validateParts(parts,meta)
    }
    // Leitura paralela fora de transação: baixa todos os chunks ao mesmo tempo.
    // Se uma escrita concorrente mudar a revisão no meio, retorna null para cair na leitura transacional.
    private suspend fun readParallel(ref:DocumentReference,meta:Map<String,Any>):String? {
        if(meta["formato"]==null){
            val value=meta["state"] as? Map<*,*> ?: error("Histórico remoto inválido.")
            return JSONObject(value).toString()
        }
        require((meta["formato"] as? Number)?.toInt()==2){"Atualize o aplicativo para ler este formato de histórico."}
        val n=(meta["chunks"] as? Number)?.toInt()?:0;require(n in 1..24){"Metadados do histórico inválidos."}
        val expectedRev=(meta["rev"] as? Number)?.toLong()?:return null
        val docs=coroutineScope {
            (0 until n).map { i ->
                async { ref.parent.document("${ref.id}-chunk-${i.toString().padStart(2,'0')}").get(Source.SERVER).await().data }
            }.awaitAll()
        }
        val parts=ArrayList<String>(n)
        for(i in 0 until n){
            val d=docs[i]?:return null
            val idx=(d["index"] as? Number)?.toInt()
            val partRev=(d["rev"] as? Number)?.toLong()
            val payload=d["payload"] as? String
            if(idx!=i||partRev!=expectedRev||payload==null)return null
            parts+=payload
        }
        return runCatching{validateParts(parts,meta)}.getOrNull()
    }
    private fun rememberConfirmed(uid:String,json:String?,meta:Map<String,Any>?=null) {
        val fp=SyncFastPath.fingerprintFromMeta(meta)?:SyncFastPath.fingerprintFromJson(json)
        if(fp!=null){lastConfirmedUid=uid;lastConfirmed=fp}
    }
    private fun scheduleDailyBackup(uid:String,previousJson:String?) {
        if(previousJson.isNullOrBlank())return
        val today=LocalDate.now()
        val prefs=context.getSharedPreferences("sync_backups",Context.MODE_PRIVATE)
        val prefKey="backup_day_$uid"
        if(prefs.getString(prefKey,null)==today.toString())return
        backgroundScope.launch {
            runCatching {
                if(account.value?.uid!=uid)return@launch
                val backupRef=cloud.document("users/$uid/state/backup-${today.dayOfWeek.value%7}")
                val old=JSONObject(previousJson);val oldRev=old.obj("config").optLong("rev")
                val now=Instant.now().toString()
                cloud.runTransaction { tx ->
                    val backupMeta=tx.get(backupRef).data
                    if((backupMeta?.get("criadoEm") as? String)?.startsWith(today.toString())==true)return@runTransaction
                    val parts=StateCompat.chunks(previousJson)
                    val oldCount=(backupMeta?.get("chunks") as? Number)?.toInt()?:0
                    parts.forEachIndexed{i,p->tx.set(backupRef.parent.document("${backupRef.id}-chunk-${i.toString().padStart(2,'0')}"),mapOf("payload" to p,"index" to i,"rev" to oldRev,"savedAt" to FieldValue.serverTimestamp()))}
                    for(i in parts.size until minOf(24,oldCount))tx.delete(backupRef.parent.document("${backupRef.id}-chunk-${i.toString().padStart(2,'0')}"))
                    tx.set(backupRef,mapOf("formato" to 2,"chunks" to parts.size,"criadoEm" to now,"clientId" to clientId,"rev" to oldRev,"resumo" to StateCompat.summary(old),"savedAt" to FieldValue.serverTimestamp()))
                }.await()
                prefs.edit().putString(prefKey,today.toString()).apply()
            }
        }
    }
    suspend fun synchronize(uid:String,dao:PilotDao,force:Boolean=false,hintedMeta:Map<String,Any>?=null) = lock.withLock {
        if(account.value?.uid!=uid)return@withLock
        val pending=dao.pendingNow()
        val localJson=dao.currentSnapshot()?.json
        status.value=SyncStatus(if(pending.isEmpty())"Atualizando histórico…" else "Enviando ${pending.size} alterações…",true)
        try {
            val ref=cloud.document("users/$uid/state/current")
            if(pending.isEmpty()){
                val meta=hintedMeta?:ref.get(Source.SERVER).await().data
                check(auth.currentUser?.uid==uid){"A conta mudou durante a sincronização."}
                if(meta==null){
                    if(localJson==null)dao.acceptRemote(StateCompat.empty().toString(),emptyList())
                    status.value=SyncStatus("Sincronizado")
                    return@withLock
                }
                if(SyncFastPath.metaMatchesLocal(meta,localJson)){
                    rememberConfirmed(uid,localJson,meta)
                    status.value=SyncStatus("Sincronizado")
                    return@withLock
                }
                val fastJson=readParallel(ref,meta)
                if(fastJson!=null){
                    if(account.value?.uid==uid){
                        dao.acceptRemote(fastJson,emptyList())
                        rememberConfirmed(uid,fastJson,meta)
                        status.value=SyncStatus("Sincronizado")
                    }
                    return@withLock
                }
            }
            var previousForBackup:String?=null
            val result=cloud.runTransaction { tx ->
                check(auth.currentUser?.uid==uid){"A conta mudou durante a sincronização."}
                val meta=tx.get(ref).data
                // Se o documento principal travado pela transação está na mesma revisão
                // exata já salva no banco local (Room), evitamos reler todos os chunks em fila.
                val previous=if(localJson!=null&&SyncFastPath.metaMatchesLocal(meta,localJson)) localJson else read(tx,ref,meta)
                val before=previous?:StateCompat.empty().toString()
                if(pending.isEmpty())return@runTransaction before
                previousForBackup=previous
                val next=JSONObject(StateCompat.apply(before,pending,force))
                val now=Instant.now().toString();val config=next.obj("config")
                val rev=maxOf(config.optLong("rev"),(meta?.get("rev") as? Number)?.toLong()?:0)+1
                config.put("rev",rev).put("atualizadoEm",now)
                if(config.optString("syncGeneration").isEmpty())config.put("syncGeneration","auto-$clientId").put("syncGenerationCreatedAt",now)
                fun writeParts(target:DocumentReference,json:String,r:Long,oldCount:Int):Int {
                    val parts=StateCompat.chunks(json)
                    parts.forEachIndexed{i,p->tx.set(target.parent.document("${target.id}-chunk-${i.toString().padStart(2,'0')}"),mapOf("payload" to p,"index" to i,"rev" to r,"savedAt" to FieldValue.serverTimestamp()))}
                    for(i in parts.size until minOf(24,oldCount))tx.delete(target.parent.document("${target.id}-chunk-${i.toString().padStart(2,'0')}"))
                    return parts.size
                }
                check(auth.currentUser?.uid==uid){"A conta mudou durante a sincronização."}
                val json=next.toString();val count=writeParts(ref,json,rev,(meta?.get("chunks") as? Number)?.toInt()?:0)
                tx.set(ref,mapOf("formato" to 2,"chunks" to count,"updatedAt" to now,"clientId" to clientId,"syncGeneration" to config.getString("syncGeneration"),"rev" to rev,"resumo" to StateCompat.summary(next),"savedAt" to FieldValue.serverTimestamp()))
                json
            }.await()
            if(account.value?.uid==uid){
                dao.acceptRemote(result,pending.map{it.id})
                rememberConfirmed(uid,result)
                status.value=SyncStatus("Sincronizado")
                scheduleDailyBackup(uid,previousForBackup)
            }
        } catch(e:Exception){
            if(account.value?.uid==uid){
                val conflict=generateSequence<Throwable>(e){it.cause}.filterIsInstance<SyncConflict>().firstOrNull()
                status.value=SyncStatus(conflict?.message?:"Sem sincronização agora. Os registros continuam salvos; tente novamente ao conectar.",conflict=conflict!=null,failed=true)
            }
        }
    }
    internal suspend fun practiceList(kind:String):List<JSONObject>{
        require(kind in setOf("questionSets","essays"));val uid=auth.currentUser?.uid?:error("Entre com Google para acessar seus cadernos.")
        val rows=cloud.collection("users/$uid/$kind").orderBy("atualizadoEm",Query.Direction.DESCENDING).limit(50).get().await()
        check(auth.currentUser?.uid==uid){"A conta mudou."}
        val result=mutableListOf<JSONObject>()
        for(item in rows.documents){val value=runCatching{JSONObject(item.getString("conteudo")!!).put("id",item.id)}.getOrNull()?:continue
            if(kind=="questionSets"&&value.optString("excluidoEm").isNotBlank()){check(auth.currentUser?.uid==uid);item.reference.delete().await()}else result+=value
        };return result
    }
    internal suspend fun deleteBank(id:String){
        val uid=auth.currentUser?.uid?:error("Entre com Google para excluir.");require(id.matches(Regex("[a-zA-Z0-9_-]{1,100}")))
        cloud.document("users/$uid/questionSets/$id").delete().await();check(auth.currentUser?.uid==uid){"A conta mudou."}
    }
    internal suspend fun practiceSave(kind:String,input:JSONObject):JSONObject{
        require(kind in setOf("questionSets","essays"));val uid=auth.currentUser?.uid?:error("Entre com Google para salvar.")
        val value=JSONObject(input.toString());val id=value.optString("id").ifBlank{UUID.randomUUID().toString()};require(id.matches(Regex("[a-zA-Z0-9_-]{1,100}")))
        val now=Instant.now().toString();value.put("id",id).put("criadoEm",value.optString("criadoEm").ifBlank{now}).put("atualizadoEm",now)
        if(kind=="questionSets")NativePractice.validateBank(value)else NativePractice.validateEssay(value)
        val fields=mutableMapOf<String,Any>("conteudo" to value.toString(),"criadoEm" to value.getString("criadoEm"),"atualizadoEm" to now)
        if(kind=="questionSets")fields.putAll(mapOf("nome" to value.getString("nome"),"quantidade" to value.getJSONArray("questoes").length(),"arquivadoEm" to value.optString("arquivadoEm")))else fields.putAll(mapOf("tema" to value.getString("tema"),"excluidoEm" to value.optString("excluidoEm")))
        cloud.document("users/$uid/$kind/$id").set(fields).await();check(auth.currentUser?.uid==uid){"A conta mudou. O registro foi salvo na conta anterior."};return value
    }
    internal fun canUseOpenBotEssays():Boolean{
        val u=auth.currentUser?:return false
        if(!u.isEmailVerified)return false
        val expected=when(u.uid){
            "RAsqVsn3LKfinbm2OJzJzYdvny23"->"casar70@gmail.com"
            "RbbSCeB4xoYyGVOwZocyr3N9S2R2"->"fafa.medeiros1702@gmail.com"
            else->return false
        }
        return u.email?.trim()?.lowercase()==expected
    }
    internal suspend fun listOpenBotEssayJobs():Map<String,JSONObject>{
        if(!canUseOpenBotEssays())return emptyMap()
        val uid=auth.currentUser?.uid?:return emptyMap()
        val rows=cloud.collection("users/$uid/essayCorrectionJobs").get().await()
        check(auth.currentUser?.uid==uid){"A conta mudou."}
        return rows.documents.associate{d->d.id to JSONObject(d.data.orEmpty()).put("essayId",d.id)}
    }
    internal suspend fun submitEssayOpenBot(input:JSONObject):Pair<JSONObject,JSONObject>{
        val uid=auth.currentUser?.uid?:error("Entre com Google para enviar sua redação.")
        require(canUseOpenBotEssays()){"A correção automática via OpenBot está disponível apenas para as contas autorizadas."}
        val base=if(input.optJSONObject("avaliacao")!=null)NativePractice.newVersion(input)else JSONObject(input.toString())
        base.put("excluidoEm","")
        NativePractice.validateEssay(base)
        require(base.optString("texto").trim().length>=150){"Use pelo menos 150 caracteres."}
        val saved=practiceSave("essays",base)
        val essayId=saved.getString("id")
        val contentHash=NativePractice.essayContentHash(saved)
        val ref=cloud.document("users/$uid/essayCorrectionJobs/$essayId")
        val snap=ref.get(Source.SERVER).await()
        check(auth.currentUser?.uid==uid){"A conta mudou."}
        val existing=if(snap.exists())JSONObject(snap.data.orEmpty())else null
        if(existing!=null&&existing.optString("status") in setOf("queued","processing")){
            return saved to existing.put("duplicated",true)
        }
        if(existing!=null&&existing.optString("status")=="completed"&&existing.optString("contentHash")==contentHash){
            return saved to existing.put("duplicated",true)
        }
        require(existing==null||existing.optString("status")=="failed"){"Esta redação já possui um envio registrado. Crie uma nova versão para corrigir novamente."}
        val attempt=(existing?.optInt("attempt",1)?:0)+1
        require(attempt<=10){"Limite de reenvios atingido para esta redação."}
        val now=Instant.now().toString()
        val requestId="req-"+UUID.randomUUID().toString().replace(Regex("[^a-zA-Z0-9_-]"),"")
        val jobMap=mapOf(
            "essayId" to essayId,
            "requestId" to requestId,
            "contentHash" to contentHash,
            "tema" to saved.getString("tema"),
            "status" to "queued",
            "provider" to "openbot",
            "agent" to "papiro",
            "attempt" to attempt,
            "requestedAt" to now,
            "updatedAt" to now,
            "errorMessage" to ""
        )
        ref.set(jobMap).await()
        check(auth.currentUser?.uid==uid){"A conta mudou."}
        return saved to JSONObject(jobMap).put("duplicated",false)
    }
    internal suspend fun practiceAIStatus():String{
        val uid=auth.currentUser?.uid?:return "Entre com Google para configurar sua IA."
        val entries=listOf("groq" to "Groq", "aiPersonal" to "Gemini", "ai" to "Gemini")
        val snaps=coroutineScope {
            entries.map { (document, label) ->
                async { label to cloud.document("users/$uid/privateSettings/$document").get(Source.SERVER).await() }
            }.awaitAll()
        }
        check(auth.currentUser?.uid==uid){"A conta mudou."}
        val active=mutableListOf<String>()
        for((label,snapshot) in snaps){
            if(snapshot.exists()&&active.none{it.startsWith(label)})active+="$label · ${snapshot.getString("model").orEmpty()}"
        }
        return active.joinToString("\n").ifBlank{"Conecte sua própria chave Gemini ou Groq para gerar questões."}
    }
    internal suspend fun configurePracticeAI(key:String,provider:String,model:String){
        val uid=auth.currentUser?.uid?:error("Entre com Google para configurar sua IA.")
        PersonalAI.checkAccess(key,provider,model)
        check(auth.currentUser?.uid==uid){"A conta mudou. Reabra a configuração."}
        cloud.document("users/$uid/privateSettings/${if(provider=="groq")"groq"else"aiPersonal"}").set(mapOf("apiKey" to key,"model" to model,"freeOnly" to true)).await()
        check(auth.currentUser?.uid==uid){"A conta mudou. Reabra a configuração."}
    }
    internal suspend fun practiceCredential(files:Boolean=false):JSONObject{
        val uid=auth.currentUser?.uid?:error("Entre com Google para usar a IA.")
        if(!files){val groq=cloud.document("users/$uid/privateSettings/groq").get(Source.SERVER).await();check(auth.currentUser?.uid==uid){"A conta mudou."};if(groq.exists())return JSONObject(groq.data!!).put("provider","groq")}
        val personal=cloud.document("users/$uid/privateSettings/aiPersonal").get(Source.SERVER).await()
        val data=(if(personal.exists())personal else cloud.document("users/$uid/privateSettings/ai").get(Source.SERVER).await()).data?:error("Conecte sua chave em Materiais → Ajustar minha IA. Para PDF e foto, conecte Gemini.")
        check(auth.currentUser?.uid==uid){"A conta mudou."};require(data["freeOnly"]==true){"Este perfil não está configurado para a cota gratuita."}
        return JSONObject(data)
    }
    fun close(){listener?.remove();auth.removeAuthStateListener(authListener);backgroundScope.cancel()}
}
