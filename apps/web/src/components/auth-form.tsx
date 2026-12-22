'use client';

import { Credentials, LIMITS } from '@app/shared';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';

const COPY = {
  login: { title: 'Log in', submit: 'Log in', other: '/signup', otherText: 'Create an account' },
  signup: { title: 'Create your account', submit: 'Sign up', other: '/login', otherText: 'I already have an account' },
};

type Errors = { email?: string; password?: string; form?: string };

function validate(input: { email: string; password: string }, mode: 'login' | 'signup'): Errors {
  const parsed = Credentials.safeParse(input);
  if (parsed.success) return {};
  const errors: Errors = {};
  for (const issue of parsed.error.issues) {
    if (issue.path[0] === 'email') errors.email = 'Enter a valid email address.';
    // Old or unusual passwords are the server's call at login; only sign-up enforces the rule here.
    if (issue.path[0] === 'password' && mode === 'signup') {
      errors.password = `Use at least ${LIMITS.minPasswordChars} characters.`;
    }
  }
  if (!input.password) errors.password = 'Enter your password.';
  return errors;
}

export function AuthForm({ mode, expired = false }: { mode: 'login' | 'signup'; expired?: boolean }) {
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  // Until the script runs, a submit would be a native one; keep the button off.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const copy = COPY[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = { email: String(data.get('email')), password: String(data.get('password')) };
    const found = validate(input, mode);
    setErrors(found);
    if (found.email || found.password) return;
    setBusy(true);
    try {
      await api[mode](input);
      // A full load, so nothing from a previous session stays in memory.
      window.location.assign('/');
    } catch (error) {
      setErrors({ form: messageOf(error) });
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-5 py-10">
      <div>
        <p className="font-serif text-sm text-muted">Chat with your documents</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">{copy.title}</h1>
      </div>
      {expired && (
        <p role="status" className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">
          Your session ended. Log in again to continue.
        </p>
      )}
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Field name="email" label="Email" type="email" autoComplete="username" error={errors.email} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          hint={mode === 'signup' ? `At least ${LIMITS.minPasswordChars} characters.` : undefined}
          error={errors.password}
        />
        {errors.form && (
          <p role="alert" className="text-sm text-danger">
            {errors.form}
          </p>
        )}
        <button type="submit" className="btn btn-primary min-h-11" disabled={!ready || busy}>
          {busy ? 'Please wait…' : copy.submit}
        </button>
      </form>
      <Link href={copy.other} className="text-sm text-accent underline underline-offset-4">
        {copy.otherText}
      </Link>
      <p className="border-t border-line pt-4 text-sm text-muted">
        Your documents are visible only to you. Relevant passages are sent to the AI provider to write
        answers.
      </p>
    </main>
  );
}

type FieldProps = {
  name: string;
  label: string;
  type: string;
  autoComplete: string;
  hint?: string | undefined;
  error?: string | undefined;
};

function Field({ name, label, hint, error, ...input }: FieldProps) {
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        required
        className="field"
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${name}-note` : undefined}
        {...input}
      />
      {note && (
        <p id={`${name}-note`} className={`text-sm ${error ? 'text-danger' : 'text-muted'}`}>
          {note}
        </p>
      )}
    </div>
  );
}
