package br.com.gabaritei.piloto

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.LocalDate

class NativePdfStoreTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun salvaAtualizaERemovePdfLocalComFavoritosEProgresso() {
        val dir = tempFolder.newFolder("pdfs")
        val fakePdf = File(dir, "aula01.pdf").apply { writeBytes(byteArrayOf(0x25, 0x50, 0x44, 0x46)) }
        val entry = LocalPdfEntry(
            id = "pdf_1",
            name = "Aula 01 - Atos Administrativos.pdf",
            filePath = fakePdf.absolutePath,
            totalPages = 20,
            currentPage = 4,
            visitedPages = setOf(1, 2, 3, 4),
            favoritePages = setOf(2, 4),
            planId = "trf2",
            topicId = "adm-1",
            updatedAt = "2026-12-12T10:00:00Z"
        )

        val saved = LocalPdfStore.save(dir, entry)
        assertEquals(1, saved.size)
        assertEquals(20, saved.first().progressPercent)
        assertEquals(setOf(2, 4), LocalPdfStore.list(dir).first().favoritePages)

        val remaining = LocalPdfStore.remove(dir, "pdf_1")
        assertTrue(remaining.isEmpty())
        assertFalse(fakePdf.exists())
    }

    @Test
    fun resumoDeSessaoDoLeitorPreencheMinutosEFaixaDePaginas() {
        val entry = LocalPdfEntry(
            id = "pdf_2",
            name = "Direito Constitucional.pdf",
            filePath = "/tmp/dc.pdf",
            totalPages = 80,
            currentPage = 15,
            visitedPages = setOf(12, 13, 14, 15)
        )
        val summary = LocalPdfStore.summarizeSession(
            entry = entry,
            visitedInSession = setOf(12, 13, 14, 15),
            elapsedSeconds = 25 * 60L + 10L
        )
        assertEquals(25, summary.minutes)
        assertEquals("Direito Constitucional", summary.materialDraft.name)
        assertEquals("12", summary.materialDraft.first)
        assertEquals("15", summary.materialDraft.last)
        assertEquals("80", summary.materialDraft.total)
        assertEquals("Páginas 12–15", summary.materialDraft.section)
    }

    @Test
    fun estudoNoPapelSemPaginasPreservaTrechoAoContinuarMaterial() {
        val paperActivity = StudyActivity(
            id = "s1",
            date = LocalDate.of(2026, 12, 12),
            minutes = 40.0,
            questions = 0,
            correct = 0,
            discipline = "ADM",
            topic = "adm-1",
            category = "teoria",
            material = StudyMaterial(name = "Livro Direito Administrativo (Impresso)", firstPage = null, lastPage = null, section = "Capítulo 4", totalPages = null),
            registeredAt = "2026-12-12T10:30:00Z"
        )
        val progress = materialProgress(listOf(paperActivity))
        assertEquals(1, progress.size)
        assertNull(progress.first().next)
        val draft = progress.first().draft()
        assertEquals("Livro Direito Administrativo (Impresso)", draft.name)
        assertEquals("Capítulo 4", draft.section)
        assertEquals("", draft.first)
    }
}
