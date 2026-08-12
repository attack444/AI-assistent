import { describe, expect, it } from 'vitest'

import { languageFromPath, tokenize, tokenizeLines } from './highlight'

describe('highlight', () => {
  it('определяет язык по расширению файла', () => {
    expect(languageFromPath('src/components/Hero.tsx')).toBe('tsx')
    expect(languageFromPath('src/api/agent.ts')).toBe('ts')
    expect(languageFromPath('package.json')).toBe('json')
    expect(languageFromPath('src/styles/globals.css')).toBe('css')
    expect(languageFromPath('README.md')).toBe('markdown')
    expect(languageFromPath('Dockerfile')).toBe('plain')
  })

  it('разбирает ключевые слова, строки и комментарии', () => {
    const tokens = tokenize("const name = 'Neobrain' // комментарий", 'ts')
    const byType = (type: string) => tokens.filter((token) => token.type === type)

    expect(byType('keyword')[0].value).toBe('const')
    expect(byType('string')[0].value).toBe("'Neobrain'")
    expect(byType('comment')[0].value).toBe('// комментарий')
  })

  it('сохраняет исходный текст без потерь', () => {
    const source = 'function run() {\n  return 42\n}\n'
    expect(
      tokenize(source, 'ts')
        .map((token) => token.value)
        .join(''),
    ).toBe(source)
  })

  it('раскладывает токены по строкам для нумерации', () => {
    const lines = tokenizeLines('const a = 1\nconst b = 2\n', 'ts')
    expect(lines).toHaveLength(3)
    expect(lines[0].map((token) => token.value).join('')).toBe('const a = 1')
    expect(lines[2]).toEqual([])
  })

  it('подсвечивает ключи JSON отдельно от значений', () => {
    const tokens = tokenize('{"name": "neobrain-site"}', 'json')
    expect(tokens.find((token) => token.type === 'property')?.value).toBe('"name"')
    expect(tokens.find((token) => token.type === 'string')?.value).toBe('"neobrain-site"')
  })
})
