package ca.snowpanda.markdownmonkey

import android.app.Activity
import android.webkit.JavascriptInterface

/**
 * Object the editor page calls as `VsMarkdownAndroid`. JavaScript calls arrive on
 * a WebView background thread, so each one is handed to the UI thread.
 */
class EditorBridge(private val activity: Activity, private val listener: Listener) {

    interface Listener {
        fun onEditorReady()
        fun onEditorChanged(markdown: String, dirty: Boolean)
        fun onOpenLink(href: String)
    }

    @JavascriptInterface
    fun onReady() = activity.runOnUiThread { listener.onEditorReady() }

    @JavascriptInterface
    fun onChange(markdown: String, dirty: Boolean) =
        activity.runOnUiThread { listener.onEditorChanged(markdown, dirty) }

    @JavascriptInterface
    fun openLink(href: String) = activity.runOnUiThread { listener.onOpenLink(href) }
}
