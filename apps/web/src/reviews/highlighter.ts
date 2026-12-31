import highlighter from 'highlight.js/lib/common';

const LANGUAGES: Record<string, string> = {
  bash: 'bash',
  c: 'c',
  cc: 'cpp',
  cjs: 'javascript',
  cpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  go: 'go',
  gradle: 'kotlin',
  graphql: 'graphql',
  h: 'cpp',
  html: 'xml',
  java: 'java',
  js: 'javascript',
  json: 'json',
  jsx: 'javascript',
  kt: 'kotlin',
  kts: 'kotlin',
  less: 'less',
  lua: 'lua',
  md: 'markdown',
  mjs: 'javascript',
  php: 'php',
  pl: 'perl',
  py: 'python',
  r: 'r',
  rb: 'ruby',
  rs: 'rust',
  scss: 'scss',
  sh: 'bash',
  sql: 'sql',
  svg: 'xml',
  swift: 'swift',
  toml: 'ini',
  ts: 'typescript',
  tsx: 'typescript',
  vb: 'vbnet',
  vue: 'xml',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
};

const TAG = /<span[^>]*>|<\/span>/g;

export function languageOf(path: string): string | undefined {
  return LANGUAGES[path.split('.').at(-1)?.toLowerCase() ?? ''];
}

export function highlightLines(lines: readonly string[], language: string): string[] {
  const { value } = highlighter.highlight(lines.join('\n'), { language, ignoreIllegals: true });
  let open: string[] = [];
  return value.split('\n').map((line) => {
    const start = open.join('');
    for (const [tag] of line.matchAll(TAG)) {
      open = tag === '</span>' ? open.slice(0, -1) : [...open, tag];
    }
    return `${start}${line}${'</span>'.repeat(open.length)}`;
  });
}
