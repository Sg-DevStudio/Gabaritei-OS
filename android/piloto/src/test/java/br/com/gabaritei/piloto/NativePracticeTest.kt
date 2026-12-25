package br.com.gabaritei.piloto
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
class NativePracticeTest{
 private fun bank()=JSONObject().put("nome","Teste").put("config",JSONObject().put("formato","certoerrado").put("quantidade",1)).put("questoes",JSONArray().put(JSONObject().put("id","q1").put("enunciado","O prazo é de 3 dias.").put("alternativas",JSONArray(listOf("Certo","Errado"))).put("correta",0).put("comentario","O material estabelece 3 dias.").put("trecho","Prazo: 3 dias."))).put("respostas",JSONObject().put("q1",0))
 @Test fun bankKeepsAnswersAndRejectsIncompleteOrDuplicateQuestions(){val b=bank();NativePractice.validateBank(b);assertEquals(0,b.getJSONObject("respostas").getInt("q1"));b.getJSONArray("questoes").put(JSONObject(b.getJSONArray("questoes").getJSONObject(0).toString()).put("id","q2"));assertThrows(IllegalArgumentException::class.java){NativePractice.validateBank(b)};assertThrows(IllegalArgumentException::class.java){NativePractice.validateBank(bank().put("questoes",JSONArray()))}}
 @Test fun essayRejectsInventedQuotesAndNeverKeepsANumericScore(){val text="A tecnologia facilita o acesso.";val criteria=JSONArray();repeat(4){criteria.put(JSONObject().put("nome","Tema").put("analise","Claro.").put("trecho",text).put("sugestao","Detalhe o exemplo."))};val a=JSONObject().put("resumo","Há uma tese.").put("criterios",criteria).put("ajustes",JSONArray()).put("proximoTreino","Desenvolva um parágrafo.").put("nota",99);assertTrue(NativePractice.validateAssessment(a,text).isNull("nota"));criteria.getJSONObject(0).put("trecho","Trecho inventado.");assertThrows(IllegalArgumentException::class.java){NativePractice.validateAssessment(a,text)}}
 @Test fun editedEssayBecomesANewVersionWithoutChangingThePrevious(){val r=NativePractice.newEssay().put("id","original").put("texto","original preservado").put("avaliacao",JSONObject()).put("corrigidaEm","hoje");val next=NativePractice.newVersion(r).put("texto","nova versão");assertFalse(next.has("id"));assertFalse(next.has("avaliacao"));assertEquals("original preservado",r.getString("texto"));assertTrue(r.has("avaliacao"))}
 @Test fun errorsDoNotOfferPaidFallback(){assertTrue(NativePractice.error(IllegalStateException("HTTP 429")).contains("Nenhum modelo pago"));assertTrue(NativePractice.error(IllegalStateException("HTTP 503")).contains("ocupado"))}
 @Test fun alternativeReasonsAndRecallScoresPreserveObjectiveAnswers(){val b=bank();val q=b.getJSONArray("questoes").getJSONObject(0);q.put("explicacoes",JSONArray(listOf("O prazo está expresso no material.","O texto prevê exatamente três dias.")));NativePractice.validateBank(b);val changed=NativePractice.assessCard(b,0,false,"2026-11-12");val repeated=NativePractice.assessCard(changed,0,true,"2026-11-12");assertFalse(b.has("treinoCartoes"));assertEquals(0,repeated.getJSONObject("respostas").getInt("q1"));assertEquals(1,repeated.getJSONObject("treinoCartoes").getJSONObject("q1").getInt("erros"));assertEquals(1,repeated.getJSONObject("treinoCartoes").getJSONObject("q1").getInt("acertos"));assertEquals(2,repeated.getJSONArray("questoes").getJSONObject(0).getJSONArray("explicacoes").length());q.put("explicacoes",JSONArray(listOf("Incompleta")));assertThrows(IllegalArgumentException::class.java){NativePractice.validateBank(b)}}
 @Test fun legacyReasonsAreValidatedAndAddedWithoutChangingAnswersOrOriginal(){
  val old=bank().put("future",42);val before=old.toString();val q=old.getJSONArray("questoes").getJSONObject(0)
  val output=JSONObject().put("erro","").put("explicacoes",JSONArray(listOf("O prazo coincide com o material.","A negativa contradiz o prazo de três dias expresso no material.")))
  val next=NativePractice.withExplanations(old,0,output)
  assertEquals(before,old.toString());assertEquals(42,next.getInt("future"));assertEquals(old.getJSONObject("respostas").toString(),next.getJSONObject("respostas").toString());assertEquals(q.getInt("correta"),next.getJSONArray("questoes").getJSONObject(0).getInt("correta"))
  assertTrue(NativePractice.explanationPrompt(q).contains("conceito errado"))
  assertThrows(IllegalArgumentException::class.java){NativePractice.withExplanations(old,0,JSONObject(output.toString()).put("erro","Referência insuficiente."))}
  assertThrows(IllegalArgumentException::class.java){NativePractice.withExplanations(old,0,JSONObject(output.toString()).put("explicacoes",JSONArray().put("Só uma")))}
 }
 @Test fun essayContentHashMatchesWebCanonicalJsonWithSlashesQuotesAndNewlines(){
  val sample=JSONObject()
   .put("texto","  Primeiro parágrafo com barra / e aspas \"teste\".\n\nSegundo parágrafo com barra invertida \\ e acentuação.  ")
   .put("criterios","Tema; coesão\ncoerência.")
   .put("proposta","Discuta \"desafios\" e soluções (10/10).")
   .put("banca","CESPE / Cebraspe")
   .put("tema","Transformação digital e inclusão")
  assertEquals("d454e0c8a7bc760096eef8b0b2b51ca4d5ee464891d92cd71210ecace8bb0ecb",NativePractice.essayContentHash(sample))
 }
}
