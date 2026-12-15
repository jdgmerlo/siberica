import express from 'express';
import { defaultServerContainer } from '../container.ts';
import type { AdminRouterDeps } from '../ports/index.ts';
import { registerBrainAdminRoutes } from './admin/brainAdminRoutes.ts';
import { registerCashAndStockAdminRoutes } from './admin/cashStockAdminRoutes.ts';
import { registerGrowthAndAiAdminRoutes } from './admin/growthAiAdminRoutes.ts';
import { registerMenuAndVenueAdminRoutes } from './admin/menuAndVenueAdminRoutes.ts';
import { registerStaffAndSettingsAdminRoutes } from './admin/staffSettingsAdminRoutes.ts';

export function createAdminRouter(
  deps: AdminRouterDeps = defaultServerContainer.adminRouterDeps,
): express.Router {
  const router = express.Router();

  registerMenuAndVenueAdminRoutes(router, deps);
  registerStaffAndSettingsAdminRoutes(router, deps);
  registerCashAndStockAdminRoutes(router, deps);
  registerGrowthAndAiAdminRoutes(router, deps);
  registerBrainAdminRoutes(router, deps);

  return router;
}
