package br.com.gabaritei.piloto

import android.content.Intent
import android.graphics.Rect
import android.graphics.pdf.PdfDocument
import android.os.SystemClock
import android.view.*
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReaderGestureTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val ui get() = inst.uiAutomation
    private fun bounds(label: String): Rect {
        fun search(n: AccessibilityNodeInfo): Rect? {
            if (n.text?.toString()?.contains(label) == true || n.contentDescription?.toString() == label)
                return Rect().also { n.getBoundsInScreen(it) }
            for (i in 0 until n.childCount) n.getChild(i)?.let { search(it)?.let { r -> return r } }
            return null
        }
        repeat(35) {
            ui.rootInActiveWindow?.let { search(it) }?.let { return it }
            SystemClock.sleep(160)
        }
        error("Controle ausente: $label")
    }

    @Test fun readerGestures() {
        val c = inst.targetContext
        check(c.packageName.endsWith(".qa"))
        val dir = File(c.cacheDir, "gestures-" + SystemClock.elapsedRealtime()).apply { mkdirs() }
        val pdf = File(dir, "test.pdf")
        val doc = PdfDocument(); try {
            val page = doc.startPage(PdfDocument.PageInfo.Builder(400, 600, 1).create())
            page.canvas.drawColor(android.graphics.Color.WHITE)
            doc.finishPage(page)
            pdf.outputStream().use { doc.writeTo(it) }
        } finally { doc.close() }
        val entry = LocalPdfEntry(id="sample", name="Teoria administrativa para concursos federais.pdf", filePath=pdf.path, totalPages=1)
        ui.serviceInfo = ui.serviceInfo.apply { flags = flags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS }
        val activity = inst.startActivitySync(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try {
            inst.runOnMainSync { activity.setContentView(androidx.compose.ui.platform.ComposeView(activity).apply { setContent { NativePdfReaderScreen(entry,dir,"",{}, {}, {}) } }) }
            SystemClock.sleep(1500)
            val view = activity.window.decorView
            val title = bounds("Teoria administrativa")
            var inset = 0
            inst.runOnMainSync {
                if (android.os.Build.VERSION.SDK_INT >= 28) inset = view.rootWindowInsets.displayCutout?.safeInsetTop ?: 0
            }
            val required = InstrumentationRegistry.getArguments().getString("requireCutout") == "true"
            check((!required || inset > 0) && title.top >= inset) { "cutout=$inset title=$title" }
            android.util.Log.i("ReaderQA","cutout=$inset title=$title")
            val x = view.width/2f
            val y = view.height/2f
            var start = 0L
            fun event(action:Int, cy:Float, vararg xs:Float) {
                if(action==0) start=SystemClock.uptimeMillis()
                val props=Array(xs.size){i-> MotionEvent.PointerProperties().apply { id=i; toolType=MotionEvent.TOOL_TYPE_FINGER }}
                val coords=Array(xs.size){i-> MotionEvent.PointerCoords().apply { this.x=xs[i]; this.y=cy; pressure=1f; size=1f }}
                val e=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,xs.size,props,coords,0,0,1f,1f,0,0,InputDevice.SOURCE_TOUCHSCREEN,0)
                inst.runOnMainSync { view.dispatchTouchEvent(e) }
                e.recycle()
                SystemClock.sleep(65)
            }
            fun tap(label:String) {
                val r=bounds(label)
                event(0,r.exactCenterY(),r.exactCenterX())
                event(1,r.exactCenterY(),r.exactCenterX())
                SystemClock.sleep(450)
            }
            fun count()=PdfAnnotationStore.load(dir,"sample").activeStrokes(1).size
            tap("Grifar")
            SystemClock.sleep(800)
            event(0,y,x-70);event(2,y,x);event(2,y,x+70);event(1,y,x+70)
            check(count()==1) { "grifo" }
            tap("Borracha")
            event(0,y,x);event(261,y,x,x+90);event(2,y,x-45,x+135);event(262,y,x-45,x+135);event(1,y,x-45)
            check(count()==1) { "pinça apagou o grifo" }
            bounds("200%")
            tap("200%")
            tap("Caneta")
            event(0,y,x-80);event(2,y,x);event(2,y,x+80);event(1,y,x+80)
            check(count()==2) { "caneta" }
            tap("Borracha")
            event(0,y,x);event(1,y,x)
            check(count()==1) { "borracha" }
            tap("Desfazer")
            check(count()==2) { "desfazer" }
            tap("Modo leitura")
            check(bounds("Teoria administrativa").top >= inset)
            tap("Sair do modo leitura")
            bounds("Grifar")
        } finally { inst.runOnMainSync { activity.finish() } }
    }
}
