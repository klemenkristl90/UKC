// Current user. Demo: the person is picked from a list; module A replaces this with real sign-in.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Person, Role, UserAccount } from '@/domain/types';
import { useTable } from '@/data/db';
import { ADMIN_PERSON_ID } from '@/data/seed';

interface Session {
  account: UserAccount | null;
  person: Person | null;
  hasRole: (...roles: Role[]) => boolean;
  /** Admin-like roles that see everyone's data. */
  isAdmin: boolean;
  signInAs: (personId: string | null) => void;
}
const Ctx = createContext<Session | null>(null);
const KEY = 'ukc-urnik-session';

export function SessionProvider({ children }: { children: ReactNode }) {
  const accounts = useTable('accounts');
  const persons = useTable('persons');
  const [personId, setPersonId] = useState<string | null>(() => {
    try { return localStorage.getItem(KEY) ?? ADMIN_PERSON_ID; } catch { return ADMIN_PERSON_ID; }
  });
  const value = useMemo<Session>(() => {
    const account = accounts.find((a) => a.personId === personId && a.status === 'active') ?? null;
    const person = account ? persons.find((p) => p.id === account.personId) ?? null : null;
    const hasRole = (...roles: Role[]) => !!account && roles.some((r) => account.roles.includes(r));
    return {
      account, person, hasRole, isAdmin: hasRole('superadmin'),
      signInAs: (id) => {
        setPersonId(id);
        try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch { /* ignore */ }
      },
    };
  }, [accounts, persons, personId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
