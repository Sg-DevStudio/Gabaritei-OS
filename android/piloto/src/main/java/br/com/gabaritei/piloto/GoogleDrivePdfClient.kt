package br.com.gabaritei.piloto

import android.app.Activity
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

internal class DriveUnauthorizedException(message: String) : IllegalStateException(message)

internal object GoogleDrivePdfClient {
    const val DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file"
    private const val DRIVE_API = "https://www.googleapis.com/drive/v3"
    private val FILE_ID_RE = Regex("^[a-zA-Z0-9_-]{8,128}$")

    @Volatile
    private var cachedToken: String = ""

    @Volatile
    private var cachedEmail: String = ""

    fun isValidFileId(fileId: String): Boolean = FILE_ID_RE.matches(fileId.trim())

    fun candidateFileIds(pdf: LibraryPdf): List<String> =
        listOf(pdf.driveFileId.trim(), pdf.driveOriginalId.trim())
            .filter { isValidFileId(it) }
            .distinct()

    fun mediaUrl(fileId: String): String {
        val clean = fileId.trim()
        require(isValidFileId(clean)) { "Identificador de arquivo do Google Drive inválido." }
        return "$DRIVE_API/files/${URLEncoder.encode(clean, "UTF-8")}?alt=media"
    }

    fun cachedAccessToken(accountEmail: String): String? {
        val cleanEmail = accountEmail.trim().lowercase()
        val token = cachedToken
        if (token.isBlank()) return null
        if (cleanEmail.isNotBlank() && cachedEmail.isNotBlank() && cachedEmail != cleanEmail) return null
        return token
    }

    fun rememberToken(token: String, accountEmail: String) {
        if (token.isBlank()) return
        cachedToken = token
        cachedEmail = accountEmail.trim().lowercase()
    }

    fun clearToken() {
        cachedToken = ""
        cachedEmail = ""
    }

    fun buildAuthorizationRequest(): AuthorizationRequest =
        AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(DRIVE_FILE_SCOPE)))
            .build()

    suspend fun authorize(activity: Activity): AuthorizationResult =
        Identity.getAuthorizationClient(activity).authorize(buildAuthorizationRequest()).await()

    fun tokenFromIntent(activity: Activity, data: Intent?): String? {
        if (data == null) return null
        return Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data).accessToken
    }

    fun friendlyErrorMessage(status: Int, errorBody: String): String = when (status) {
        401 -> "Sua autorização do Google Drive expirou. Toque novamente para reconectar."
        403 -> {
            val lower = errorBody.lowercase()
            if (lower.contains("accessnotconfigured") || lower.contains("service_disabled") || lower.contains("has not been used in project")) {
                "A Google Drive API não está ativada no projeto do app. Ative-a no Google Cloud ou vincule uma cópia local do PDF."
            } else {
                "Sem permissão para acessar este PDF no Google Drive. Confira se entrou com a mesma conta Google usada na web."
            }
        }
        404 -> "Arquivo não encontrado no Google Drive. Ele pode ter sido removido ou estar em outra conta Google."
        429 -> "Limite temporário do Google Drive atingido. Aguarde alguns instantes e tente novamente."
        else -> "Não foi possível baixar o PDF do Google Drive (HTTP $status)."
    }

    private fun defaultConnection(url: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = false
            connectTimeout = 15_000
            readTimeout = 45_000
            useCaches = false
        }

    suspend fun downloadToLocalStore(
        dir: File,
        pdf: LibraryPdf,
        accessToken: String,
        planId: String,
        openConnection: (String) -> HttpURLConnection = ::defaultConnection,
        pageCounter: (File) -> Int = LocalPdfStore::countPdfPages
    ): LocalPdfEntry = withContext(Dispatchers.IO) {
        require(accessToken.isNotBlank()) { "Conecte sua conta Google para baixar PDFs do Google Drive." }
        val candidates = candidateFileIds(pdf)
        require(candidates.isNotEmpty()) { "Este PDF ainda não foi enviado para o Google Drive." }

        var lastError: Throwable? = null
        for ((index, fileId) in candidates.withIndex()) {
            val url = mediaUrl(fileId)
            val connection = openConnection(url)
            try {
                connection.setRequestProperty("Authorization", "Bearer $accessToken")
                connection.setRequestProperty("Cache-Control", "no-store")
                val status = connection.responseCode
                if (status == HttpURLConnection.HTTP_OK) {
                    return@withContext LocalPdfStore.importFromInputStream(
                        dir = dir,
                        input = connection.inputStream,
                        resolvedName = pdf.name,
                        planId = planId,
                        topicId = pdf.topic,
                        linkedId = pdf.id,
                        initialPage = pdf.page,
                        pageCounter = pageCounter
                    )
                }
                val errorBody = runCatching {
                    connection.errorStream?.bufferedReader()?.use { it.readText().take(4096) }.orEmpty()
                }.getOrDefault("")
                if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                    clearToken()
                    throw DriveUnauthorizedException(friendlyErrorMessage(status, errorBody))
                }
                val error = IllegalStateException(friendlyErrorMessage(status, errorBody))
                if (status == HttpURLConnection.HTTP_NOT_FOUND && index < candidates.lastIndex) {
                    lastError = error
                    continue
                }
                throw error
            } finally {
                runCatching { connection.disconnect() }
            }
        }
        throw (lastError ?: IllegalStateException("Não foi possível baixar o PDF do Google Drive."))
    }
}