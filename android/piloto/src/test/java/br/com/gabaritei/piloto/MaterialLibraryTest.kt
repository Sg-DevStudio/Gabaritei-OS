package br.com.gabaritei.piloto
import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject

class MaterialLibraryTest {
    @Test fun usesPlanReadingAndFiltersTrash(){
        val raw="""{"materiais":[{"id":"p a","nome":"Aula","paginaAtual":10,"totalPaginas":10,"driveFileId":"file","vinculos":[{"planoId":"P","topicoId":"a&b","leitura":{"paginaAtual":3,"paginasLidas":[1,3,3,42]}}]},{"id":"lixo","excluidoEm":"hoje","vinculos":[{"planoId":"P"}]}]}"""
        val pdf=libraryPdfs(raw,"P").single()
        assertEquals(3,pdf.page)
        assertEquals(2,pdf.visited)
        assertTrue(pdf.url.endsWith("pdf=p%20a&topico=a%26b"))
        assertTrue(libraryPdfs(raw,"outro").isEmpty())
    }
    @Test fun planOverridesProfile(){
        val s=JSONObject("""{"config":{"sugestoesRevisao":false}}""")
        assertFalse(revisionEnabled(s,JSONObject()))
        assertTrue(revisionEnabled(s,JSONObject().put("sugestoesRevisao",true)))
    }
}
