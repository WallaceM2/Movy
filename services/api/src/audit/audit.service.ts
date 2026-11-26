import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditEventEntity } from '../database/entities.js';

export interface AuditEventInput {
  actorUserId: string | null;
  eventType: string;
  resourceType: string;
  resourceId?: string | null | undefined;
  requestId?: string | null | undefined;
  source: 'api' | 'worker' | 'system';
  metadata?: Record<string, string | number | boolean | null>;
}

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditEventEntity) private readonly repository: Repository<AuditEventEntity>) {}

  async record(input: AuditEventInput, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.getRepository(AuditEventEntity) : this.repository;
    const event = repository.create({
      actorUserId: input.actorUserId,
      eventType: input.eventType,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      requestId: input.requestId ?? null,
      source: input.source,
      metadata: input.metadata ?? {},
    });
    await repository.save(event);
  }
}
