import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { api } from '../api.ts';

export function Login() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['status'], queryFn: api.status });
  const setup = status.data?.needsSetup;
  const submit = useMutation({
    mutationFn: (form: FormData) =>
      (setup ? api.setup : api.login)(String(form.get('username')), String(form.get('password'))),
    onSuccess: () => queryClient.resetQueries(),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate(new FormData(event.currentTarget));
  };
  return (
    <form className="card login" onSubmit={onSubmit}>
      <h1>📚 Book Inventory</h1>
      <p>{setup ? 'Welcome. Create the administrator account.' : 'Sign in to your library.'}</p>
      <label>
        Username
        <input name="username" autoComplete="username" required minLength={2} />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={setup ? 'new-password' : 'current-password'}
          required
          minLength={8}
        />
      </label>
      {submit.error && (
        <p role="alert" className="error">
          {submit.error.message}
        </p>
      )}
      <button type="submit" disabled={submit.isPending}>
        {setup ? 'Create account' : 'Sign in'}
      </button>
    </form>
  );
}
