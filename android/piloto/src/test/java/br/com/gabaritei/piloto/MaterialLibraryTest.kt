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
}