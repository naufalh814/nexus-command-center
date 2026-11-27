import type express from 'express';
import { requireAuth } from './auth.ts';
import { registerAiRoutes } from './routes/ai.routes.ts';
import { pollAutoClip, registerFileRoutes, registerPublicFileRoutes } from './routes/files.routes.ts';
import { registerNodeRoutes, registerPublicNodeRoutes } from './routes/nodes.routes.ts';
import { registerPublicAuthRoutes, registerSystemRoutes } from './routes/system.routes.ts';
import { registerTelemetryRoutes } from './routes/telemetry.routes.ts';
import { registerTerminalRoutes, runDueScheduledJobs } from './routes/terminal.routes.ts';

export function registerApiRoutes(app: express.Express): void {
  // Background intervals for auto-clip and recurring scheduled jobs
  setInterval(() => {
    void pollAutoClip();
  }, 5000);

  setInterval(() => {
    runDueScheduledJobs();
  }, 30_000);

  // Public routes (health check, auth login/setup/pairing, ticketed media stream)
  registerPublicNodeRoutes(app);
  registerPublicAuthRoutes(app);
  registerPublicFileRoutes(app);

  // Enforce Bearer session authentication for all remaining /api routes
  app.use('/api', requireAuth);

  // Protected modular route groups
  registerNodeRoutes(app);
  registerTelemetryRoutes(app);
  registerFileRoutes(app);
  registerTerminalRoutes(app);
  registerAiRoutes(app);
  registerSystemRoutes(app);
}
