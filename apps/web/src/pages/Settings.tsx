import type { Role } from '@books/shared';
import { ROLES } from '@books/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useCanWrite, useUser } from '../App.tsx';
import { api } from '../api.ts';

const submitted = (run: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  run(new FormData(event.currentTarget));
  event.currentTarget.reset();
};

export function Settings() {
  const user = useUser();
  return (
    <div className="narrow">
      <Transfer />
      <Tokens />
      {user.role === 'admin' && <Users />}
    </div>
  );
}

function Transfer() {
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: async (file: File) => api.importCsv(await file.text()),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <section className="card">
      <h3>Import and export</h3>
      <a className="button" href="/api/export.csv" download>
        Download CSV
      </a>
      {canWrite && (
        <label>
          Import CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {upload.data && <p>Imported {upload.data.imported} book(s).</p>}
      {upload.data?.errors.map((e) => (
        <p key={e.line} className="error">
          Line {e.line}: {e.message}
        </p>
      ))}
      {upload.error && <p className="error">{upload.error.message}</p>}
    </section>
  );
}

function Tokens() {
  const queryClient = useQueryClient();
  const tokens = useQuery({ queryKey: ['tokens'], queryFn: api.tokens });
  const [secret, setSecret] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tokens'] });
  const create = useMutation({
    mutationFn: api.createToken,
    onSuccess: ({ token }) => {
      setSecret(token);
      return refresh();
    },
  });
  const revoke = useMutation({ mutationFn: api.deleteToken, onSuccess: refresh });
  return (
    <section className="card">
      <h3>API tokens</h3>
      <p>
        For the CLI and your own scripts. API reference:{' '}
        <a href="/api/docs" target="_blank" rel="noreferrer">
          /api/docs
        </a>
      </p>
      {secret && (
        <p className="warn">
          Copy now, it is shown only once: <code>{secret}</code>
        </p>
      )}
      <ul>
        {tokens.data?.map((t) => (
          <li key={t.id}>
            {t.name}{' '}
            <button type="button" className="quiet" onClick={() => revoke.mutate(t.id)}>
              Revoke
            </button>
          </li>
        ))}
      </ul>
      <form className="row" onSubmit={submitted((f) => create.mutate(String(f.get('name'))))}>
        <input name="name" placeholder="Token name" aria-label="Token name" required />
        <button type="submit">Create</button>
      </form>
    </section>
  );
}

function Users() {
  const queryClient = useQueryClient();
  const me = useUser();
  const users = useQuery({ queryKey: ['users'], queryFn: api.users });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] });
  const create = useMutation({
    mutationFn: (f: FormData) =>
      api.createUser(String(f.get('username')), String(f.get('password')), f.get('role') as Role),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: api.deleteUser, onSuccess: refresh });
  const error = create.error ?? remove.error;
  return (
    <section className="card">
      <h3>Household members</h3>
      {error && <p className="error">{error.message}</p>}
      <ul>
        {users.data?.map((u) => (
          <li key={u.id}>
            {u.username} ({u.role}){' '}
            {u.id !== me.id && (
              <button
                type="button"
                className="quiet"
                onClick={() => confirm(`Remove ${u.username}?`) && remove.mutate(u.id)}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={submitted((f) => create.mutate(f))}>
        <input name="username" placeholder="Username" aria-label="Username" required minLength={2} />
        <input
          name="password"
          type="password"
          placeholder="Password (8+ characters)"
          aria-label="Password"
          autoComplete="new-password"
          required
          minLength={8}
        />
        <select name="role" aria-label="Role" defaultValue="member">
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <button type="submit">Add member</button>
      </form>
    </section>
  );
}
