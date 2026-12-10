package br.com.gabaritei.piloto

import android.accounts.Account
import android.app.Activity
import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL

private const val SCOPE = "https://www.googleapis.com/auth/notebook"
private const val NOTEBOOK_SITE = "https://notebook.google.com"
private const val PDF_LIMIT = 200L * 1024 * 1024
private val bookName = Regex("notebooks/([a-zA-Z0-9_-]+)")
private val sourceName = Regex("notebooks/[a-zA-Z0-9_-]+/sources/[a-zA-Z0-9_-]+")

private data class Book(val name: String, val title: String) {
    val url: String get() = "$NOTEBOOK_SITE/notebook/${name.substringAfter('/')}"
}
private data class LocalPdf(val uri: Uri, val title: String, val size: Long)
private class NotebookError(val status: Int, message: String) : IOException(message)

private class GeminiNotebookClient(private val token: String) {
    private fun request(path: String, type: String? = null, size: Long = 0, write: ((OutputStream) -> Unit)? = null): JSONObject {
        val connection = URL("https://notebook.googleapis.com$path").openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = if (type == "application/pdf") 120_000 else 20_000
            connection.setRequestProperty("Authorization", "Bearer $token")
            if (write != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", type)
                connection.setFixedLengthStreamingMode(size)
                connection.outputStream.use(write)
            }
            val status = connection.responseCode
            val ok = status in 200..299
            val response = (if (ok) connection.inputStream else connection.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (ok) return JSONObject(response)
            val reasons = runCatching { JSONObject(response).optJSONObject("error")?.optJSONArray("details")?.objects().orEmpty().map { it.optString("reason") } }.getOrDefault(emptyList())
            val message = when {
                status == 401 -> "A conexão expirou. Conecte sua conta novamente."
                "SERVICE_DISABLED" in reasons -> "A API do Gemini Notebook precisa ser ativada no projeto do Gabaritei."
                "WORKSPACE_ACCOUNT_NOT_SUPPORTED" in reasons -> "Use uma conta Google pessoal no Gabaritei."
                status == 404 -> "Abra o Gemini Notebook uma vez com esta conta e confira se o caderno ainda existe."
                status == 429 -> "O limite temporário do Google foi atingido. Tente mais tarde."
                else -> "O Google não aceitou a operação. Confira a conta e tente novamente."
            }
            throw NotebookError(status, message)
        } finally {
            connection.disconnect()
        }
    }

    private fun book(json: JSONObject, title: String = "Caderno sem título"): Book? {
        val name = json.optString("name")
        return if (bookName.matches(name)) Book(name, json.optString("displayName").ifBlank { title }) else null
    }

    suspend fun list(): List<Book> = withContext(Dispatchers.IO) {
        val books = mutableListOf<Book>()
        var page = ""
        do {
            val result = request("/v1/notebooks?pageSize=100" + if (page.isBlank()) "" else "&pageToken=${Uri.encode(page)}")
            books += result.optJSONArray("notebooks")?.objects().orEmpty().mapNotNull { book(it) }
            page = result.optString("nextPageToken")
        } while (page.isNotBlank())
        books
    }

    suspend fun create(title: String): Book = withContext(Dispatchers.IO) {
        val bytes = JSONObject().put("displayName", title).toString().toByteArray(Charsets.UTF_8)
        val result = request("/v1/notebooks", "application/json", bytes.size.toLong()) { it.write(bytes) }
        book(result, title) ?: throw IOException("O Google não retornou um caderno válido.")
    }

    suspend fun upload(book: Book, pdf: LocalPdf, resolver: ContentResolver): JSONObject? = withContext(Dispatchers.IO) {
        val query = "uploadType=media&source.displayName=${Uri.encode(pdf.title.take(500))}"
        request("/upload/v1/${book.name}/sources:upload?$query", "application/pdf", pdf.size) { output ->
            val input = resolver.openInputStream(pdf.uri) ?: throw IOException("Arquivo indisponível.")
            input.use { it.copyTo(output) }
        }.optJSONObject("source")
    }

    suspend fun source(name: String): JSONObject = withContext(Dispatchers.IO) {
        require(sourceName.matches(name))
        request("/v1/$name")
    }
}

private fun pdfInfo(resolver: ContentResolver, uri: Uri): LocalPdf {
    val metadata = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { row ->
        if (!row.moveToFirst()) return@use null
        val file = row.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let(row::getString).orEmpty()
        val size = row.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !row.isNull(it) }?.let(row::getLong) ?: -1L
        file to size
    }
    val name = metadata?.first.orEmpty().ifBlank { "Material.pdf" }
    val size = metadata?.second?.takeIf { it > 0 } ?: resolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L
    require(resolver.getType(uri) == "application/pdf" || name.endsWith(".pdf", true)) { "Selecione um arquivo PDF." }
    require(size in 1..PDF_LIMIT) { "Selecione um PDF com tamanho conhecido de até 200 MiB." }
    return LocalPdf(uri, name, size)
}

@Composable internal fun GeminiNotebookDialog(email: String?, onClose: () -> Unit, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val resolver = context.contentResolver
    val authorization = remember(context) { Identity.getAuthorizationClient(context) }
    var client by remember { mutableStateOf<GeminiNotebookClient?>(null) }
    var books by remember { mutableStateOf(emptyList<Book>()) }
    var destination by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var pdf by remember { mutableStateOf<LocalPdf?>(null) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var openedBook by remember { mutableStateOf<Book?>(null) }

    suspend fun connect(result: AuthorizationResult) {
        val access = result.accessToken ?: throw IOException("O Google não retornou a autorização.")
        val authorized = GeminiNotebookClient(access)
        val available = authorized.list()
        books = available
        destination = available.firstOrNull()?.name.orEmpty()
        client = authorized
        message = ""
    }

    fun runAction(fallback: String, action: suspend () -> Unit) {
        busy = true
        scope.launch {
            try { action() }
            catch (error: CancellationException) { throw error }
            catch (error: Exception) {
                if (error is NotebookError && error.status == 401) client = null
                message = (error as? NotebookError)?.message ?: fallback
            } finally { busy = false }
        }
    }

    val consent = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        if (result.resultCode != Activity.RESULT_OK) {
            busy = false
            message = "A conexão foi cancelada."
        } else runAction("O Google não autorizou a conexão. Confira a conta e tente novamente.") {
            connect(authorization.getAuthorizationResultFromIntent(result.data))
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) runAction("Selecione um PDF disponível de até 200 MiB.") {
            pdf = null
            pdf = withContext(Dispatchers.IO) { pdfInfo(resolver, uri) }
            message = ""
        }
    }

    AlertDialog(onDismissRequest = { if (!busy) onClose() }, title = { Text("Enviar PDF ao NotebookLM") }, text = {
        Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text("Adicione um PDF a um caderno da sua conta Google pessoal.")
            if (email.isNullOrBlank()) Text("Entre no Gabaritei com sua conta Google pessoal para conectar.")
            else if (client == null) OutlinedButton(enabled = !busy, onClick = {
                message = "Aguardando autorização do Google…"
                runAction("O Google não autorizou a conexão. Confira a conta e tente novamente.") {
                    val requested = AuthorizationRequest.builder().setAccount(Account(email, "com.google"))
                        .setRequestedScopes(listOf(Scope(SCOPE))).build()
                    val result = authorization.authorize(requested).await()
                    val pending = result.pendingIntent
                    if (result.hasResolution() && pending != null) {
                        consent.launch(IntentSenderRequest.Builder(pending.intentSender).build())
                        message = "Conclua a autorização do Google para continuar."
                    } else connect(result)
                }
            }) { Text("Conectar conta Google") }
            else {
                Choice("Caderno", destination, books.map { it.name to it.title } + ("" to "Criar novo caderno")) {
                    if (!busy) destination = it
                }
                if (destination.isBlank()) OutlinedTextField(title, { title = it.take(120) }, Modifier.fillMaxWidth(), enabled = !busy,
                    label = { Text("Nome do novo caderno") }, singleLine = true)
                OutlinedButton(enabled = !busy, onClick = { picker.launch(arrayOf("application/pdf")) }) { Text("Selecionar PDF") }
                pdf?.let { Text(it.title, style = MaterialTheme.typography.bodySmall) }
            }
            if (message.isNotBlank()) Text(message, style = MaterialTheme.typography.bodySmall)
            TextButton(enabled = !busy, onClick = { onOpen(openedBook?.url ?: NOTEBOOK_SITE) }) {
                Text(if (openedBook == null) "Abrir Gemini Notebook" else "Abrir caderno")
            }
        }
    }, confirmButton = {
        val authorized = client
        val file = pdf
        if (authorized != null && file != null) TextButton(enabled = !busy && (destination.isNotBlank() || title.isNotBlank()), onClick = {
            runAction("O envio falhou. Confira o caderno antes de tentar novamente.") {
                val book = books.find { it.name == destination } ?: run {
                    message = "Criando o caderno…"
                    authorized.create(title.trim()).also { books = books + it; destination = it.name }
                }
                openedBook = book
                message = "Enviando PDF…"
                var source = authorized.upload(book, file, resolver)
                pdf = null
                message = "PDF enviado. Confira o processamento no caderno."
                for (attempt in 1..5) {
                    if (source?.optString("state") != "PROCESSING") break
                    val name = source.optString("name")
                    delay(1500)
                    source = try { authorized.source(name) } catch (error: CancellationException) { throw error } catch (_: Exception) { break }
                }
                if (source?.optString("state") == "ACTIVE") message = "PDF pronto no caderno."
                if (source?.optString("state") == "FAILED") message = "O Google recebeu o PDF, mas não conseguiu processá-lo."
            }
        }) { Text("Enviar PDF") }
    }, dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("Fechar") } })
}
