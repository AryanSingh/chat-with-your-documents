import type { ChatModel, ModelRequest, Task } from '../../src/answer/llm.js';
import { ModelUnavailable } from '../../src/answer/llm.js';

type ScriptedClaim = { text: string; quote: string | ((prompt: string) => string); source?: string };

/** Stands in for the language model: replies as scripted and records every word it was sent. */
export class ScriptedModel implements ChatModel {
  claims: ScriptedClaim[] = [];
  rejected = new Set<string>();
  checkFails = false;
  whileAnswering: (() => Promise<void>) | null = null;
  sent: { task: Task; system: string; user: string }[] = [];

  get everythingSent(): string {
    return this.sent.map((r) => `${r.system}\n${r.user}`).join('\n');
  }

  async complete<T>(request: ModelRequest<T>): Promise<T> {
    this.sent.push({ task: request.task, system: request.system, user: request.user });
    return request.schema.parse(await this.reply(request.task, request.user));
  }

  private async reply(task: Task, prompt: string): Promise<unknown> {
    if (task === 'rewrite') return { question: /Latest question: (.*)$/s.exec(prompt)?.[1] ?? '' };
    if (task === 'check') {
      if (this.checkFails) throw new ModelUnavailable('scripted failure');
      const statements = [...prompt.matchAll(/^Item (C\d+)\nStatement: (.*)$/gm)];
      return { results: statements.map(([, id, text]) => ({ id, supported: !this.rejected.has(text!), relevant: true })) };
    }
    const hook = this.whileAnswering;
    this.whileAnswering = null;
    await hook?.();
    return {
      claims: this.claims.map((c) => {
        const quote = typeof c.quote === 'function' ? c.quote(prompt) : c.quote;
        return { text: c.text, evidence: [{ source: c.source ?? labelOf(prompt, quote), quote }] };
      }),
    };
  }
}

/** Names the source holding the quote, or S1 so that an invented quote still points somewhere real. */
function labelOf(prompt: string, quote: string): string {
  for (const [, label, body] of prompt.matchAll(/<source-\w+ label="(S\d+)"[^>]*>\n(.*?)\n<\/source-/gs)) {
    if (body!.includes(quote)) return label!;
  }
  return 'S1';
}
