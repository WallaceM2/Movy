import { LedgerEntrySide as Side } from '../database/entities.js';
import { LedgerDraft, LedgerIntegrityError, LedgerIntegrityService } from './ledger-integrity.service.js';

describe('LedgerIntegrityService', () => {
  const service = new LedgerIntegrityService();
  const balanced: LedgerDraft = {
    currency: 'BRL',
    idempotencyKey: 'test-ledger-entry-1',
    entries: [
      { accountId: 'cash', accountCurrency: 'BRL', side: Side.Debit, amountMinor: '1250' },
      { accountId: 'clearing', accountCurrency: 'BRL', side: Side.Credit, amountMinor: '1250' },
    ],
  };

  it('accepts balanced entries in integer minor units', () => {
    expect(() => service.validateDraft(balanced)).not.toThrow();
  });

  it('rejects unbalanced, mixed-currency, fractional, and overflowing entries', () => {
    expect(() => service.validateDraft({
      ...balanced,
      entries: [balanced.entries[0]!, { ...balanced.entries[1]!, amountMinor: '1249' }],
    })).toThrow(LedgerIntegrityError);
    expect(() => service.validateDraft({
      ...balanced,
      entries: [balanced.entries[0]!, { ...balanced.entries[1]!, accountCurrency: 'USD' }],
    })).toThrow(/transaction currency/);
    expect(() => service.validateDraft({
      ...balanced,
      entries: [balanced.entries[0]!, { ...balanced.entries[1]!, amountMinor: '1.25' }],
    })).toThrow(/positive integer/);
    expect(() => service.validateDraft({
      ...balanced,
      entries: [balanced.entries[0]!, { ...balanced.entries[1]!, amountMinor: '9223372036854775808' }],
    })).toThrow(/BIGINT/);
  });

  it('accepts a reversal only when it negates each original account side', () => {
    const reversal: LedgerDraft = {
      ...balanced,
      idempotencyKey: 'test-ledger-reversal-1',
      reversalOf: { status: 'posted', currency: 'BRL', entries: balanced.entries },
      entries: [
        { accountId: 'cash', accountCurrency: 'BRL', side: Side.Credit, amountMinor: '1250' },
        { accountId: 'clearing', accountCurrency: 'BRL', side: Side.Debit, amountMinor: '1250' },
      ],
    };
    expect(() => service.validateDraft(reversal)).not.toThrow();
    expect(() => service.validateDraft({
      ...reversal,
      entries: [
        { accountId: 'cash', accountCurrency: 'BRL', side: Side.Debit, amountMinor: '1250' },
        { accountId: 'clearing', accountCurrency: 'BRL', side: Side.Credit, amountMinor: '1250' },
      ],
    })).toThrow(/negate the original/);
  });
});
