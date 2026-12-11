package br.com.gabaritei.piloto

import org.json.JSONObject
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.material3.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal const val LIBRARY_URL = "https://sg-devstudio.github.io/Gabaritei-OS/#cadernos"

internal data class LibraryPdf(val id:String,val name:String,val page:Int,val total:Int,
    val visited:Int,val last:String,val topic:String,val cloud:Boolean,val favorite:Boolean) {
    val url get() = "$LIBRARY_URL?pdf="+StateCompat.encoded(id)+"&topico="+StateCompat.encoded(topic)
}

internal fun libraryPdfs(raw:String,planId:String):List<LibraryPdf> = runCatching {
    JSONObject(raw).array("materiais").objects().mapNotNull { m ->
        val id=m.optString("id")
        if(id.isBlank() || !m.isNull("excluidoEm") || m.optString("url").isNotBlank()) return@mapNotNull null
        val link=m.array("vinculos").objects().filter{it.optString("planoId")==planId}
            .maxByOrNull{it.optJSONObject("leitura")?.optString("atualizadoEm") ?: m.optString("ultimaLeitura")}
            ?: return@mapNotNull null
        val reading=link.optJSONObject("leitura") ?: m
        val total=m.optInt("totalPaginas").coerceAtLeast(0)
        val pages=reading.array("paginasLidas")
        val visited=(0 until pages.length()).map{pages.optInt(it)}.filter{it in 1..total}.distinct().size
        LibraryPdf(id,m.optString("nome","Material.pdf"),reading.optInt("paginaAtual",1).coerceIn(1,total.coerceAtLeast(1)),
            total,visited,m.optString("ultimaLeitura"),link.optString("topicoId"),m.optString("driveFileId").isNotBlank(),m.optBoolean("favorito"))
    }.sortedByDescending{it.last}
}.getOrDefault(emptyList())

internal fun revisionEnabled(state:JSONObject,plan:JSONObject):Boolean =
    plan.optBoolean("sugestoesRevisao",state.optJSONObject("config")?.optBoolean("sugestoesRevisao",true) ?: true)

@Composable internal fun LibraryCard(plan:Plan,pdfs:List<LibraryPdf>,open:(String)->Unit){
    var expanded by rememberSaveable(plan.id){mutableStateOf(false)}
    var query by rememberSaveable(plan.id){mutableStateOf("")}
    GabariteiCard {
        Text("Materiais do plano · "+pdfs.size,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        Text("O leitor abre na versão web. Use a mesma conta e sincronize os PDFs com o Drive para ler em outros aparelhos.",style=MaterialTheme.typography.bodySmall)
        if(pdfs.size>3) OutlinedTextField(query,{query=it},label={Text("Buscar PDF ou assunto")},singleLine=true,modifier=Modifier.fillMaxWidth())
        val filtered=pdfs.filter{pdf->searchKey(pdf.name+" "+plan.topics.find{it.id==pdf.topic}?.name.orEmpty()).contains(searchKey(query))}
        filtered.take(if(expanded) filtered.size else 3).forEach{pdf->
            OutlinedButton(onClick={open(pdf.url)},modifier=Modifier.fillMaxWidth()){
                Column(Modifier.weight(1f)){
                    Text((if(pdf.favorite)"★ " else "")+pdf.name,maxLines=2)
                    Text("Pág. "+pdf.page+" · "+pdf.visited+"/"+pdf.total+" visitadas · "+(if(pdf.cloud)"Drive" else "Só no navegador de origem"),style=MaterialTheme.typography.bodySmall)
                }
            }
        }
        if(filtered.size>3)TextButton(onClick={expanded=!expanded}){Text(if(expanded)"Mostrar menos" else "Mostrar todos")}
        Button(onClick={open(LIBRARY_URL)},modifier=Modifier.fillMaxWidth()){Text("Abrir biblioteca e adicionar PDFs")}
    }
}
