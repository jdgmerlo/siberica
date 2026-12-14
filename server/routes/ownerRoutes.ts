import express from 'express';
import { defaultServerContainer } from '../container.ts';
import type { OwnerRouterDeps } from '../ports/index.ts';
import { registerOwnerAuthRoutes } from './owner/ownerAuthRoutes.ts';
import { registerOwnerBillingRoutes } from './owner/ownerBillingRoutes.ts';
import { registerOwnerSettingsMaintenanceRoutes } from './owner/ownerSettingsMaintenanceRoutes.ts';
import { registerOwnerTenantsRoutes } from './owner/ownerTenantsRoutes.ts';

export function createOwnerRouter(
  deps: OwnerRouterDeps = defaultServerContainer.ownerRouterDeps,
): express.Router {
  const router = express.Router();

  registerOwnerAuthRoutes(router, deps);
  registerOwnerTenantsRoutes(router, deps);
  registerOwnerBillingRoutes(router, deps);
  registerOwnerSettingsMaintenanceRoutes(router, deps);

  return router;
}
