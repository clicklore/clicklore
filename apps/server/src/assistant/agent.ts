import type { AssistantMessage, AssistantToolStep } from '@clicklore/protocol/api';
import type { ChatMessage, ToolCall } from '../ai/model';
import type { AiService } from '../ai/service';
import { runTool, TOOL_DEFINITIONS, type ToolContext, type ToolRun } from '../ai/tools';
import { isBudgetExceeded } from '../ai/usage';
import { VoiceFilter } from '../ai/voice';

/**
 * The assistant's agent loop: stream each model round; when the model asks for tools, run them
 * (validated and repaired), feed the results back, and continue until it answers. The last
 * round is forced to answer without tools.
 */

export const MAX_TOOL_ROUNDS = 6;
const MAX_TOOL_CALLS = 12;
const MAX_ANSWER_TOKENS = 1500;
const EMPTY_ANSWER =
  "I couldn't put an answer together for that. Try rephrasing or narrowing the question.";
export const BUDGET_STOP =
  '_The daily AI budget ran out before I could finish this answer. It resets at midnight UTC._';

export interface AgentInput {
  ai: AiService;
  tools: ToolContext;
  messages: ChatMessage[];
  /** prompt-cache affinity (thread id) */
  affinity: string;
  signal: AbortSignal;
  onStep(step: AssistantToolStep): void;
  onDelta(text: string): void;
}

/** What the model asked for and how it went; results are left out (they hold user data). */
export interface TraceEntry {
  round: number;
  tool: string;
  args: unknown;
  repairs: string[];
  ok: boolean;
  ms: number;
  rows: number | null;
  error?: string;
}

export interface AgentResult {
  content: string;
  steps: AssistantToolStep[];
  usage: NonNullable<AssistantMessage['usage']>;
  trace: TraceEntry[];
}

export async function runAgent(input: AgentInput): Promise<AgentResult> {
  const started = performance.now();
  const messages = [...input.messages];
  const steps: AssistantToolStep[] = [];
  const trace: TraceEntry[] = [];
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0, ms: 0 };
  let answer = '';
  let toolCalls = 0;

  const emit = (text: string) => {
    if (!text) return;
    answer += text;
    input.onDelta(text);
  };

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    // The route checks the budget before the question; a question that uses it up mid-way stops
    // there instead of spending another round (every round also reserves its own budget).
    if (round > 0 && !(await input.ai.withinBudget(input.tools.projectId))) {
      emit(answer ? `\n\n${BUDGET_STOP}` : BUDGET_STOP);
      break;
    }
    const allowTools = round < MAX_TOOL_ROUNDS && toolCalls < MAX_TOOL_CALLS;
    const roundStart = answer.length;
    let roundStarted = false;
    const voice = new VoiceFilter();
    const write = (cleaned: string) => {
      if (!cleaned) return;
      // keep text from different rounds in separate paragraphs
      if (!roundStarted && answer !== '' && !answer.endsWith('\n') && !cleaned.startsWith('\n')) {
        emit('\n\n');
      }
      roundStarted = true;
      emit(cleaned);
    };
    const text = new RoundText((chunk) => write(voice.push(chunk)));
    let roundCalls: ToolCall[] = [];
    let skipped: ToolCall[] = [];
    let finishReason: string | null = null;

    let received = false;
    try {
      for await (const event of input.ai.stream(
        { projectId: input.tools.projectId, purpose: 'assistant' },
        {
          messages,
          ...(allowTools && { tools: TOOL_DEFINITIONS }),
          maxTokens: MAX_ANSWER_TOKENS,
          temperature: 0.2,
          affinity: input.affinity,
          signal: input.signal,
        },
      )) {
        received = true;
        if (event.type === 'delta') {
          text.push(event.text);
          continue;
        }
        usage.inputTokens += event.result.usage.inputTokens;
        usage.outputTokens += event.result.usage.outputTokens;
        usage.costUsd += event.costUsd ?? 0;
        roundCalls = allowTools ? event.result.toolCalls.filter((c) => c.function.name) : [];
        finishReason = event.result.finishReason;
        // Every call the model asked for needs a reply, so calls past the cap are answered with a
        // note instead of being run.
        skipped = roundCalls.slice(MAX_TOOL_CALLS - toolCalls);
        roundCalls = roundCalls.slice(0, MAX_TOOL_CALLS - toolCalls);
        if (roundCalls.length > 0) {
          messages.push({
            role: 'assistant',
            content: event.result.content || null,
            tool_calls: [...roundCalls, ...skipped],
          });
        }
      }
    } catch (error) {
      // The round's budget reservation comes before any event. When another call took the last
      // of the budget since the check above, stop the same way; a refused first round is the
      // route's error to report.
      if (round === 0 || received || !isBudgetExceeded(error)) throw error;
      emit(answer ? `\n\n${BUDGET_STOP}` : BUDGET_STOP);
      break;
    }
    // Text from a round that ends in tool calls ("I'll check error counts by page.") is narration,
    // not answer: drop what is still held back and retract what already streamed from the stored
    // answer (the client replaces its streamed text with the stored message on `done`).
    if (roundCalls.length > 0) {
      text.discardPending();
      answer = answer.slice(0, roundStart);
    } else {
      text.flush();
      write(voice.flush());
    }

    if (roundCalls.length === 0) {
      if (finishReason === 'length') emit('\n\n_(answer cut short)_');
      break;
    }

    const runs = await Promise.all(
      roundCalls.map((call) => runTool(input.tools, call.function.name, call.function.arguments)),
    );
    toolCalls += runs.length;
    runs.forEach((run, i) => {
      messages.push({ role: 'tool', tool_call_id: roundCalls[i]!.id, content: run.content });
      const step = toStep(run);
      steps.push(step);
      input.onStep(step);
      trace.push({
        round,
        tool: run.name,
        args: run.args,
        repairs: run.repairs,
        ok: run.ok,
        ms: run.ms,
        rows: run.rows,
        ...(run.error && { error: run.error }),
      });
    });
    for (const call of skipped) {
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify({
          error: 'Skipped: tool-call limit reached. Answer with what you have.',
        }),
      });
    }
  }

  if (answer.trim() === '') emit(EMPTY_ANSWER);
  usage.costUsd = Number(usage.costUsd.toFixed(6));
  usage.ms = Math.round(performance.now() - started);
  return { content: answer.trim(), steps, usage, trace };
}

function toStep(run: ToolRun): AssistantToolStep {
  return { name: run.name, label: run.label, ok: run.ok, rows: run.rows, ms: run.ms };
}

/** Text longer than this (or spanning paragraphs) is answer text, not a pre-tool note. */
const PREAMBLE_MAX = 240;

/**
 * Holds a round's opening text until it is clearly part of the answer, so the one-line notes
 * models write before calling tools never reach the user. Answer text streams live after that.
 */
export class RoundText {
  private pending = '';
  private committed = false;

  constructor(private readonly emit: (text: string) => void) {}

  push(text: string): void {
    if (this.committed) {
      this.emit(text);
      return;
    }
    this.pending += text;
    if (
      this.pending.length > PREAMBLE_MAX ||
      this.pending.includes('\n\n') ||
      this.pending.includes('|')
    ) {
      this.flush();
    }
  }

  flush(): void {
    this.committed = true;
    if (this.pending) this.emit(this.pending);
    this.pending = '';
  }

  discardPending(): void {
    this.pending = '';
  }
}
