export type TokenType =
  | 'plain'
  | 'comment'
  | 'string'
  | 'keyword'
  | 'number'
  | 'function'
  | 'property'
  | 'tag'
  | 'attribute'
  | 'punctuation'

export type Token = { type: TokenType; value: string }

export type Language = 'tsx' | 'ts' | 'json' | 'css' | 'html' | 'markdown' | 'plain'

type Rule = { type: TokenType; pattern: RegExp }

const KEYWORDS =
  'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|import|from|export|default|async|await|new|class|extends|implements|interface|type|enum|as|of|in|typeof|instanceof|try|catch|finally|throw|yield|this|super|null|undefined|true|false|void|readonly|public|private|protected|static'

const scriptRules: Rule[] = [
  { type: 'comment', pattern: /\/\/[^\n]*|\/\*[\s\S]*?\*\//y },
  { type: 'string', pattern: /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/y },
  { type: 'keyword', pattern: new RegExp(`\\b(?:${KEYWORDS})\\b`, 'y') },
  { type: 'number', pattern: /\b\d+(?:\.\d+)?\b/y },
  { type: 'function', pattern: /\b[A-Za-z_$][\w$]*(?=\s*\()/y },
  { type: 'property', pattern: /(?<=\.)[A-Za-z_$][\w$]*/y },
  { type: 'punctuation', pattern: /[{}()[\]<>.,;:+\-*/%=!&|?]+/y },
]

const jsonRules: Rule[] = [
  { type: 'property', pattern: /"(?:\\.|[^"\\])*"(?=\s*:)/y },
  { type: 'string', pattern: /"(?:\\.|[^"\\])*"/y },
  { type: 'keyword', pattern: /\b(?:true|false|null)\b/y },
  { type: 'number', pattern: /-?\b\d+(?:\.\d+)?\b/y },
  { type: 'punctuation', pattern: /[{}[\],:]/y },
]

const cssRules: Rule[] = [
  { type: 'comment', pattern: /\/\*[\s\S]*?\*\//y },
  { type: 'string', pattern: /'[^'\n]*'|"[^"\n]*"/y },
  { type: 'property', pattern: /[-a-zA-Z]+(?=\s*:)/y },
  { type: 'keyword', pattern: /@[a-z-]+|--[\w-]+/y },
  { type: 'number', pattern: /-?\b\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|fr)?\b|#[0-9a-fA-F]{3,8}/y },
  { type: 'punctuation', pattern: /[{}();:,]/y },
]

const htmlRules: Rule[] = [
  { type: 'comment', pattern: /<!--[\s\S]*?-->/y },
  { type: 'tag', pattern: /<\/?[a-zA-Z][\w-]*|\/?>/y },
  { type: 'string', pattern: /'[^'\n]*'|"[^"\n]*"/y },
  { type: 'attribute', pattern: /[a-zA-Z-]+(?==)/y },
  { type: 'punctuation', pattern: /=/y },
]

const markdownRules: Rule[] = [
  { type: 'keyword', pattern: /^#{1,6}[^\n]*/my },
  { type: 'string', pattern: /`[^`\n]*`|```[\s\S]*?```/y },
  { type: 'function', pattern: /\*\*[^*\n]+\*\*/y },
  { type: 'property', pattern: /\[[^\]\n]*\]\([^)\n]*\)/y },
  { type: 'punctuation', pattern: /^[-*+]\s|^>\s/my },
]

const rulesByLanguage: Record<Language, Rule[]> = {
  tsx: scriptRules,
  ts: scriptRules,
  json: jsonRules,
  css: cssRules,
  html: htmlRules,
  markdown: markdownRules,
  plain: [],
}

export function languageFromPath(path: string): Language {
  if (path.endsWith('.tsx') || path.endsWith('.jsx')) return 'tsx'
  if (path.endsWith('.ts') || path.endsWith('.js') || path.endsWith('.mjs')) return 'ts'
  if (path.endsWith('.json')) return 'json'
  if (path.endsWith('.css')) return 'css'
  if (path.endsWith('.html')) return 'html'
  if (path.endsWith('.md')) return 'markdown'
  return 'plain'
}

function pushPlain(tokens: Token[], char: string) {
  const last = tokens[tokens.length - 1]
  if (last && last.type === 'plain') last.value += char
  else tokens.push({ type: 'plain', value: char })
}

/** Greedy left-to-right tokenizer: the first matching rule at the cursor wins. */
export function tokenize(code: string, language: Language): Token[] {
  const rules = rulesByLanguage[language]
  if (rules.length === 0) return code.length ? [{ type: 'plain', value: code }] : []

  const tokens: Token[] = []
  let index = 0

  while (index < code.length) {
    let matched = false

    for (const rule of rules) {
      rule.pattern.lastIndex = index
      const match = rule.pattern.exec(code)
      if (match && match.index === index && match[0].length > 0) {
        tokens.push({ type: rule.type, value: match[0] })
        index += match[0].length
        matched = true
        break
      }
    }

    if (!matched) {
      pushPlain(tokens, code[index])
      index += 1
    }
  }

  return tokens
}

/** Same tokens, but grouped per source line so a gutter can be rendered. */
export function tokenizeLines(code: string, language: Language): Token[][] {
  const lines: Token[][] = [[]]

  for (const token of tokenize(code, language)) {
    const parts = token.value.split('\n')
    parts.forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part.length > 0) lines[lines.length - 1].push({ type: token.type, value: part })
    })
  }

  return lines
}

export const tokenClassName: Record<TokenType, string> = {
  plain: '',
  comment: 'text-muted-foreground italic',
  string: 'text-emerald-600 dark:text-emerald-400',
  keyword: 'text-violet-600 dark:text-violet-400',
  number: 'text-amber-600 dark:text-amber-400',
  function: 'text-blue-600 dark:text-sky-400',
  property: 'text-sky-700 dark:text-sky-300',
  tag: 'text-rose-600 dark:text-rose-400',
  attribute: 'text-orange-600 dark:text-orange-300',
  punctuation: 'text-muted-foreground',
}
