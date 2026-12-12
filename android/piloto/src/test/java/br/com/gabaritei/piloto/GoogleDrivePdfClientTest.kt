package br.com.gabaritei.piloto

import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

class GoogleDrivePdfClientTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    private class FakeHttpConnection(
        url: String,
        private val status: Int,
        private val payload: ByteArray = byteArrayOf(),
        private val errorPayload: String = ""
    ) : HttpURLConnection(URL(url)) {
        val headers = mutableMapOf<String, String>()
        override fun setRequestProperty(key: String, value: String) { headers[key] = value }
        override fun getResponseCode(): Int = status
        override fun getInputStream(): InputStream = ByteArrayInputStream(payload)
        override fun getErrorStream(): InputStream? = if (errorPayload.isEmpty()) null else ByteArrayInputStream(errorPayload.toByteArray())
        override fun disconnect() {}
        override fun usingProxy(): Boolean = false
        override fun connect() {}
    }

    @Test
    fun validaIdsEUrlDeMidiaDoDrive() {
        assertTrue(GoogleDrivePdfClient.isValidFileId("1AbC_def-23456789"))
        assertFalse(GoogleDrivePdfClient.isValidFileId("curto"))
        assertFalse(GoogleDrivePdfClient.isValidFileId("../evil/path"))
        assertEquals(
            "https://www.googleapis.com/drive/v3/files/1AbC_def-23456789?alt=media",
            GoogleDrivePdfClient.mediaUrl("1AbC_def-23456789")
        )
    }

    @Test
    fun baixaPdfDoDriveComFallbackParaOriginalEm404ESalvaLocalmente() = runBlocking {
        val dir = tempFolder.newFolder("drive_pdfs")
        val pdf = LibraryPdf(
            id = "mat_1",
            name = "Aula 01 - Portugues.pdf",
            page = 12,
            total = 103,
            visited = 5,
            last = "2026-12-12T10:00:00Z",
            topic = "port-1",
            cloud = true,
            favorite = false,
            driveFileId = "annotated_id_1234",
            driveOriginalId = "original_id_5678"
        )
        val requestedUrls = mutableListOf<String>()
        val fakePdfBytes = "%PDF-1.4\nconteudo simulado".toByteArray()

        val entry = GoogleDrivePdfClient.downloadToLocalStore(
            dir = dir,
            pdf = pdf,
            accessToken = "tok_123",
            planId = "plano_1",
            openConnection = { url ->
                requestedUrls += url
                if (url.contains("annotated_id_1234")) {
                    FakeHttpConnection(url, 404, errorPayload = "not found")
                } else {
                    FakeHttpConnection(url, 200, payload = fakePdfBytes)
                }
            },
            pageCounter = { 103 }
        )

        assertEquals(2, requestedUrls.size)
        assertTrue(requestedUrls[0].contains("annotated_id_1234"))
        assertTrue(requestedUrls[1].contains("original_id_5678"))
        assertEquals("mat_1", entry.id)
        assertEquals(12, entry.currentPage)
        assertEquals(103, entry.totalPages)
        assertEquals("plano_1", entry.planId)
        assertEquals("port-1", entry.topicId)
        assertEquals(1, LocalPdfStore.list(dir).size)
    }

    @Test
    fun erro401LimpaTokenELancaExcecaoEspecifica() = runBlocking {
        val dir = tempFolder.newFolder("drive_unauth")
        GoogleDrivePdfClient.rememberToken("tok_expirado", "user@example.com")
        val pdf = LibraryPdf(
            id = "mat_2",
            name = "Aula 02.pdf",
            page = 1,
            total = 10,
            visited = 0,
            last = "",
            topic = "",
            cloud = true,
            favorite = false,
            driveFileId = "drive_file_123456"
        )
        try {
            GoogleDrivePdfClient.downloadToLocalStore(
                dir = dir,
                pdf = pdf,
                accessToken = "tok_expirado",
                planId = "p1",
                openConnection = { url -> FakeHttpConnection(url, 401, errorPayload = "invalid_token") },
                pageCounter = { 10 }
            )
            fail("Esperava DriveUnauthorizedException")
        } catch (e: DriveUnauthorizedException) {
            assertTrue(e.message.orEmpty().contains("expirou"))
            assertNull(GoogleDrivePdfClient.cachedAccessToken("user@example.com"))
        }
    }

    @Test
    fun mensagensDeErro403DiferenciamApiDesativadaDePermissao() {
        val disabled = GoogleDrivePdfClient.friendlyErrorMessage(403, """{"error":{"errors":[{"reason":"accessNotConfigured"}]}}""")
        assertTrue(disabled.contains("Google Drive API"))
        val denied = GoogleDrivePdfClient.friendlyErrorMessage(403, """{"error":{"message":"Forbidden"}}""")
        assertTrue(denied.contains("mesma conta Google"))
    }
}