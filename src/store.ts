// Local-first storage: everything lives in this browser's localStorage.
// This is a single-user desktop version. A multi-user office version needs a server
// with encryption at rest, per-user accounts and a server-side audit log
// (see the skill's references/app-architecture.md).

import { useSyncExternalStore } from 'react';
import type {
  AuditLogEntry, ClientFile, FixationScenario, RightsItem, TaxYearRecord, Client,
} from './core/model/types';
import { refundWindow } from './core/engine/dates';
import { newId, nowStamp, todayISO } from './ui/format';

export const OFFICE_ID = 'local';
export const USER_ID = 'me';
const KEY = 'kibua-zchuyot.v1';

export interface DB {
  clients: ClientFile[];
  rights: RightsItem[];
  scenarios: FixationScenario[];
  audit: AuditLogEntry[];
}

const empty: DB = { clients: [], rights: [], scenarios: [], audit: [] };

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    const db = JSON.parse(raw) as DB;
    return { ...empty, ...db };
  } catch {
    return empty;
  }
}

let db: DB = load();
const listeners = new Set<() => void>();

function commit(next: DB) {
  db = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    alert('שמירה נכשלה: ' + (e instanceof Error ? e.message : String(e)));
  }
  listeners.forEach((l) => l());
}

export function useDB(): DB {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => db,
  );
}

export const getDB = () => db;

function audit(action: AuditLogEntry['action'], entity: string, entityId: string, clientId?: string): AuditLogEntry {
  return { id: newId('a'), officeId: OFFICE_ID, at: nowStamp(), userId: USER_ID, action, entity, entityId, clientId };
}

export const row = () => ({ officeId: OFFICE_ID, createdAt: nowStamp(), updatedAt: nowStamp() });

export function emptyTaxYear(clientId: string, year: number): TaxYearRecord {
  return {
    ...row(), id: newId('ty'), clientId, taxYear: year, incomeLines: [],
    taxCoordinationDone: null, annualReturnFiled: null, dataCompleteness: 'none',
    review: { status: 'not_started' },
  };
}

export function newClientFile(c: Pick<Client, 'firstName' | 'lastName' | 'birthDate' | 'sex' | 'maritalStatus'> & Partial<Client>): ClientFile {
  const id = newId('c');
  const client: Client = {
    ...row(), id,
    idNumberEnc: '', idNumberHash: '', idNumberLast4: '',
    isIsraeliResident: true, lifecycle: 'intake', representation: {}, consentId: newId('k'),
    ...c,
  };
  return {
    client,
    family: [],
    creditPointFacts: { clientId: id },
    employments: [],
    grants: [],
    pensionPayers: [],
    commutations: [],
    fixationCase: null,
    taxYears: refundWindow(todayISO()).map(({ year }) => emptyTaxYear(id, year)),
    nationalInsurance: {
      ...row(), id: newId('ni'), clientId: id, insuredMonthsTotal: null, insuredMonthsLast10Years: null,
      oldAgeClaim: { status: 'not_claimed' }, currentMonthlyEarnedIncome: null,
    },
  };
}

export function addClient(f: ClientFile) {
  commit({ ...db, clients: [...db.clients, f], audit: [...db.audit, audit('create', 'client', f.client.id, f.client.id)] });
}

export function updateClient(id: string, fn: (f: ClientFile) => ClientFile) {
  commit({
    ...db,
    clients: db.clients.map((f) => {
      if (f.client.id !== id) return f;
      const next = fn(f);
      return { ...next, client: { ...next.client, updatedAt: nowStamp() } };
    }),
    audit: [...db.audit, audit('update', 'client', id, id)],
  });
}

export function deleteClient(id: string) {
  commit({
    clients: db.clients.filter((f) => f.client.id !== id),
    rights: db.rights.filter((r) => r.clientId !== id),
    scenarios: db.scenarios.filter((s) => !s.fixationCaseId.startsWith(id)),
    audit: [...db.audit, audit('delete', 'client', id, id)],
  });
}

export function saveScenario(s: FixationScenario, clientId: string) {
  commit({ ...db, scenarios: [...db.scenarios, s], audit: [...db.audit, audit('create', 'scenario', s.id, clientId)] });
}

export function setRights(clientId: string, items: RightsItem[], runId: string) {
  commit({
    ...db,
    rights: [...db.rights.filter((r) => r.clientId !== clientId), ...items],
    audit: [...db.audit, audit('run_engine', 'rules', runId, clientId)],
  });
}

export function updateRightsItem(id: string, patch: Partial<RightsItem>) {
  commit({
    ...db,
    rights: db.rights.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: nowStamp() } : r)),
  });
}

export function exportJSON(): string {
  return JSON.stringify(db, null, 2);
}

export function importJSON(text: string) {
  const parsed = JSON.parse(text) as DB;
  if (!Array.isArray(parsed.clients)) throw new Error('קובץ גיבוי לא תקין');
  commit({ ...empty, ...parsed });
}
