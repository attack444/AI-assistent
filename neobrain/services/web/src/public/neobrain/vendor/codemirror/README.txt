CodeMirror 5.65.16
==================

Self-hosted copy of the CodeMirror assets used by the NeoBrain IDE.

Why: the editor previously loaded CodeMirror from cdnjs.cloudflare.com.
On networks where that CDN is blocked or slow, the whole chat page stayed
in `document.readyState = "loading"` until the browser timed out.

License: MIT — https://codemirror.net/LICENSE
Source: https://github.com/codemirror/codemirror/tree/5.65.16
