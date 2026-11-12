package ca.snowpanda.markdownmonkey

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.OpenableColumns
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.File
import java.io.FileNotFoundException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * A single-document markdown editor: the WYSIWYG editor runs in a WebView, and
 * this activity handles files (open, save as .md, export as PDF).
 */
class MainActivity : AppCompatActivity(), EditorBridge.Listener {

    private lateinit var webView: WebView
    private lateinit var toolbar: MaterialToolbar

    private var documentUri: Uri? = null
    private var documentName = ""
    private var dirty = false

    /** Latest markdown reported by the page (debounced), for saving instance state. */
    private var markdown = ""

    private var pageReady = false
    private var pendingLoad: String? = null

    /** Runs after the current save succeeds, e.g. opening another file. */
    private var afterSave: (() -> Unit)? = null

    private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let { openUri(it) }
    }
    private val createDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("text/markdown")) { uri ->
        if (uri == null) {
            afterSave = null
        } else {
            takePermission(uri)
            documentUri = uri
            documentName = displayName(uri)
            save()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        documentName = getString(R.string.untitled)

        val root = findViewById<android.view.View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        toolbar = findViewById(R.id.toolbar)
        toolbar.inflateMenu(R.menu.main)
        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.action_new -> confirmDiscard { newDocument() }
                R.id.action_open -> confirmDiscard { openDocument.launch(arrayOf("text/markdown", "text/x-markdown", "text/plain", "application/octet-stream")) }
                R.id.action_save -> save()
                R.id.action_save_as -> saveAs()
                R.id.action_export_pdf -> exportPdf()
                else -> return@setOnMenuItemClickListener false
            }
            true
        }

        webView = findViewById(R.id.webview)
        setUpWebView()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = confirmDiscard { finish() }
        })

        if (savedInstanceState != null) {
            restoreState(savedInstanceState)
        } else {
            handleIntent(intent)
        }
        updateTitle()
    }

    private fun setUpWebView() {
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = false
            allowFileAccess = false
            allowContentAccess = false
        }
        webView.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            // The page never navigates; anything that tries to is a link to open elsewhere.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                onOpenLink(request.url.toString())
                return true
            }
        }
        webView.addJavascriptInterface(EditorBridge(this, this), "VsMarkdownAndroid")
        webView.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/assets/editor/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data != null) {
            confirmDiscard { handleIntent(intent) }
        }
    }

    private fun handleIntent(intent: Intent?) {
        val uri = intent?.data ?: return
        if (intent.action == Intent.ACTION_VIEW || intent.action == Intent.ACTION_EDIT) {
            openUri(uri)
        }
    }

    // --- Editor page ---------------------------------------------------------

    override fun onEditorReady() {
        pageReady = true
        pendingLoad?.let { runLoad(it) }
        pendingLoad = null
    }

    override fun onEditorChanged(markdown: String, dirty: Boolean) {
        this.markdown = markdown
        if (this.dirty != dirty) {
            this.dirty = dirty
            updateTitle()
        }
    }

    override fun onOpenLink(href: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(href)).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            toast(getString(R.string.no_app_for_link))
        }
    }

    /** Shows [text] in the editor. With [keepDirty], it counts as unsaved changes. */
    private fun loadIntoEditor(text: String, keepDirty: Boolean = false) {
        markdown = text
        dirty = keepDirty
        updateTitle()
        val call = "window.vsmarkdown.load(${JSONObject.quote(text)}, $keepDirty)"
        if (pageReady) runLoad(call) else pendingLoad = call
    }

    private fun runLoad(call: String) = webView.evaluateJavascript(call, null)

    /** Fetches the editor's current markdown, without waiting for its debounce. */
    private fun withMarkdown(callback: (String) -> Unit) {
        if (!pageReady) {
            callback(markdown)
            return
        }
        webView.evaluateJavascript("window.vsmarkdown.getMarkdown()") { result ->
            // The result is a JSON-encoded string.
            callback(JSONArray("[$result]").getString(0))
        }
    }

    // --- Files ---------------------------------------------------------------

    private fun newDocument() {
        documentUri = null
        documentName = getString(R.string.untitled)
        loadIntoEditor("")
    }

    private fun openUri(uri: Uri) {
        lifecycleScope.launch {
            try {
                val text = withContext(Dispatchers.IO) {
                    contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) }
                        ?: throw FileNotFoundException(uri.toString())
                }
                takePermission(uri)
                documentUri = uri
                documentName = displayName(uri)
                loadIntoEditor(text.removePrefix("\uFEFF").replace("\r\n", "\n"))
            } catch (e: Exception) {
                toast(getString(R.string.open_failed, e.localizedMessage ?: e.javaClass.simpleName))
            }
        }
    }

    private fun save() {
        val uri = documentUri ?: return saveAs()
        withMarkdown { text ->
            lifecycleScope.launch {
                try {
                    withContext(Dispatchers.IO) { write(uri, text) }
                    webView.evaluateJavascript("window.vsmarkdown.markSaved(${JSONObject.quote(text)})", null)
                    dirty = false
                    updateTitle()
                    toast(getString(R.string.saved, documentName))
                    afterSave?.invoke()
                    afterSave = null
                } catch (e: Exception) {
                    // E.g. a file shared read-only by another app: save a copy instead.
                    toast(getString(R.string.save_failed, e.localizedMessage ?: e.javaClass.simpleName))
                    if (e is SecurityException) saveAs() else afterSave = null
                }
            }
        }
    }

    private fun saveAs() {
        val name = documentName.takeIf { it.endsWith(".md", ignoreCase = true) || it.endsWith(".markdown", ignoreCase = true) }
            ?: "${documentName.substringBeforeLast('.')}.md"
        createDocument.launch(name)
    }

    private fun write(uri: Uri, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        // "wt" truncates; a few providers only support "w".
        val stream = try {
            contentResolver.openOutputStream(uri, "wt")
        } catch (e: IllegalArgumentException) {
            contentResolver.openOutputStream(uri, "w")
        } catch (e: FileNotFoundException) {
            contentResolver.openOutputStream(uri, "w")
        } ?: throw FileNotFoundException(uri.toString())
        stream.use { it.write(bytes) }
    }

    /** Uses Android's print system, whose "Save as PDF" printer writes the PDF file. */
    private fun exportPdf() {
        val jobName = documentName.substringBeforeLast('.').ifEmpty { getString(R.string.app_name) }
        // Hide the caret and selection before the page is laid out for printing.
        webView.evaluateJavascript("window.vsmarkdown?.editor.commands.blur()") {
            val printManager = getSystemService(PrintManager::class.java)
            printManager.print(jobName, webView.createPrintDocumentAdapter(jobName), PrintAttributes.Builder().build())
        }
    }

    private fun takePermission(uri: Uri) {
        try {
            contentResolver.takePersistableUriPermission(
                uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
            )
        } catch (e: SecurityException) {
            // Not a persistable grant (e.g. opened from another app); fine for this session.
        }
    }

    private fun displayName(uri: Uri): String {
        val name = try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
        } catch (e: Exception) {
            null
        }
        return name ?: uri.lastPathSegment?.substringAfterLast('/') ?: getString(R.string.untitled)
    }

    // --- Unsaved changes -----------------------------------------------------

    private fun confirmDiscard(action: () -> Unit) {
        if (!dirty) {
            action()
            return
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(getString(R.string.unsaved_title, documentName))
            .setMessage(R.string.unsaved_message)
            .setPositiveButton(R.string.action_save) { _, _ ->
                afterSave = action
                save()
            }
            .setNegativeButton(R.string.dont_save) { _, _ -> action() }
            .setNeutralButton(R.string.cancel, null)
            .show()
    }

    private fun updateTitle() {
        toolbar.title = if (dirty) "• $documentName" else documentName
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    // --- Instance state (theme changes, process death) -----------------------

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // The document can be too big for the Bundle, so it goes to a cache file.
        draftFile().writeText(markdown)
        outState.putParcelable(KEY_URI, documentUri)
        outState.putString(KEY_NAME, documentName)
        outState.putBoolean(KEY_DIRTY, dirty)
    }

    @Suppress("DEPRECATION")
    private fun restoreState(state: Bundle) {
        documentUri = state.getParcelable(KEY_URI)
        documentName = state.getString(KEY_NAME) ?: getString(R.string.untitled)
        val draft = draftFile().takeIf { it.exists() }?.readText() ?: ""
        loadIntoEditor(draft, keepDirty = state.getBoolean(KEY_DIRTY))
    }

    private fun draftFile() = File(cacheDir, "draft.md")

    private companion object {
        const val KEY_URI = "documentUri"
        const val KEY_NAME = "documentName"
        const val KEY_DIRTY = "dirty"
    }
}
