import type { FastifyInstance } from 'fastify';
import { APP_NAME, type ApiSuccess } from '@graphforge/shared';

export interface HealthStatus {
  service: string;
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async (): Promise<ApiSuccess<HealthStatus>> => {
    return {
      success: true,
      data: {
        service: APP_NAME,
        status: 'ok',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  });
}
