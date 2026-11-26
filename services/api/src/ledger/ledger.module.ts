import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LedgerAccountEntity, LedgerEntryEntity, LedgerTransactionEntity } from '../database/entities.js';
import { LedgerIntegrityService } from './ledger-integrity.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([LedgerAccountEntity, LedgerTransactionEntity, LedgerEntryEntity])],
  providers: [LedgerIntegrityService],
  exports: [LedgerIntegrityService],
})
export class LedgerModule {}
