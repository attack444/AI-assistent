import Prism from "prismjs";

// Prism grammars register themselves onto the shared singleton and each one
// extends the previous, so the import order below is significant.
import "prismjs/components/prism-markup";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-css";
import "prismjs/components/prism-json";
import "prismjs/components/prism-markdown";
import "prismjs/components/prism-docker";

const GRAMMARS: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  css: "css",
  json: "json",
  md: "markdown",
  docker: "docker",
};

export function languageFromPath(path: string): string {
  if (path === "Dockerfile" || path.endsWith("/Dockerfile")) return "docker";
  const extension = path.split(".").pop() ?? "";
  return extension in GRAMMARS ? extension : "text";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Returns Prism-tokenised HTML, falling back to plain escaped text. */
export function highlight(code: string, language: string): string {
  const grammarName = GRAMMARS[language];
  const grammar = grammarName ? Prism.languages[grammarName] : undefined;

  if (!grammar) return escapeHtml(code);

  try {
    return Prism.highlight(code, grammar, grammarName as string);
  } catch {
    return escapeHtml(code);
  }
}
