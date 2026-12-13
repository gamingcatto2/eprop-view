// Design-system guardrail, run by `npm run lint`.
//
// 1. Fails on styling patterns this app has banned: generic "AI-generated"
//    tells and classes that break WCAG 2.2 AA (see the "AI-slop ban list"
//    and "Accessibility" sections of DESIGN SYSTEM COLLECTION.html).
// 2. Fails when the :root tokens in src/app/globals.css and the token table
//    in DESIGN SYSTEM COLLECTION.html disagree, so the doc cannot drift.
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'src')
const DOC = path.join(ROOT, 'DESIGN SYSTEM COLLECTION.html')

// Camera overlays sit on live video, where translucency and custom focus
// handling are deliberate. Everything else follows the rules.
const AR_DIR = path.join('src', 'components', 'ar') + path.sep

const RULES = [
  { id: 'left-accent-stripe', re: /\bborder-l-(?:4|\[\d+px\])\b/, why: 'Thick one-sided accent stripe. Show selection with a background tint instead.' },
  { id: 'hover-lift', re: /\b(?:group-)?hover:-?translate-y-/, why: 'Hover lift. Change border or background colour instead.' },
  { id: 'press-scale', re: /\bactive:(?:[\w-]+\[[^\]]*\]:)?scale-/, why: 'Press scale. Rely on colour states.' },
  { id: 'font-black', re: /\bfont-black\b/, why: 'Heavy weight. Use font-semibold (headings, buttons) or font-medium (labels).' },
  { id: 'oversized-radius', re: /\brounded-(?:xl|2xl|3xl)\b/, why: 'One big radius everywhere. Use rounded-md (controls) or rounded-lg (cards).' },
  { id: 'tiny-text', re: /\btext-\[(?:[0-9]|1[01])px\]/, why: 'Text under 12px. Use text-xs or larger.' },
  { id: 'transition-all', re: /\btransition-all\b/, why: 'Animates layout. Use transition-colors.' },
  { id: 'low-contrast-text', re: /\btext-slate-(?:300|400)\b/, why: 'Below 4.5:1 on white. Use text-slate-500 or darker.', skipAR: true },
  { id: 'default-accent-palette', re: /\b(?:bg|text|border)-(?:violet|indigo|purple|fuchsia)-\d{2,3}\b/, why: 'Tailwind default accent. Use primary or severity tokens.' },
  { id: 'decorative-gradient', re: /\bbg-gradient-to-\w+\b/, why: 'Decorative gradient. Data ramps use HEATMAP_CSS_GRADIENT from map-colors.ts.' },
  { id: 'glass-blur', re: /\bbackdrop-blur(?:-\w+)?\b/, why: 'Glass blur. Use a solid surface.', skipAR: true },
  {
    id: 'hidden-focus',
    re: /(?<![\w:-])(?:focus:|focus-visible:)?outline-none\b/,
    why: 'Removes the global focus outline. Delete it, add a focus-visible:outline-* replacement in the same class string, or mark the line "// focus-ring: parent" when a wrapper shows focus with focus-within.',
    skipAR: true,
    allow: (line) => /focus-visible:outline-(?:2|offset|ring|primary)/.test(line) || /\/\/ focus-ring: parent\b/.test(line),
  },
]

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(tsx|ts)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(full)
  }
  return out
}

const failures = []
for (const file of walk(SRC)) {
  const rel = path.relative(ROOT, file)
  if (rel.startsWith(path.join('src', 'scripts'))) continue
  const isAR = rel.startsWith(AR_DIR)
  fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .forEach((line, index) => {
      for (const rule of RULES) {
        if (rule.skipAR && isAR) continue
        if (!rule.re.test(line)) continue
        if (rule.allow?.(line)) continue
        failures.push(`${rel}:${index + 1}  [${rule.id}] ${rule.why}`)
      }
    })
}

// ── Token sync ──────────────────────────────────────────────────────────────
function cssBlockVars(css, selector) {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) return {}
  const body = css.slice(start, css.indexOf('}', start))
  const vars = {}
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[match[1]] = match[2].trim()
  return vars
}

const css = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8')
const cssTokens = cssBlockVars(css, ':root')

if (!fs.existsSync(DOC)) {
  failures.push('DESIGN SYSTEM COLLECTION.html is missing from the repository root.')
} else {
  const html = fs.readFileSync(DOC, 'utf8')
  const block = html.match(/<script type="application\/json" id="tokens">([\s\S]*?)<\/script>/)
  if (!block) {
    failures.push('DESIGN SYSTEM COLLECTION.html has no <script type="application/json" id="tokens"> block.')
  } else {
    const docTokens = JSON.parse(block[1]).root ?? {}
    for (const [name, value] of Object.entries(cssTokens)) {
      if (!(name in docTokens)) failures.push(`Token ${name} is in globals.css but not in the design system doc.`)
      else if (docTokens[name].toLowerCase() !== value.toLowerCase())
        failures.push(`Token ${name} is ${value} in globals.css but ${docTokens[name]} in the design system doc.`)
    }
    for (const name of Object.keys(docTokens)) {
      if (!(name in cssTokens)) failures.push(`Token ${name} is in the design system doc but not in globals.css.`)
    }
  }
}

if (failures.length) {
  console.error(`Design rules: ${failures.length} problem(s)\n`)
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}
console.log(`PASS: design rules hold and ${Object.keys(cssTokens).length} tokens match DESIGN SYSTEM COLLECTION.html`)
