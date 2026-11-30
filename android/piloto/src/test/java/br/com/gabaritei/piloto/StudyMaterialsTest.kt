package br.com.gabaritei.piloto

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class StudyMaterialsTest {
    @Test fun optionalProgressUsesTheSameShapeAsTheSite() {
        assertNull(MaterialDraft().parse())
        val material = MaterialDraft(" Apostila ", "14", "18", " Capítulo 2 ").parse()!!
        assertEquals(5, material.pages)
        val fromWeb = JSONObject("""{"materialEstudo":{"nome":"Apostila","paginaInicial":14,"paginaFinal":18,"trecho":"Capítulo 2"}}""")
        assertEquals(material, StudyMaterial.read(fromWeb))
        assertEquals(material, StudyMaterial.read(JSONObject().put("materialEstudo", material.json())))
        assertEquals(1, MaterialDraft("PDF", "14").parse()!!.pages)
    }

    @Test fun notesWithoutPaginationAndLegacySessionsRemainValid() {
        val row = JSONObject("""{"materialEstudo":{"nome":"Aula","trecho":"Até 18:30"}}""")
        assertEquals(StudyMaterial("Aula", null, null, "Até 18:30"), StudyMaterial.read(row))
        assertNull(StudyMaterial.read(JSONObject()))
        assertThrows(IllegalArgumentException::class.java) { MaterialDraft("PDF", "19", "14").parse() }
        assertThrows(IllegalArgumentException::class.java) { MaterialDraft("PDF", "", "14").parse() }
    }
}
