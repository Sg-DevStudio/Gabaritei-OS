package br.com.gabaritei.piloto

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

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

    @Test fun totalsRoundTripAndReadingResumesWithoutCountingOverlap() {
        val day = LocalDate.parse("2026-12-10")
        fun study(id: String, from: Int, to: Int, total: Int? = null) = StudyActivity(
            id, day, 15.0, 0, 0, "L", topic = "T", material = StudyMaterial("Apostila", from, to, totalPages = total)
        )
        val activities = listOf(study("1", 1, 10, 30), study("2", 8, 15))
        val initial = materialProgress(activities).single()
        assertEquals(15, initial.pages)
        assertEquals(30, initial.total)
        assertEquals(MaterialDraft(name = "Apostila", first = "16", total = "30"), initial.draft())
        val gap = materialProgress(activities + study("3", 20, 30)).single()
        assertEquals(26, gap.pages)
        assertEquals(16, gap.next)
        val completed = materialProgress(activities + study("3", 16, 30)).single()
        assertEquals(30, completed.pages)
        assertNull(completed.next)
        val material = activities.first().material!!
        assertEquals(30, material.json().getInt("totalPaginas"))
        assertEquals(material, StudyMaterial.read(JSONObject().put("materialEstudo", material.json())))
        assertThrows(IllegalArgumentException::class.java) { MaterialDraft("PDF", "10", "14", total = "12").parse() }
    }
}
