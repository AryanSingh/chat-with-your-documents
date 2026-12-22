import { z } from 'zod';
import type { Config } from '../config.js';

export type Task = 'rewrite' | 'answer' | 'check';
export type ModelRequest<T> = { task: Task; system: string; user: string; schema: z.ZodType<T> };
export interface ChatModel {
  complete<T>(request: ModelRequest<T>): Promise<T>;
}

export class ModelUnavailable extends Error {
  override name = 'ModelUnavailable';
}

const Completion = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1),
});

/** Works with any server that speaks the OpenAI chat-completions format. */
export function openAiCompatible(config: NonNullable<Config['llm']>): ChatModel {
  // Not every server supports strict schemas. We switch to plain JSON mode for good only once it
  // has worked where a schema was refused: a 400 can also mean that this one request was bad.
  let schemasRefused = false;

  async function send(request: ModelRequest<unknown>, correction?: string, plainJson = schemasRefused): Promise<string> {
    const responseFormat = !plainJson
      ? { type: 'json_schema', json_schema: { name: request.task, strict: true, schema: z.toJSONSchema(request.schema) } }
      : { type: 'json_object' };
    const body = JSON.stringify({
      model: config.model,
      response_format: responseFormat,
      ...(config.reasoningEffort && { reasoning_effort: config.reasoningEffort }),
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: correction ? `${request.user}\n\n${correction}` : request.user },
      ],
    });
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(config.apiKey && { authorization: `Bearer ${config.apiKey}` }) },
        body,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (response.ok) {
        schemasRefused = plainJson;
        return Completion.parse(await response.json()).choices[0]!.message.content ?? '';
      }
      await response.body?.cancel();
      if (response.status === 400 && !plainJson) return send(request, correction, true);
      if (attempt < 2 && (response.status === 429 || response.status >= 500)) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
        continue;
      }
      // Log the status only: error bodies can echo the prompt.
      console.error(`model request failed: ${request.task} ${response.status}`);
      throw new ModelUnavailable(`status ${response.status}`);
    }
  }

  return {
    async complete<T>(request: ModelRequest<T>): Promise<T> {
      try {
        const first = parse(await send(request), request.schema);
        if (first.success) return first.data;
        const second = parse(await send(request, 'Reply again with only the JSON object in the requested format.'), request.schema);
        if (second.success) return second.data;
      } catch (error) {
        if (error instanceof ModelUnavailable) throw error;
        console.error(`model request failed: ${request.task} ${error instanceof Error ? error.name : 'unknown'}`);
      }
      throw new ModelUnavailable('no usable reply');
    },
  };
}

function parse<T>(raw: string, schema: z.ZodType<T>) {
  const json = raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  try {
    return schema.safeParse(JSON.parse(json));
  } catch {
    return { success: false as const };
  }
}
