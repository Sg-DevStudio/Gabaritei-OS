package br.com.gabaritei.piloto
import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject

class MaterialLibraryTest {
    @Test fun usesPlanReadingAndFiltersTrash(){
        val raw="""{"materiais":[{"id":"p a","nome":"Aula","paginaAtual":10,"totalPaginas":10,"driveFileId":"file_12345678","driveOriginalId":"orig_87654321","vinculos":[{"planoId":"P","topicoId":"a&b","leitura":{"paginaAtual":3,"paginasLidas":[1,3,3,42]}}]},{"id":"lixo","excluidoEm":"hoje","vinculos":[{"planoId":"P"}]}]}"""
        val pdf=libraryPdfs(raw,"P").single()
        assertEquals(3,pdf.page)
        assertEquals(2,pdf.visited)
        assertTrue(pdf.cloud)
        assertTrue(pdf.hasDriveFile)
        assertEquals("file_12345678", pdf.driveFileId)
        assertEquals("orig_87654321", pdf.driveOriginalId)
        assertTrue(pdf.url.endsWith("pdf=p%20a&topico=a%26b"))
        assertTrue(libraryPdfs(raw,"outro").isEmpty())
    }
    @Test fun browserOnlyPdfHasNoDriveFile(){
        val raw="""{"materiais":[{"id":"local1","nome":"Aula 01.pdf","totalPaginas":103,"vinculos":[{"planoId":"P","topicoId":"t1","leitura":{"paginaAtual":1,"paginasLidas":[1]}}]}]}"""
        val pdf=libraryPdfs(raw,"P").single()
        assertFalse(pdf.cloud)
        assertFalse(pdf.hasDriveFile)
    }
    @Test fun planOverridesProfile(){
        val s=JSONObject("""{"config":{"sugestoesRevisao":false}}""")
        assertFalse(revisionEnabled(s,JSONObject()))
        assertTrue(revisionEnabled(s,JSONObject().put("sugestoesRevisao",true)))
    }
    @Test fun multipleTopicsPerPdfShareSingleFileAndKeepUnlinkedLocalAndResume(){
        val raw="""{
          "materiais":[
            {
              "id":"pdf_multi",
              "nome":"Direito Administrativo Completo.pdf",
              "totalPaginas":40,
              "ultimaLeitura":"2026-12-22T18:00:00Z",
              "driveFileId":"file_12345678",
              "vinculos":[
                {"planoId":"P","topicoId":"t1","leitura":{"paginaAtual":12,"paginasLidas":[1,2,3,12],"atualizadoEm":"2026-12-22T18:00:00Z"}},
                {"planoId":"P","topicoId":"t2","leitura":{"paginaAtual":28,"paginasLidas":[25,26,27,28],"atualizadoEm":"2026-12-21T10:00:00Z"}}
              ]
            },
            {
              "id":"pdf_orfao",
              "nome":"Apostila Extra.pdf",
              "totalPaginas":10,
              "vinculos":[{"planoId":"P","topicoId":"t_removido"}]
            }
          ]
        }"""
        val plan = Plan(
            id = "P",
            name = "TRF2",
            disciplines = listOf(
                Discipline(
                    id = "ADM",
                    name = "Direito Administrativo",
                    topics = listOf(
                        Topic("t1", "Atos administrativos", null, ""),
                        Topic("t2", "Poderes da Administração", null, "")
                    )
                )
            ),
            enrolled = true
        )
        val cloudPdfs = libraryPdfs(raw, "P")
        assertEquals(2, cloudPdfs.size)
        val multi = cloudPdfs.first { it.id == "pdf_multi" }
        assertEquals(setOf("t1", "t2"), multi.topicIds)
        assertEquals(12, multi.forTopic("t1").page)
        assertEquals(28, multi.forTopic("t2").page)

        val localMulti = LocalPdfEntry(
            id = "pdf_multi",
            name = "Direito Administrativo Completo.pdf",
            filePath = "/tmp/pdf_multi.pdf",
            totalPages = 40,
            currentPage = 15,
            visitedPages = setOf(1, 2, 12, 15),
            planId = "P",
            topicId = "t1",
            updatedAt = "2026-12-23T09:00:00Z",
            lastReadAt = "2026-12-23T09:00:00Z"
        )
        val localLoose = LocalPdfEntry(
            id = "pdf_avulso",
            name = "Resumo Avulso Celular.pdf",
            filePath = "/tmp/pdf_avulso.pdf",
            totalPages = 12,
            currentPage = 4,
            visitedPages = setOf(1, 2, 3, 4),
            updatedAt = "2026-12-22T08:00:00Z",
            lastReadAt = "2026-12-22T08:00:00Z"
        )

        val model = buildUnifiedLibrary(plan, cloudPdfs, listOf(localMulti, localLoose))
        // Mesmo arquivo aparece nos dois assuntos sem duplicar cópia local
        assertEquals(listOf("pdf_multi"), model.pdfsByTopic["t1"]?.map { it.id })
        assertEquals(listOf("pdf_multi"), model.pdfsByTopic["t2"]?.map { it.id })
        assertSame(localMulti, model.pdfsByTopic["t1"]?.single()?.localEntry)
        assertSame(localMulti, model.pdfsByTopic["t2"]?.single()?.localEntry)
        // PDF avulso e PDF órfão preservados
        assertEquals(listOf("pdf_avulso"), model.unlinkedLocalPdfs.map { it.id })
        assertEquals(listOf("pdf_orfao"), model.unmatchedCloudPdfs.map { it.id })
        assertEquals(3, model.totalUniquePdfs)
        // Retomada rápida aponta para o último PDF aberto na página salva (p. 15) identificando o arquivo
        assertNotNull(model.resumeTarget)
        assertEquals("Direito Administrativo Completo · Atos administrativos", model.resumeTarget!!.title)
        assertEquals(15, model.resumeTarget!!.page)
        assertEquals("pdf_multi", model.resumeTarget!!.item.id)
        assertTrue(model.resumeTarget!!.item.isLocal)
    }

    @Test fun resumeDistinguishesTeoriaAndResumoOfSameTopicAndAvoidsRedundancy(){
        val plan = Plan(
            id = "P",
            name = "TRF2",
            disciplines = listOf(
                Discipline(
                    id = "ADM",
                    name = "Direito Administrativo",
                    topics = listOf(Topic("t1", "Atos administrativos", null, ""))
                )
            ),
            enrolled = true
        )
        val teoria = LocalPdfEntry(
            id = "pdf_teoria",
            name = "Teoria.pdf",
            filePath = "/tmp/teoria.pdf",
            totalPages = 40,
            currentPage = 12,
            planId = "P",
            topicId = "t1",
            updatedAt = "2026-12-23T09:00:00Z",
            lastReadAt = "2026-12-23T09:00:00Z"
        )
        val resumo = LocalPdfEntry(
            id = "pdf_resumo",
            name = "Resumo.pdf",
            filePath = "/tmp/resumo.pdf",
            totalPages = 12,
            currentPage = 4,
            planId = "P",
            topicId = "t1",
            updatedAt = "2026-12-23T08:00:00Z",
            lastReadAt = "2026-12-23T08:00:00Z"
        )

        val modelTeoria = buildUnifiedLibrary(plan, emptyList(), listOf(teoria, resumo))
        assertEquals("Teoria · Atos administrativos", modelTeoria.resumeTarget?.title)
        assertEquals(12, modelTeoria.resumeTarget?.page)

        val resumoMaisRecente = resumo.copy(updatedAt = "2026-12-23T10:00:00Z", lastReadAt = "2026-12-23T10:00:00Z")
        val modelResumo = buildUnifiedLibrary(plan, emptyList(), listOf(teoria, resumoMaisRecente))
        assertEquals("Resumo · Atos administrativos", modelResumo.resumeTarget?.title)
        assertEquals(4, modelResumo.resumeTarget?.page)
        assertNotEquals(modelTeoria.resumeTarget?.title, modelResumo.resumeTarget?.title)

        // Quando o nome do arquivo já contém o nome do assunto, não repete o assunto
        assertEquals(
            "Aula 01 - Atos Administrativos",
            formatResumeTitle("Aula 01 - Atos Administrativos", "Atos administrativos")
        )
        assertEquals("Resumo Avulso", formatResumeTitle("Resumo Avulso", ""))
    }

    @Test fun unreadDownloadNeverReplacesLastReadLocalOrCloudPdf(){
        val plan = Plan(
            id = "P",
            name = "TRF2",
            disciplines = listOf(
                Discipline(
                    id = "ADM",
                    name = "Direito Administrativo",
                    topics = listOf(Topic("t1", "Atos administrativos", null, ""))
                )
            ),
            enrolled = true
        )
        val readLocal = LocalPdfEntry(
            id = "pdf_teoria",
            name = "Teoria.pdf",
            filePath = "/tmp/teoria.pdf",
            totalPages = 40,
            currentPage = 12,
            planId = "P",
            topicId = "t1",
            updatedAt = "2026-12-23T09:00:00Z",
            lastReadAt = "2026-12-23T09:00:00Z"
        )
        val justDownloaded = LocalPdfEntry(
            id = "pdf_resumo",
            name = "Resumo.pdf",
            filePath = "/tmp/resumo.pdf",
            totalPages = 12,
            currentPage = 1,
            planId = "P",
            topicId = "t1",
            updatedAt = "2026-12-23T11:00:00Z",
            lastReadAt = ""
        )

        val cloudOldResumo = LibraryPdf(
            id = "pdf_resumo",
            name = "Resumo.pdf",
            page = 1,
            total = 12,
            visited = 0,
            last = "2026-12-22T07:00:00Z",
            topic = "t1",
            cloud = true,
            favorite = false
        )
        val cloudReadTeoria = LibraryPdf(
            id = "pdf_teoria",
            name = "Teoria.pdf",
            page = 12,
            total = 40,
            visited = 5,
            last = "2026-12-22T18:00:00Z",
            driveFileId = "file_12345678",
            topic = "t1",
            cloud = true,
            favorite = false
        )

        // Caso 1: download posterior não substitui último PDF lido localmente
        val model1 = buildUnifiedLibrary(plan, listOf(cloudOldResumo), listOf(readLocal, justDownloaded))
        assertEquals("pdf_teoria", model1.resumeTarget?.item?.id)
        assertEquals("Teoria · Atos administrativos", model1.resumeTarget?.title)
        assertEquals(12, model1.resumeTarget?.page)

        // Caso 2: download posterior não substitui último PDF lido na nuvem
        val model2 = buildUnifiedLibrary(plan, listOf(cloudReadTeoria, cloudOldResumo), listOf(justDownloaded))
        assertEquals("pdf_teoria", model2.resumeTarget?.item?.id)
        assertEquals("Teoria · Atos administrativos", model2.resumeTarget?.title)

        // Caso 3: apenas PDF baixado sem nenhuma leitura real não cria retomada falsa
        val model3 = buildUnifiedLibrary(plan, emptyList(), listOf(justDownloaded))
        assertNull(model3.resumeTarget)
        val unavailable = cloudOldResumo.copy(last = "2026-12-24T01:00:00Z")
        val other = readLocal.copy(id = "other", planId = "Q", lastReadAt = "2026-12-25T01:00:00Z")
        val filtered = buildUnifiedLibrary(plan, listOf(unavailable), listOf(other, readLocal))
        assertEquals(readLocal.id, filtered.resumeTarget?.item?.id)
        assertNull(buildUnifiedLibrary(plan, listOf(unavailable), listOf(other)).resumeTarget)
        assertEquals(other.id, buildUnifiedLibrary(plan.copy(id = "Q"), emptyList(), listOf(other, readLocal)).resumeTarget?.item?.id)
    }
}