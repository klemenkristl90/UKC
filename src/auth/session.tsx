// Current user and what they may do. Demo: sign-in is simulated (no passwords, no server);
// the signed-in person id is kept in the browser. A real backend replaces signInAs/signOut only.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Person, Role, UserAccount } from '@/domain/types';
import { can as canDo, type Permission, type Subject, type Target } from '@/domain/permissions';
import { useTable } from '@/data/db';
import { ADMIN_PERSON_ID } from '@/data/seed';

interface Session {
  account: UserAccount | null;
  person: Person | null;
  hasRole: (...roles: Role[]) => boolean;
  /** Admin-like roles that see everyone's data. */
  isAdmin: boolean;
  /** Signs in the person with this id (must have an active account); null signs out. */
  signInAs: (personId: string | null) => void;
  signOut: () => void;
  /** Permission subject for src/domain/permissions.ts helpers; null when signed out. */
  subject: Subject | null;
  /** Role matrix check, see can() in src/domain/permissions.ts. Pass a target before showing someone's data. */
  can: (permission: Permission, target?: Target) => boolean;
}
const Ctx = createContext<Session | null>(null);
const KEY = 'ukc-urnik-session';
/** Stored after sign-out, so a reload does not fall back to the default demo admin. */
const SIGNED_OUT = '-';

function initialPersonId(): string | null {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === SIGNED_OUT) return null;
    return stored ?? ADMIN_PERSON_ID;
  } catch { return ADMIN_PERSON_ID; }
}

/**
 * `fixedPersonId` is for the two separate builds: the session starts as that person, is never read from or written
 * to storage, and `lock` additionally turns signInAs/signOut into no-ops (the employee build cannot become anyone else).
 */
export function SessionProvider({ children, fixedPersonId, lock = false }: { children: ReactNode; fixedPersonId?: string; lock?: boolean }) {
  const accounts = useTable('accounts');
  const persons = useTable('persons');
  // Demo default: signed in as the admin, so the preview works without signing in.
  const [personId, setPersonId] = useState<string | null>(() => fixedPersonId ?? initialPersonId());
  const value = useMemo<Session>(() => {
    const account = accounts.find((a) => a.personId === personId && a.status === 'active') ?? null;
    const person = account ? persons.find((p) => p.id === account.personId) ?? null : null;
    const hasRole = (...roles: Role[]) => !!account && roles.some((r) => account.roles.includes(r));
    const subject: Subject | null = account ? { personId: account.personId, roles: account.roles, editorOf: account.editorOf } : null;
    const signInAs = (id: string | null) => {
      if (lock) return;
      setPersonId(id);
      if (fixedPersonId) return;
      try { localStorage.setItem(KEY, id ?? SIGNED_OUT); } catch { /* storage unavailable: session lives in memory */ }
    };
    return {
      account, person, hasRole, isAdmin: hasRole('superadmin'), signInAs,
      signOut: () => signInAs(null),
      subject,
      can: (permission, target) => canDo(subject, permission, target),
    };
  }, [accounts, persons, personId, fixedPersonId, lock]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
