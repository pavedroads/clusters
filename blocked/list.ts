// The list of blocked images, as `security-guardrails/blocked.yaml` writes it: "- sha256:<64 letters> # R-1093".

/** The 64 letters of each image, and the run record that says why. */
export type Lines = Record<string, string>

/** One line that nobody can read makes the whole list unreadable: whoever blocks an image has to hear that it did not work. */
export function read(text: string): Lines {
  if (!text.trim()) throw new Error('the file is empty')
  const lines: Lines = {}
  for (const [at, line] of text.split('\n').entries()) {
    if (/^\s*(#.*|\[\])?\s*$/.test(line)) continue
    const found = /^- *["']?sha256:([0-9a-f]{64})["']? *(?:#(.*))?$/.exec(line.trimEnd())
    if (!found) throw new Error(`line ${at + 1} names no image`)
    lines[found[1]!] = /\bR-\d+\b/.exec(found[2] ?? '')?.[0] ?? ''
  }
  return lines
}
