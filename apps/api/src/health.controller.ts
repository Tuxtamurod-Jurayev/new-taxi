import { Controller, Get, Inject } from '@nestjs/common';
import { DatabaseService } from './database/database.service';

@Controller('api/health')
export class HealthController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  @Get()
  check() {
    let dbOk = false;
    try {
      const row = this.database.db.prepare('SELECT 1 as ok').get() as { ok: number };
      dbOk = row?.ok === 1;
    } catch {
      dbOk = false;
    }
    return {
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk ? 'connected' : 'error',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
