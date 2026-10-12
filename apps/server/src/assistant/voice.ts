/**
 * Deterministic clean-up of AI-sounding punctuation in model output, behind the prompt's voice
 * rules: em dashes (and spaced en dashes used as em dashes) become commas, except as empty-cell
 * placeholders in markdown tables, where they become a plain hyphen. Number ranges ("10–12") and
 * hyphenated words are left alone.
 */

/** Characters whose rewrite depends on what follows them, so streaming holds them back. */
const PENDING_TAIL = /[\s—–]*$/;

export function humanize(text: string): string {
  return (
    text
      // table placeholders: "| — |"
      .replace(/(\|[ \t]*)—(?=[ \t]*\|)/g, '$1-')
      .replace(/—(?=[ \t]*\|)/g, '-')
      // a dash that opens a line or precedes punctuation/line end just goes away
      .replace(/(^|\n)[ \t]*[—–][ \t]*/g, '$1')
      .replace(/[ \t]*—[ \t]*(?=[\n.,;:!?)]|$)/g, '')
      .replace(/[ \t]+–[ \t]*(?=[\n.,;:!?)]|$)/g, '')
      // prose: "A — B", "A—B", "A – B" -> "A, B"
      .replace(/[ \t]*—[ \t]*/g, ', ')
      .replace(/[ \t]+–[ \t]+/g, ', ')
  );
}

/**
 * Streaming version: feed model deltas in, get cleaned deltas out. A trailing run of whitespace
 * and dashes is held back until the next character decides how it reads; everything before it is
 * final, so the output is always a prefix of `humanize(all input)`.
 */
export class VoiceFilter {
  private input = '';
  private emitted = 0;

  push(chunk: string): string {
    this.input += chunk;
    const tail = PENDING_TAIL.exec(this.input);
    const stable = tail ? this.input.slice(0, tail.index) : this.input;
    return this.take(humanize(stable));
  }

  /** Releases whatever was held back (end of the stream). */
  flush(): string {
    return this.take(humanize(this.input));
  }

  private take(cleaned: string): string {
    const out = cleaned.slice(this.emitted);
    this.emitted = cleaned.length;
    return out;
  }
}
