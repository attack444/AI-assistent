import Prism from "prismjs";
import "prismjs/components/prism-markup";
import "prismjs/components/prism-css";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-json";
import "prismjs/components/prism-markdown";

import type { FileNode } from "@/data/mock-ide";

const grammarByLanguage: Record<FileNode["language"], string> = {
  tsx: "tsx",
  ts: "typescript",
  css: "css",
  json: "json",
  md: "markdown",
};

export function highlightCode(code: string, language: FileNode["language"]): string {
  const grammarName = grammarByLanguage[language];
  const grammar = Prism.languages[grammarName];
  if (!grammar) return code;
  return Prism.highlight(code, grammar, grammarName);
}
