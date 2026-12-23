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

    @Test fun cancelarRemocaoPreservaArquivoENotas() {
        val dir = tempFolder.newFolder("cancel")
        val file = File(dir, "a.pdf").apply { writeText("%PDF") }
        val entry = LocalPdfEntry(id="a", name="a.pdf", filePath=file.path, totalPages=3)
        LocalPdfStore.save(dir, entry)
        PdfAnnotationStore.save(dir, PdfAnnotationDocument("a", notesByPage=mapOf(1 to "Rever")))
        assertEquals(entry, LocalPdfStore.resolveRemoval(dir, entry, false).single())
        assertTrue(file.exists())
        assertEquals("Rever", PdfAnnotationStore.load(dir, "a").notesByPage[1])
        assertTrue(LocalPdfStore.resolveRemoval(dir, entry, true).isEmpty())
        assertFalse(file.exists())
        assertTrue(PdfAnnotationStore.load(dir, "a").notesByPage.isEmpty())
    }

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

    @Test
    fun retomadaAposFecharEReabrirMantemUltimoPdfEPaginaSalva() {
        val dir = tempFolder.newFolder("reopen_pdfs")
        val pdf1 = File(dir, "pdf_a.pdf").apply { writeBytes("%PDF-1.4\n%A\n%%EOF".toByteArray()) }
        val pdf2 = File(dir, "pdf_b.pdf").apply { writeBytes("%PDF-1.4\n%B\n%%EOF".toByteArray()) }

        LocalPdfStore.save(
            dir,
            LocalPdfEntry(
                id = "pdf_a",
                name = "Atos Administrativos.pdf",
                filePath = pdf1.absolutePath,
                totalPages = 40,
                currentPage = 12,
                visitedPages = setOf(1, 12),
                planId = "P",
                topicId = "t1",
                updatedAt = "2026-12-23T08:00:00Z",
                lastReadAt = "2026-12-23T08:00:00Z"
            )
        )
        LocalPdfStore.save(
            dir,
            LocalPdfEntry(
                id = "pdf_b",
                name = "Resumo Avulso.pdf",
                filePath = pdf2.absolutePath,
                totalPages = 18,
                currentPage = 7,
                visitedPages = setOf(1, 5, 7),
                updatedAt = "2026-12-23T09:15:00Z",
                lastReadAt = "2026-12-23T09:15:00Z"
            )
        )

        // Simula fechar e reabrir o app recarregando index.json do disco
        val reloaded = LocalPdfStore.list(dir)
        val plan = Plan(
            id = "P",
            name = "TRF2",
            disciplines = listOf(Discipline("ADM", "Direito Administrativo", listOf(Topic("t1", "Atos administrativos", null, "")))),
            enrolled = true
        )
        val model = buildUnifiedLibrary(plan, emptyList(), reloaded)
        assertNotNull(model.resumeTarget)
        assertEquals("pdf_b", model.resumeTarget!!.item.id)
        assertEquals("Resumo Avulso", model.resumeTarget!!.title)
        assertEquals(7, model.resumeTarget!!.page)
        assertEquals(7, model.resumeTarget!!.item.localEntry?.currentPage)
    }

    @Test
    fun importDeNovoPdfNaoSubstituiUltimoLidoEPreservaCompatibilidadeLegada() {
        val dir = tempFolder.newFolder("import_vs_read")
        val pdfLido = File(dir, "pdf_teoria.pdf").apply { writeBytes("%PDF-1.4\n%Lido\n%%EOF".toByteArray()) }

        // Simula registro legado em index.json sem a chave lastReadAt
        File(dir, "index.json").writeText(
            """[{"id":"pdf_teoria","name":"Teoria.pdf","filePath":${org.json.JSONObject.quote(pdfLido.absolutePath)},"totalPages":40,"currentPage":14,"visitedPages":[1,14],"favoritePages":[],"planId":"P","topicId":"t1","updatedAt":"2026-12-23T08:00:00Z"}]"""
        )

        val beforeImport = LocalPdfStore.list(dir)
        assertEquals("2026-12-23T08:00:00Z", beforeImport.single().lastReadAt)

        // Simples import/download posterior (updatedAt mais recente, mas sem leitura real)
        val imported = LocalPdfStore.importFromInputStream(
            dir = dir,
            input = "%PDF-1.4\n%Novo\n%%EOF".toByteArray().inputStream(),
            resolvedName = "Resumo.pdf",
            planId = "P",
            topicId = "t1",
            linkedId = "pdf_resumo",
            initialPage = 1,
            pageCounter = { 12 }
        )
        assertEquals("", imported.lastReadAt)
        assertTrue(imported.updatedAt.isNotBlank())

        // Após recarregar do disco, o último lido continua sendo Teoria (p. 14), não o Resumo recém-baixado
        val reloaded = LocalPdfStore.list(dir)
        assertEquals("pdf_teoria", reloaded.first().id)

        val plan = Plan(
            id = "P",
            name = "TRF2",
            disciplines = listOf(Discipline("ADM", "Direito Administrativo", listOf(Topic("t1", "Atos administrativos", null, "")))),
            enrolled = true
        )
        val model = buildUnifiedLibrary(plan, emptyList(), reloaded)
        assertNotNull(model.resumeTarget)
        assertEquals("pdf_teoria", model.resumeTarget!!.item.id)
        assertEquals("Teoria · Atos administrativos", model.resumeTarget!!.title)
        assertEquals(14, model.resumeTarget!!.page)

        // Reimportar um PDF já lido preserva seu lastReadAt sem torná-lo mais recente
        val reimported = LocalPdfStore.importFromInputStream(
            dir = dir,
            input = "%PDF-1.4\n%Atualizado\n%%EOF".toByteArray().inputStream(),
            resolvedName = "Teoria.pdf",
            planId = "P",
            topicId = "t1",
            linkedId = "pdf_teoria",
            initialPage = 1,
            pageCounter = { 40 }
        )
        assertEquals("2026-12-23T08:00:00Z", reimported.lastReadAt)
        assertEquals(14, reimported.currentPage)
    }
}
