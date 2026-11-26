import { Injectable } from '@nestjs/common';
import { LedgerEntrySide } from '../database/entities.js';

export interface LedgerDraftEntry {
  accountId: string;
  accountCurrency: string;
  side: LedgerEntrySide;
  amountMinor: string;
}

export interface LedgerDraft {
  currency: string;
  idempotencyKey: string;
  entries: LedgerDraftEntry[];
  reversalOf?: {
    status: 'draft' | 'posted';
    currency: string;
    entries: LedgerDraftEntry[];
  };
}

export class LedgerIntegrityError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'LedgerIntegrityError';
  }
}

const POSTGRES_BIGINT_MAX = 9_223_372_036_854_775_807n;

@Injectable()
export class LedgerIntegrityService {
  validateDraft(draft: LedgerDraft): void {
    if (!draft.idempotencyKey.trim() || draft.idempotencyKey.length > 120) {
      throw new LedgerIntegrityError('INVALID_IDEMPOTENCY_KEY', 'A bounded idempotency key is required.');
    }
    if (!/^[A-Z]{3}$/.test(draft.currency)) {
      throw new LedgerIntegrityError('INVALID_CURRENCY', 'Currency must be an uppercase three-letter code.');
    }
    if (draft.entries.length < 2) {
      throw new LedgerIntegrityError('TOO_FEW_ENTRIES', 'A posted ledger transaction requires at least two entries.');
    }

    let debits = 0n;
    let credits = 0n;
    for (const entry of draft.entries) {
      if (entry.accountCurrency !== draft.currency) {
        throw new LedgerIntegrityError('CURRENCY_MISMATCH', 'Every account must use the transaction currency.');
      }
      if (!/^[1-9][0-9]*$/.test(entry.amountMinor)) {
        throw new LedgerIntegrityError('INVALID_AMOUNT', 'Amounts must be positive integer minor units.');
      }
      const amount = BigInt(entry.amountMinor);
      if (amount > POSTGRES_BIGINT_MAX) {
        throw new LedgerIntegrityError('AMOUNT_OVERFLOW', 'An amount exceeds the PostgreSQL BIGINT range.');
      }
      if (entry.side === LedgerEntrySide.Debit) debits += amount;
      else if (entry.side === LedgerEntrySide.Credit) credits += amount;
      else throw new LedgerIntegrityError('INVALID_SIDE', 'Entry side must be debit or credit.');
    }
    if (debits !== credits) {
      throw new LedgerIntegrityError('UNBALANCED', 'The total debits and credits must match exactly.');
    }

    if (draft.reversalOf) this.validateReversal(draft);
  }

  private validateReversal(draft: LedgerDraft): void {
    const original = draft.reversalOf;
    if (!original || original.status !== 'posted' || original.currency !== draft.currency) {
      throw new LedgerIntegrityError('INVALID_REVERSAL_TARGET', 'A reversal must reference a posted transaction in the same currency.');
    }

    const aggregate = (entries: LedgerDraftEntry[], reverseSide: boolean): Map<string, { debit: bigint; credit: bigint }> => {
      const totals = new Map<string, { debit: bigint; credit: bigint }>();
      for (const entry of entries) {
        const current = totals.get(entry.accountId) ?? { debit: 0n, credit: 0n };
        const key = reverseSide
          ? entry.side === LedgerEntrySide.Debit ? 'credit' : 'debit'
          : entry.side;
        current[key] += BigInt(entry.amountMinor);
        totals.set(entry.accountId, current);
      }
      return totals;
    };
    const expected = aggregate(original.entries, true);
    const actual = aggregate(draft.entries, false);
    const accountIds = new Set([...expected.keys(), ...actual.keys()]);
    for (const accountId of accountIds) {
      const expectedTotals = expected.get(accountId) ?? { debit: 0n, credit: 0n };
      const actualTotals = actual.get(accountId) ?? { debit: 0n, credit: 0n };
      if (expectedTotals.debit !== actualTotals.debit || expectedTotals.credit !== actualTotals.credit) {
        throw new LedgerIntegrityError('REVERSAL_MISMATCH', 'Reversal entries must negate the original by account and side.');
      }
    }
  }
}
