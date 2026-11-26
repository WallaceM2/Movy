import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

export interface IdempotentJobResult<T> {
  duplicate: boolean;
  result?: T;
}

@Injectable()
export class JobIdempotencyService {
  constructor(private readonly dataSource: DataSource) {}

  async run<T>(
    idempotencyKey: string,
    consumerName: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<IdempotentJobResult<T>> {
    return this.dataSource.transaction(async (manager) => {
      const inserted = await manager.query(
        `INSERT INTO processed_queue_jobs (idempotency_key, consumer_name)
         VALUES ($1, $2)
         ON CONFLICT (idempotency_key, consumer_name) DO NOTHING
         RETURNING idempotency_key`,
        [idempotencyKey, consumerName],
      ) as Array<{ idempotency_key: string }>;
      if (inserted.length === 0) return { duplicate: true };
      const result = await work(manager);
      return { duplicate: false, result };
    });
  }
}
