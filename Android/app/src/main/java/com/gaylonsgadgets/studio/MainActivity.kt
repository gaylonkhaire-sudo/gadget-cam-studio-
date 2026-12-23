package com.gaylonsgadgets.studio

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FilterInputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/** Thin shell around the editor page: picks files (Google Drive included), keeps projects on the phone, serves video with seeking. */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val io = Executors.newSingleThreadExecutor()
    private val root by lazy { File(filesDir, "p").apply { mkdirs() } }
    private var ready = false
    private var waiting: Uri? = null
    private var pending = ""

    private val pick = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(::bring) }
    private val create = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) io.execute {
            try { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(pending.toByteArray()) }; tell("sent") }
            catch (e: Exception) { tell("error", "text" to "Could not save the edit. Try again.") }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        web = WebView(this)
        web.setBackgroundColor(0xFF110F0D.toInt())
        web.settings.apply { javaScriptEnabled = true; mediaPlaybackRequiresUserGesture = false; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; textZoom = 100 }
        web.addJavascriptInterface(Bridge(), "Native")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest) = if (r.url.host == HOST) serve(r) else blocked()
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = r.url.host != HOST
            override fun onPageFinished(v: WebView, url: String) { ready = true; insets(); waiting?.let { waiting = null; bring(it) } }
        }
        setContentView(web)
        ViewCompat.setOnApplyWindowInsetsListener(web) { _, i -> val b = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()); top = b.top; bottom = b.bottom; insets(); i }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) { override fun handleOnBackPressed() = tell("back") })
        fromIntent(intent)
        web.loadUrl("https://$HOST/web/index.html")
    }
    private var top = 0
    private var bottom = 0
    private fun insets() { val d = resources.displayMetrics.density; if (ready) web.evaluateJavascript("document.documentElement.style.setProperty('--st','${top / d}px');document.documentElement.style.setProperty('--sb','${bottom / d}px')", null) }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); fromIntent(intent) }
    @Suppress("DEPRECATION")
    private fun fromIntent(i: Intent?) {
        val u = when (i?.action) { Intent.ACTION_VIEW -> i.data; Intent.ACTION_SEND -> i.getParcelableExtra(Intent.EXTRA_STREAM); else -> null } ?: return
        if (u.scheme != "content") return
        if (ready) bring(u) else waiting = u
    }
    override fun onPause() { super.onPause(); tell("pause") }
    override fun onDestroy() { io.shutdown(); web.destroy(); super.onDestroy() }

    private fun tell(type: String, vararg kv: Pair<String, Any>) {
        val j = JSONObject().put("type", type); kv.forEach { j.put(it.first, it.second) }
        runOnUiThread { if (ready) web.evaluateJavascript("window.onNative&&window.onNative($j)", null) }
    }

    // ---------- bring a project onto the phone ----------
    private fun bring(uri: Uri) {
        var size = -1L
        try { contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { if (it.moveToFirst() && !it.isNull(0)) size = it.getLong(0) } } catch (_: Exception) {}
        unpack(size) { contentResolver.openInputStream(uri) ?: throw Exception("open") }
    }
    private fun unpack(size: Long, open: () -> InputStream) = io.execute {
        val tmp = File(filesDir, "incoming").apply { deleteRecursively(); mkdirs() }
        try {
            tell("progress", "title" to "Getting your video", "pct" to if (size > 0) 0 else -1)
            var got = 0L; var last = -1; var used = 0L
            val counted = object : FilterInputStream(open()) {
                override fun read(b: ByteArray, o: Int, l: Int): Int { val n = super.read(b, o, l); if (n > 0) { got += n; val p = if (size > 0) (got * 100 / size).toInt().coerceAtMost(99) else -1; if (p != last) { last = p; tell("progress", "title" to "Getting your video", "pct" to p) } }; return n }
            }
            ZipInputStream(counted.buffered(1 shl 16)).use { z ->
                while (true) {
                    val e = z.nextEntry ?: break
                    if (e.isDirectory || !e.name.matches(NAME)) continue
                    File(tmp, e.name).outputStream().use { out -> val b = ByteArray(1 shl 16); while (true) { val n = z.read(b); if (n < 0) break; used += n; if (used > MAX) throw Exception("big"); out.write(b, 0, n) } }
                }
            }
            val pj = JSONObject(File(tmp, "project.json").readText())
            require(pj.getString("kind") == "gadget-project")
            val id = pj.getString("id"); require(id.matches(ID))
            val dst = File(root, id); val old = File(dst, "edit.json").takeIf { it.exists() }?.readText()
            dst.deleteRecursively(); if (!tmp.renameTo(dst)) throw Exception("move")
            if (old != null) File(dst, "edit.json").writeText(old)
            tell("opened", "id" to id)
        } catch (e: Exception) {
            tell("error", "text" to if (filesDir.usableSpace < 50_000_000) "This phone is out of space" else "That file did not open. Pick the .studio.zip file from the NIMO.")
        } finally { tmp.deleteRecursively() }
    }

    // ---------- pages and video ----------
    private fun blocked() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
    private fun serve(r: WebResourceRequest): WebResourceResponse {
        val seg = r.url.pathSegments
        try {
            if (seg.size == 2 && seg[0] == "web") return WebResourceResponse(mime(seg[1]), "utf-8", assets.open("web/${seg[1]}"))
            if (seg.size == 3 && seg[0] == "p" && seg[1].matches(ID) && seg[2].matches(NAME)) {
                val f = File(File(root, seg[1]), seg[2]); val len = f.length(); if (!f.exists()) return blocked()
                val h = r.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value
                val m = h?.let { Regex("bytes=(\\d+)-(\\d*)").find(it) }
                val a = m?.groupValues?.get(1)?.toLong() ?: 0L; val b = (m?.groupValues?.get(2)?.toLongOrNull() ?: (len - 1)).coerceAtMost(len - 1)
                if (a > b) return WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", mapOf("Content-Range" to "bytes */$len"), "".byteInputStream())
                val head = mutableMapOf("Accept-Ranges" to "bytes", "Content-Length" to "${b - a + 1}", "Access-Control-Allow-Origin" to "https://$HOST")
                if (m != null) head["Content-Range"] = "bytes $a-$b/$len"
                return WebResourceResponse(mime(seg[2]), null, if (m != null) 206 else 200, if (m != null) "Partial Content" else "OK", head, Slice(f, a, b - a + 1))
            }
        } catch (_: Exception) {}
        return blocked()
    }
    private class Slice(f: File, at: Long, private var left: Long) : InputStream() {
        private val r = RandomAccessFile(f, "r").apply { seek(at) }
        override fun read(): Int { if (left <= 0) return -1; left--; return r.read() }
        override fun read(b: ByteArray, o: Int, l: Int): Int { if (left <= 0) return -1; val n = r.read(b, o, minOf(l.toLong(), left).toInt()); if (n > 0) left -= n; return n }
        override fun available() = left.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        override fun close() = r.close()
    }
    private fun mime(n: String) = when (n.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "woff2" -> "font/woff2"; "mp4" -> "video/mp4"; "jpg" -> "image/jpeg"; "json" -> "application/json"; else -> "application/octet-stream" }

    // ---------- what the page can ask for ----------
    inner class Bridge {
        @JavascriptInterface fun open() = runOnUiThread { pick.launch(arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream")) }
        @JavascriptInterface fun sample() = unpack(-1) { assets.open("web/sample.studio.zip") }
        @JavascriptInterface fun list(): String { val a = JSONArray(); root.listFiles()?.forEach { d -> val p = File(d, "project.json"); if (p.exists()) a.put(JSONObject().put("id", d.name).put("project", p.readText()).put("edit", File(d, "edit.json").takeIf { it.exists() }?.readText() ?: JSONObject.NULL)) }; return a.toString() }
        @JavascriptInterface fun saveEdit(id: String, text: String) { if (id.matches(ID)) { val d = File(root, id); if (d.exists()) { val t = File(d, "edit.tmp"); t.writeText(text); t.renameTo(File(d, "edit.json")) } } }
        @JavascriptInterface fun remove(id: String) { if (id.matches(ID)) File(root, id).deleteRecursively() }
        @JavascriptInterface fun send(name: String, text: String) { pending = text; runOnUiThread { create.launch(name) } }
        @JavascriptInterface fun share(name: String, text: String) {
            val f = File(File(cacheDir, "share").apply { mkdirs() }, name.replace(Regex("[/\\\\]"), "")); f.writeText(text)
            val u = FileProvider.getUriForFile(this@MainActivity, "com.gaylonsgadgets.studio.files", f)
            runOnUiThread { startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Send your edit")) }
        }
        @JavascriptInterface fun awake(on: Boolean) = runOnUiThread { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        @JavascriptInterface fun exit() = runOnUiThread { moveTaskToBack(true) }
    }
    companion object { const val HOST = "appassets.androidplatform.net"; const val MAX = 6_000_000_000L; val ID = Regex("[\\w-]{1,80}"); val NAME = Regex("[\\w-]{1,60}\\.(json|mp4|jpg)") }
}
