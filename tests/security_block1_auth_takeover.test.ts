import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import { memberships, tenants, users } from '../src/db/schema.ts';
import {
  authenticateGlobalOwner,
  authenticateRestaurantUser,
  createOrUpdateTenantUserPassword,
  createStaffPasswordResetCode,
  createTenantWithDefaults,
  isGlobalOwnerActive,
  redeemPasswordResetCode,
  requestPublicPasswordResetCode,
  setupInitialGlobalOwner,
} from '../src/db/repository.ts';
import { hashPassword } from '../server/authSession.ts';
import { createAdminRouter } from '../server/routes/adminRoutes.ts';
import { defaultServerContainer } from '../server/container.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_ACTOR = { uid: `sec1-owner-${RUN_ID}`, email: `sec1-owner-${RUN_ID}@restia.test` };
const ADMIN_A_EMAIL = `sec1-admin-a-${RUN_ID}@restia.test`;
const ADMIN_B_EMAIL = `sec1-admin-b-${RUN_ID}@restia.test`;
const GLOBAL_OWNER_DB_EMAIL = `sec1-global-owner-${RUN_ID}@restia.test`;
const PASS_A = 'SecretTenantA_123!';
const PASS_B = 'SecretTenantB_123!';
const PASS_OWNER = 'SecretGlobalOwner_123!';

let tenantAId = 0;
let tenantBId = 0;
let adminBActor = {
  uid: `sec1-admB-${RUN_ID}`,
  email: ADMIN_B_EMAIL,
  role: 'restaurant_admin' as const,
  tenantId: 0,
};

async function withAdminHttpServer(
  actor: { uid: string; email: string; role: 'restaurant_admin'; tenantId: number },
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  const deps = {
    ...defaultServerContainer.adminRouterDeps,
    http: {
      ...defaultServerContainer.adminRouterDeps.http,
      requireStaffActor: async () => actor,
    },
  };
  app.use(createAdminRouter(deps));

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind test server.');
  }
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Bloque 1 Security Tests: Cross-Tenant Account Takeover & Owner Validation', () => {
  const createdUserEmails = [ADMIN_A_EMAIL, ADMIN_B_EMAIL, GLOBAL_OWNER_DB_EMAIL];
  const createdTenantIds: number[] = [];

  before(async () => {
    await runAutoDatabaseMigrations();
    const provA = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Sec1 Resto A ${RUN_ID}`,
      city: 'Buenos Aires',
      plan: 'Enterprise',
      adminEmail: ADMIN_A_EMAIL,
      adminPassword: PASS_A,
    });
    const provB = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Sec1 Resto B ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Enterprise',
      adminEmail: ADMIN_B_EMAIL,
      adminPassword: PASS_B,
    });
    tenantAId = provA.tenant.id;
    tenantBId = provB.tenant.id;
    createdTenantIds.push(tenantAId, tenantBId);
    adminBActor = {
      uid: `sec1-admB-${RUN_ID}`,
      email: ADMIN_B_EMAIL,
      role: 'restaurant_admin',
      tenantId: tenantBId,
    };

    const { salt, hash } = hashPassword(PASS_OWNER);
    await db.insert(users).values({
      uid: `sec1-go-${RUN_ID}`,
      email: GLOBAL_OWNER_DB_EMAIL,
      displayName: 'Test Global Owner',
      passwordSalt: salt,
      passwordHash: hash,
      isActive: true,
      isGlobalOwner: true,
    });
  });

  after(async () => {
    if (createdTenantIds.length > 0) {
      await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
    }
    await db.delete(users).where(inArray(users.email, createdUserEmails));
    await createPool().end();
  });

  test('1.1 Blocks cross-tenant account takeover via POST /api/admin/staff and repository', async () => {
    const hijackPwd = 'AttackerTookOver_999!';

    await assert.rejects(
      () =>
        createOrUpdateTenantUserPassword(adminBActor, {
          tenantId: tenantBId,
          email: ADMIN_A_EMAIL,
          displayName: 'Hijacked Admin A',
          password: hijackPwd,
          role: 'waiter',
        }),
      /otro|plataforma|permitido/i,
    );

    await withAdminHttpServer(adminBActor, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/admin/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ADMIN_A_EMAIL,
          displayName: 'Hijacked via HTTP',
          password: hijackPwd,
          role: 'waiter',
        }),
      });
      assert.equal(res.status, 403);
    });

    // Victim's password in Tenant A MUST remain unchanged
    await assert.rejects(
      () => authenticateRestaurantUser(ADMIN_A_EMAIL, hijackPwd),
      /inválidos/i,
    );
    const validAuth = await authenticateRestaurantUser(ADMIN_A_EMAIL, PASS_A);
    assert.equal(validAuth.user.email, ADMIN_A_EMAIL);
    assert.equal(validAuth.memberships[0]?.tenantId, tenantAId);
  });

  test('1.2 Protects Global Owner account from overwrite, reset, or assignment as tenant staff', async () => {
    const hijackPwd = 'OwnerHijack_999!';

    await assert.rejects(
      () =>
        createOrUpdateTenantUserPassword(adminBActor, {
          tenantId: tenantBId,
          email: GLOBAL_OWNER_DB_EMAIL,
          password: hijackPwd,
          role: 'waiter',
        }),
      /Owner Global|plataforma|permitido/i,
    );

    await assert.rejects(
      () =>
        createTenantWithDefaults(OWNER_ACTOR, {
          name: `Rogue Owner Tenant ${RUN_ID}`,
          city: 'Rosario',
          plan: 'Starter',
          adminEmail: GLOBAL_OWNER_DB_EMAIL,
          adminPassword: hijackPwd,
        }),
      /Owner Global/i,
    );

    // Ensure Global Owner password was NOT modified and no membership was created
    const memRows = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.email, GLOBAL_OWNER_DB_EMAIL));
    assert.equal(memRows.length, 0);

    const prevEnvPass = process.env.OWNER_PASSWORD;
    const prevEnvEmail = process.env.OWNER_EMAIL;
    try {
      delete process.env.OWNER_PASSWORD;
      delete process.env.OWNER_EMAIL;
      const ownerAuth = await authenticateGlobalOwner(GLOBAL_OWNER_DB_EMAIL, PASS_OWNER);
      assert.equal(ownerAuth.email, GLOBAL_OWNER_DB_EMAIL);
    } finally {
      if (prevEnvPass !== undefined) process.env.OWNER_PASSWORD = prevEnvPass;
      else delete process.env.OWNER_PASSWORD;
      if (prevEnvEmail !== undefined) process.env.OWNER_EMAIL = prevEnvEmail;
      else delete process.env.OWNER_EMAIL;
    }
  });

  test('1.3 Enforces mandatory OWNER_EMAIL when OWNER_PASSWORD is set', async () => {
    const prevEnvPass = process.env.OWNER_PASSWORD;
    const prevEnvEmail = process.env.OWNER_EMAIL;
    try {
      process.env.OWNER_PASSWORD = 'ServerOwnerStrongPassword_123!';
      process.env.OWNER_EMAIL = '';

      await assert.rejects(
        () => authenticateGlobalOwner('attacker@evil.com', 'ServerOwnerStrongPassword_123!'),
        /OWNER_EMAIL|inválidas|incompleta/i,
      );
      assert.equal(await isGlobalOwnerActive('attacker@evil.com'), false);

      process.env.OWNER_EMAIL = 'real-owner@siberica.test';

      await assert.rejects(
        () => authenticateGlobalOwner('wrong-owner@siberica.test', 'ServerOwnerStrongPassword_123!'),
        /inválidas/i,
      );
      assert.equal(await isGlobalOwnerActive('wrong-owner@siberica.test'), false);

      const ok = await authenticateGlobalOwner(
        'REAL-OWNER@siberica.test',
        'ServerOwnerStrongPassword_123!',
      );
      assert.equal(ok.email, 'real-owner@siberica.test');
      assert.equal(await isGlobalOwnerActive('REAL-OWNER@siberica.test'), true);

      // Configured OWNER_EMAIL cannot be assigned to a restaurant either
      await assert.rejects(
        () =>
          createOrUpdateTenantUserPassword(adminBActor, {
            tenantId: tenantBId,
            email: 'real-owner@siberica.test',
            password: 'SomePassword123!',
            role: 'waiter',
          }),
        /Owner Global/i,
      );
    } finally {
      if (prevEnvPass !== undefined) process.env.OWNER_PASSWORD = prevEnvPass;
      else delete process.env.OWNER_PASSWORD;
      if (prevEnvEmail !== undefined) process.env.OWNER_EMAIL = prevEnvEmail;
      else delete process.env.OWNER_EMAIL;
    }
  });

  test('1.4 Blocks cross-tenant password reset codes & global owner setup hijack', async () => {
    // Even if Owner creates a shared multi-tenant membership for an existing user,
    // an admin of Tenant B cannot issue a staff reset code that alters global password across Tenant A
    const sharedEmail = `sec1-shared-${RUN_ID}@restia.test`;
    createdUserEmails.push(sharedEmail);
    await createOrUpdateTenantUserPassword(
      { ...OWNER_ACTOR, role: 'owner' },
      {
        tenantId: tenantAId,
        email: sharedEmail,
        password: 'SharedUserPass_123!',
        role: 'waiter',
      },
    );
    const memInB = await createOrUpdateTenantUserPassword(
      { ...OWNER_ACTOR, role: 'owner' },
      {
        tenantId: tenantBId,
        email: sharedEmail,
        password: 'SharedUserPass_123!',
        role: 'waiter',
      },
    );

    await assert.rejects(
      () =>
        createStaffPasswordResetCode(
          { uid: adminBActor.uid, email: adminBActor.email, role: 'restaurant_admin' },
          tenantBId,
          memInB.id,
        ),
      /otros restaurantes|compartido|autoservicio/i,
    );

    // Self-service password reset must never emit usable recovery for a Global Owner even if requested
    const selfRes = await requestPublicPasswordResetCode(GLOBAL_OWNER_DB_EMAIL);
    assert.equal(selfRes.ok, true);
    await assert.rejects(
      () => redeemPasswordResetCode(GLOBAL_OWNER_DB_EMAIL, 'ABCDEFGH', 'NewPass123!'),
      /inválido/i,
    );

    // Initial Global Owner setup must not promote an existing restaurant user email if no DB owner exists
    const prevEnvPass = process.env.OWNER_PASSWORD;
    try {
      delete process.env.OWNER_PASSWORD;
      // Only test if no other global owner exists besides our test one; temporarily check message when setup is blocked
      await assert.rejects(
        () => setupInitialGlobalOwner(ADMIN_A_EMAIL, 'NewOwnerPwd123!', 'Rogue'),
        /ya fue configurada|restaurante/i,
      );
    } finally {
      if (prevEnvPass !== undefined) process.env.OWNER_PASSWORD = prevEnvPass;
      else delete process.env.OWNER_PASSWORD;
    }
  });
});
