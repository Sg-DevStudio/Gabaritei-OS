package br.com.gabaritei.piloto

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.security.MessageDigest

class PdfAnnotationsTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    private fun sha256(file: File): String =
        MessageDigest.getInstance("SHA-256")
            .digest(file.readBytes())
            .joinToString("") { "%02x".format(it) }

    @Test
    fun persisteGrifoColoridoCanetaNotasBorrachaEDesfazerSemModificarPdfOriginal() {
        val dir = tempFolder.newFolder("pdf_ann")
        val originalPdf = File(dir, "pdf_atos.pdf").apply {
            writeBytes("%PDF-1.4\n%Exemplo de PDF intacto\n%%EOF\n".toByteArray())
        }
        val hashBefore = sha256(originalPdf)

        var doc = PdfAnnotationStore.load(dir, "pdf_atos")
        assertTrue(doc.activeStrokes(12).isEmpty())
        assertFalse(doc.hasNote(12))
        assertFalse(doc.canUndo(12))

        // Grifo colorido amarelo e verde + caneta azul na página 12
        val highlightYellow = PdfStroke.newStroke(
            page = 12,
            kind = PdfStroke.KIND_HIGHLIGHT,
            colorHex = "#FFCB00",
            points = listOf(NormalizedPoint(0.15f, 0.30f), NormalizedPoint(0.75f, 0.30f)),
            id = "st_h1"
        )
        val highlightGreen = PdfStroke.newStroke(
            page = 12,
            kind = PdfStroke.KIND_HIGHLIGHT,
            colorHex = "#34D399",
            points = listOf(NormalizedPoint(0.15f, 0.45f), NormalizedPoint(0.65f, 0.45f)),
            id = "st_h2"
        )
        val penBlue = PdfStroke.newStroke(
            page = 12,
            kind = PdfStroke.KIND_PEN,
            colorHex = "#225BDD",
            points = listOf(NormalizedPoint(0.20f, 0.60f), NormalizedPoint(0.40f, 0.64f), NormalizedPoint(0.55f, 0.61f)),
            id = "st_p1"
        )

        doc = doc.addStroke(highlightYellow)
            .addStroke(highlightGreen)
            .addStroke(penBlue)
            .setNote(12, "Atributos: presunção, imperatividade, autoexecutoriedade e tipicidade.")
        PdfAnnotationStore.save(dir, doc)

        // Simula fechar e reabrir o app / leitor
        val reopened = PdfAnnotationStore.load(dir, "pdf_atos")
        assertEquals(3, reopened.activeStrokes(12).size)
        assertEquals("#FFCB00", reopened.activeStrokes(12)[0].colorHex)
        assertEquals("#34D399", reopened.activeStrokes(12)[1].colorHex)
        assertEquals(PdfStroke.KIND_PEN, reopened.activeStrokes(12)[2].kind)
        assertEquals("Atributos: presunção, imperatividade, autoexecutoriedade e tipicidade.", reopened.noteForPage(12))
        assertTrue(reopened.hasNote(12))
        assertTrue(reopened.canUndo(12))
        // Página diferente permanece isolada
        assertTrue(reopened.activeStrokes(13).isEmpty())
        assertFalse(reopened.hasNote(13))

        // Borracha atinge o grifo verde e apaga somente ele
        val hit = PdfPageViewport.hitTestStroke(reopened.activeStrokes(12), normX = 0.40f, normY = 0.455f)
        assertEquals("st_h2", hit?.id)
        val afterErase = reopened.eraseStroke(12, hit!!.id)
        PdfAnnotationStore.save(dir, afterErase)

        val reopenedAfterErase = PdfAnnotationStore.load(dir, "pdf_atos")
        assertEquals(listOf("st_h1", "st_p1"), reopenedAfterErase.activeStrokes(12).map { it.id })

        // Desfazer restaura o grifo apagado pela borracha; desfazer de novo restaura a nota anterior (vazia)
        val afterUndoErase = reopenedAfterErase.undo(12)
        assertEquals(listOf("st_h1", "st_h2", "st_p1"), afterUndoErase.activeStrokes(12).map { it.id })
        val afterUndoNote = afterUndoErase.undo(12)
        assertFalse(afterUndoNote.hasNote(12))
        PdfAnnotationStore.save(dir, afterUndoNote)

        // Prova criptográfica de que o PDF original nunca foi alterado
        assertEquals(hashBefore, sha256(originalPdf))
        assertTrue(PdfAnnotationStore.fileFor(dir, "pdf_atos").exists())

        // Remover PDF local também remove sidecar de anotações
        LocalPdfStore.save(
            dir,
            LocalPdfEntry(
                id = "pdf_atos",
                name = "Atos.pdf",
                filePath = originalPdf.absolutePath,
                totalPages = 40,
                currentPage = 12,
                updatedAt = "2026-12-23T10:00:00Z"
            )
        )
        LocalPdfStore.remove(dir, "pdf_atos")
        assertFalse(originalPdf.exists())
        assertFalse(PdfAnnotationStore.fileFor(dir, "pdf_atos").exists())
    }

    @Test
    fun mapeamentoComZoomPanETelaEstreitaComCameraMantemPrecisaoDeTraçoEBorracha() {
        // Tela estreita 360x640 com recorte de câmera (cutout=96px) em tela cheia (statusBar=0px)
        val safeTop = PdfPageViewport.computeSafeTopInsetPx(statusBarTopPx = 0, cutoutTopPx = 96, minFallbackTopPx = 12)
        assertEquals(96, safeTop)

        val containerW = 360f
        val containerH = 520f // área útil do leitor abaixo do header e acima da barra inferior
        val pageW = 595f
        val pageH = 842f // A4 retrato

        val fitted = PdfPageViewport.fittedPageRect(containerW, containerH, pageW, pageH)
        assertTrue(fitted.width in 359f..360.5f)
        assertTrue(fitted.top > 0f) // letterbox vertical

        // Toque no letterbox acima da folha (zoom=1) é ignorado quando clampInside=false
        val outside = PdfPageViewport.screenToPageNorm(
            screenX = 180f, screenY = 1f,
            containerW = containerW, containerH = containerH,
            pageW = pageW, pageH = pageH,
            zoom = 1f, panX = 0f, panY = 0f,
            clampInside = false
        )
        assertNull(outside)

        // Round-trip exato sob zoom 2.4x com deslocamento (pan) em tela estreita
        val zoom = 2.4f
        val (panX, panY) = PdfPageViewport.clampPan(-120f, 150f, containerW, containerH, zoom)
        val targetNorm = NormalizedPoint(0.68f, 0.42f)
        val (sx, sy) = PdfPageViewport.pageNormToScreen(
            normX = targetNorm.x, normY = targetNorm.y,
            containerW = containerW, containerH = containerH,
            pageW = pageW, pageH = pageH,
            zoom = zoom, panX = panX, panY = panY
        )
        val back = PdfPageViewport.screenToPageNorm(
            screenX = sx, screenY = sy,
            containerW = containerW, containerH = containerH,
            pageW = pageW, pageH = pageH,
            zoom = zoom, panX = panX, panY = panY,
            clampInside = false
        )
        assertNotNull(back)
        assertEquals(targetNorm.x, back!!.x, 0.001f)
        assertEquals(targetNorm.y, back.y, 0.001f)

        // Zoom clamped entre 80% e 320%
        assertEquals(0.8f, PdfPageViewport.clampZoom(0.2f), 0.0001f)
        assertEquals(3.2f, PdfPageViewport.clampZoom(5.0f), 0.0001f)
        // Pan zera em zoom <= 1.01
        assertEquals(0f to 0f, PdfPageViewport.clampPan(80f, -90f, containerW, containerH, 1.0f))
    }
}
