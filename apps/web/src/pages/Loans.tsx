import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCanWrite } from '../App.tsx';
import { api } from '../api.ts';

const day = (iso: string) => new Date(iso).toLocaleDateString();

export function Loans() {
  const [all, setAll] = useState(false);
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const loans = useQuery({ queryKey: ['loans', all], queryFn: () => api.loans(all) });
  const giveBack = useMutation({
    mutationFn: api.returnLoan,
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <h2>Loans</h2>
      <label className="row">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include returned
      </label>
      {giveBack.error && <p className="error">{giveBack.error.message}</p>}
      {loans.data?.length === 0 && <p>Nothing is lent out.</p>}
      <table>
        <tbody>
          {loans.data?.map((loan) => (
            <tr
              key={loan.id}
              className={!loan.returnedAt && loan.dueAt && loan.dueAt < today ? 'overdue' : ''}
            >
              <td>
                <Link to={`/books/${loan.bookId}`}>{loan.title}</Link>
              </td>
              <td>{loan.borrower}</td>
              <td>since {day(loan.loanedAt)}</td>
              <td>{loan.dueAt && `due ${day(loan.dueAt)}`}</td>
              <td>
                {loan.returnedAt
                  ? `returned ${day(loan.returnedAt)}`
                  : canWrite && (
                      <button type="button" onClick={() => giveBack.mutate(loan.id)}>
                        Return
                      </button>
                    )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
