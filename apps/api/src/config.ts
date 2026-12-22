import { z } from 'zod';

const optional = z.string().trim().transform((v) => v || undefined).optional();

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  /** Owner connection, used only to create the schema and the restricted role. */
  DATABASE_ADMIN_URL: z.string().min(1),
  /** Password for the restricted "app" role the API runs as. */
  DATABASE_APP_PASSWORD: z.string().min(1),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  LLM_BASE_URL: optional,
  LLM_API_KEY: optional,
  LLM_MODEL: optional,
  /** Passed through when set; some reasoning models are slow without it. */
  LLM_REASONING_EFFORT: optional,
  LLM_TIMEOUT_SECONDS: z.coerce.number().positive().default(60),
});

export type Config = {
  port: number;
  adminUrl: string;
  appUrl: string;
  appPassword: string;
  cookieSecure: boolean;
  llm: { baseUrl: string; apiKey: string | undefined; model: string; reasoningEffort: string | undefined; timeoutMs: number } | null;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = Env.parse(env);
  const appUrl = new URL(e.DATABASE_ADMIN_URL);
  appUrl.username = 'app';
  appUrl.password = encodeURIComponent(e.DATABASE_APP_PASSWORD);

  const baseUrl = e.LLM_BASE_URL ?? 'https://api.openai.com/v1';
  // A local model server needs no key, but the hosted default does.
  const configured = e.LLM_MODEL && (e.LLM_API_KEY || e.LLM_BASE_URL);
  return {
    port: e.PORT,
    adminUrl: e.DATABASE_ADMIN_URL,
    appUrl: appUrl.toString(),
    appPassword: e.DATABASE_APP_PASSWORD,
    cookieSecure: e.COOKIE_SECURE,
    llm: configured && e.LLM_MODEL
      ? { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey: e.LLM_API_KEY, model: e.LLM_MODEL, reasoningEffort: e.LLM_REASONING_EFFORT, timeoutMs: e.LLM_TIMEOUT_SECONDS * 1000 }
      : null,
  };
}
