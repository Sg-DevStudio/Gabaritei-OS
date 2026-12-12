package br.com.gabaritei.piloto

import org.junit.Assert.*
import org.junit.Test

class SyncFastPathTest {
    private fun sampleJson(rev:Long=7,gen:String="auto-pc-1",updatedAt:String="2026-12-12T09:00:00Z") =
        """{"versao":2,"config":{"rev":$rev,"syncGeneration":"$gen","atualizadoEm":"$updatedAt"}}"""

    private fun sampleMeta(rev:Long=7,gen:String="auto-pc-1",updatedAt:String="2026-12-12T09:00:00Z",clientId:String="fb-pc-1",formato:Int=2):Map<String,Any> =
        mapOf("formato" to formato,"chunks" to 2,"rev" to rev,"syncGeneration" to gen,"updatedAt" to updatedAt,"clientId" to clientId)

    @Test fun metaMatchesLocalWhenRevGenerationAndTimestampMatch() {
        assertTrue(SyncFastPath.metaMatchesLocal(sampleMeta(),sampleJson()))
    }

    @Test fun metaDoesNotMatchWhenRevOrTimestampOrGenerationDiffers() {
        assertFalse(SyncFastPath.metaMatchesLocal(sampleMeta(rev=8),sampleJson(rev=7)))
        assertFalse(SyncFastPath.metaMatchesLocal(sampleMeta(updatedAt="2026-12-12T09:01:00Z"),sampleJson()))
        assertFalse(SyncFastPath.metaMatchesLocal(sampleMeta(gen="principal-novo"),sampleJson()))
        assertFalse(SyncFastPath.metaMatchesLocal(sampleMeta(formato=1),sampleJson()))
        assertFalse(SyncFastPath.metaMatchesLocal(sampleMeta(),null))
    }

    @Test fun observeIgnoresSelfEchoAndAlreadyConfirmedRevision() {
        val known=SyncFastPath.fingerprintFromJson(sampleJson())
        assertTrue(SyncFastPath.shouldIgnoreSnapshot(sampleMeta(clientId="android-me",rev=99),"android-me",known))
        assertTrue(SyncFastPath.shouldIgnoreSnapshot(sampleMeta(clientId="fb-pc-1",rev=7),"android-me",known))
        assertFalse(SyncFastPath.shouldIgnoreSnapshot(sampleMeta(clientId="fb-pc-1",rev=8),"android-me",known))
        assertTrue(SyncFastPath.shouldIgnoreSnapshot(null,"android-me",known))
    }
}
