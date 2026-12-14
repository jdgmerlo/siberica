import crypto from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { hashPassword } from '../../../server/authSession.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls } from '../rls.ts';
import {
  branches,
  cashRegisters,
  categories,
  diningRooms,
  fiscalConfigs,
  ingredients,
  memberships,
  orders,
  productRecipes,
  products,
  qrSessions,
  tableRequests,
  tables,
  tenants,
  users,
} from '../schema.ts';
import { ensureDefaultSaasPlans } from './plansAndEntitlements.ts';
import { getSaasSettings } from './saasSettings.ts';
import {
  serializeSafeTenant,
  type StaffRole,
  type TenantStatus,
} from './shared.ts';

export const DEMO_SANDBOX_SLUG = 'siberica-demo-live';
export const DEMO_SANDBOX_EMAIL = 'demo-sandbox@siberica.local';

export function isDemoSandboxEmail(email: string): boolean {
  return String(email || '').trim().toLowerCase() === DEMO_SANDBOX_EMAIL;
}

export function isDemoSandboxSlug(slug: string): boolean {
  return String(slug || '').trim().toLowerCase() === DEMO_SANDBOX_SLUG;
}

export async function startOrResumeLiveDemoSession() {
  return runWithGlobalRls(createPool(), async () => {
    await ensureDefaultSaasPlans();
    const activeSettings = await getSaasSettings();
    const now = new Date();
    const oneYearOut = new Date(now.getTime() + 365 * 24 * 60 * 60_000);

    // 1. Ensure demo user exists with a strong random password (login only via 1-click sandbox endpoint)
    let [demoUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, DEMO_SANDBOX_EMAIL))
      .limit(1);

    if (!demoUser) {
      const randomPass = crypto.randomBytes(24).toString('hex');
      const { salt, hash } = hashPassword(randomPass);
      const [created] = await db
        .insert(users)
        .values({
          uid: `usr-demo-${crypto.randomUUID().slice(0, 12)}`,
          email: DEMO_SANDBOX_EMAIL,
          displayName: 'Equipo Demo Salón',
          passwordSalt: salt,
          passwordHash: hash,
          isActive: true,
          isGlobalOwner: false,
        })
        .returning();
      demoUser = created;
    } else if (!demoUser.isActive || demoUser.isGlobalOwner) {
      const [updated] = await db
        .update(users)
        .set({ isActive: true, isGlobalOwner: false })
        .where(eq(users.id, demoUser.id))
        .returning();
      if (updated) demoUser = updated;
    }

    // 2. Find or provision the live demo restaurant tenant
    let [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, DEMO_SANDBOX_SLUG))
      .limit(1);

    if (!tenant) {
      tenant = await db.transaction(async (tx) => {
        const [createdTenant] = await tx
          .insert(tenants)
          .values({
            name: 'Bistró Palermo Demo',
            slug: DEMO_SANDBOX_SLUG,
            city: 'Buenos Aires',
            currency: 'ARS',
            plan: 'Pro',
            status: 'active',
            billingCycle: 'monthly',
            subscriptionStatus: 'active',
            trialEndsAt: null,
            currentPeriodEnd: oneYearOut,
            autoRenew: false,
            billingEmail: DEMO_SANDBOX_EMAIL,
            paymentMethodLabel: 'Demo Interactivo en Vivo',
            onboardingStep: 4,
            onboardingCompleted: true,
            publicBookingEnabled: true,
            deliveryEnabled: true,
            pickupEnabled: true,
            loyaltyEnabled: true,
            appVersion: activeSettings.systemVersion || '1.0.0',
          })
          .returning();

        const [branch] = await tx
          .insert(branches)
          .values({
            tenantId: createdTenant.id,
            name: 'Casa Central Palermo',
            address: 'Honduras 4820, Palermo, CABA',
            phone: '+54 11 4832-0190',
            isActive: true,
            isOpenNow: true,
            cuisineTag: 'Parrilla & Bistró',
            discoveryBio:
              'Local de demostración en vivo de SIBERICA: probá comandas en salón, KDS de cocina, caja y carta QR.',
          })
          .returning();

        const [salonRoom] = await tx
          .insert(diningRooms)
          .values({
            tenantId: createdTenant.id,
            branchId: branch.id,
            name: 'Salón Principal',
          })
          .returning();

        const [patioRoom] = await tx
          .insert(diningRooms)
          .values({
            tenantId: createdTenant.id,
            branchId: branch.id,
            name: 'Vereda',
          })
          .returning();

        const tableSeeds: Array<{
          code: string;
          seats: number;
          roomId: number;
          status: 'available' | 'occupied' | 'attention_needed';
        }> = [
          { code: 'M-01', seats: 4, roomId: salonRoom.id, status: 'occupied' },
          { code: 'M-02', seats: 4, roomId: salonRoom.id, status: 'occupied' },
          { code: 'M-03', seats: 2, roomId: salonRoom.id, status: 'attention_needed' },
          { code: 'M-04', seats: 4, roomId: salonRoom.id, status: 'available' },
          { code: 'M-05', seats: 6, roomId: salonRoom.id, status: 'available' },
          { code: 'M-06', seats: 4, roomId: salonRoom.id, status: 'available' },
          { code: 'M-07', seats: 2, roomId: patioRoom.id, status: 'available' },
          { code: 'M-08', seats: 4, roomId: patioRoom.id, status: 'available' },
          { code: 'MOSTRADOR', seats: 1, roomId: salonRoom.id, status: 'available' },
        ];

        await tx.insert(tables).values(
          tableSeeds.map((t) => ({
            tenantId: createdTenant.id,
            branchId: branch.id,
            diningRoomId: t.roomId,
            code: t.code,
            seats: t.seats,
            qrToken: `qr-demo-${createdTenant.id}-${t.code.toLowerCase()}`,
            status: t.status,
          })),
        );

        const [catEntradas, catPlatos, catBebidas, catPostres] = await tx
          .insert(categories)
          .values([
            { tenantId: createdTenant.id, name: 'Entradas', sortOrder: 1 },
            { tenantId: createdTenant.id, name: 'Platos & Parrilla', sortOrder: 2 },
            { tenantId: createdTenant.id, name: 'Bebidas', sortOrder: 3 },
            { tenantId: createdTenant.id, name: 'Postres', sortOrder: 4 },
          ])
          .returning();

        const prodSeeds = [
          {
            categoryId: catEntradas.id,
            name: 'Empanadas Cortadas a Cuchillo (x2)',
            description: 'Carne braseada al malbec y cebolla caramelizada, al horno de barro.',
            priceCents: 780000,
            station: 'kitchen',
            prepMinutes: 10,
            isAiPromoted: true,
            stockUnits: null as number | null,
            minUnits: 0,
          },
          {
            categoryId: catEntradas.id,
            name: 'Provoleta Crocante con Chimichurri',
            description: 'Queso provolone estacionado a la chapa con tomates secos.',
            priceCents: 1150000,
            station: 'kitchen',
            prepMinutes: 12,
            isAiPromoted: false,
            stockUnits: null as number | null,
            minUnits: 0,
          },
          {
            categoryId: catPlatos.id,
            name: 'Ojo de Bife con Papas Rústicas',
            description: '380g de novillo seleccionado con manteca de hierbas.',
            priceCents: 2490000,
            station: 'kitchen',
            prepMinutes: 20,
            isAiPromoted: true,
            stockUnits: null as number | null,
            minUnits: 0,
          },
          {
            categoryId: catPlatos.id,
            name: 'Hamburguesa Smash Doble Cheddar',
            description: 'Pan brioche, doble medallón 120g, cheddar maduro y panceta.',
            priceCents: 1480000,
            station: 'kitchen',
            prepMinutes: 14,
            isAiPromoted: false,
            stockUnits: 24,
            minUnits: 6,
          },
          {
            categoryId: catPlatos.id,
            name: 'Sorrentinos de Calabaza y Salvia',
            description: 'Pasta artesanal rellena con manteca dorada y nueces tostadas.',
            priceCents: 1590000,
            station: 'kitchen',
            prepMinutes: 16,
            isAiPromoted: false,
            stockUnits: null as number | null,
            minUnits: 0,
          },
          {
            categoryId: catBebidas.id,
            name: 'Cerveza Artesanal IPA (Pinta)',
            description: 'Pinta tirada 473ml con lúpulos patagónicos.',
            priceCents: 590000,
            station: 'bar',
            prepMinutes: 3,
            isAiPromoted: true,
            stockUnits: 36,
            minUnits: 10,
          },
          {
            categoryId: catBebidas.id,
            name: 'Agua Sin Gas 500ml',
            description: 'Botella individual bien fría.',
            priceCents: 320000,
            station: 'bar',
            prepMinutes: 2,
            isAiPromoted: false,
            stockUnits: 40,
            minUnits: 12,
          },
          {
            categoryId: catBebidas.id,
            name: 'Limonada Menta y Jengibre (Jarra)',
            description: 'Recién exprimida con hielo roto.',
            priceCents: 540000,
            station: 'bar',
            prepMinutes: 4,
            isAiPromoted: false,
            stockUnits: null as number | null,
            minUnits: 0,
          },
          {
            categoryId: catPostres.id,
            name: 'Flan Casero con Dulce de Leche',
            description: 'Receta tradicional con crema batida y dulce artesanal.',
            priceCents: 680000,
            station: 'kitchen',
            prepMinutes: 5,
            isAiPromoted: false,
            stockUnits: 14,
            minUnits: 4,
          },
        ];

        for (const seed of prodSeeds) {
          const [createdProd] = await tx
            .insert(products)
            .values({
              tenantId: createdTenant.id,
              categoryId: seed.categoryId,
              name: seed.name,
              description: seed.description,
              priceCents: seed.priceCents,
              station: seed.station,
              prepMinutes: seed.prepMinutes,
              isAvailable: true,
              isAiPromoted: seed.isAiPromoted,
            })
            .returning();

          if (seed.stockUnits !== null) {
            const [ing] = await tx
              .insert(ingredients)
              .values({
                tenantId: createdTenant.id,
                name: seed.name.slice(0, 80),
                unit: 'un',
                currentStockMilli: seed.stockUnits * 1000,
                minStockMilli: seed.minUnits * 1000,
                costPerUnitCents: Math.round(seed.priceCents * 0.3),
              })
              .returning();
            await tx.insert(productRecipes).values({
              tenantId: createdTenant.id,
              productId: createdProd.id,
              ingredientId: ing.id,
              quantityMilli: 1000,
            });
          }
        }

        await tx.insert(memberships).values({
          tenantId: createdTenant.id,
          branchId: branch.id,
          email: DEMO_SANDBOX_EMAIL,
          userUid: demoUser.uid,
          role: 'restaurant_admin',
          isActive: true,
        });

        await tx.insert(fiscalConfigs).values({
          tenantId: createdTenant.id,
          legalName: 'Bistró Palermo Demo S.R.L.',
          cuit: '30-71500999-4',
          taxCondition: 'Responsable Inscripto',
          pointOfSale: '0001',
          emissionMode: 'internal',
          defaultVatRate: 21,
          allowInvoiceWithoutOpenRegister: false,
          afipEnvironment: 'homologacion',
        });

        await tx.insert(cashRegisters).values({
          tenantId: createdTenant.id,
          branchId: branch.id,
          shiftName: 'Turno Demo Noche',
          blindDrop: false,
          status: 'open',
          openedByEmail: DEMO_SANDBOX_EMAIL,
          openingAmountCents: 2500000,
          expectedCashCents: 2500000,
        });

        return createdTenant;
      });
    } else {
      // Keep demo tenant active & on Pro plan
      const needsRefresh =
        tenant.status !== 'active' ||
        tenant.subscriptionStatus !== 'active' ||
        tenant.plan !== 'Pro' ||
        !tenant.currentPeriodEnd ||
        tenant.currentPeriodEnd < now;

      if (needsRefresh) {
        const [updatedTenant] = await db
          .update(tenants)
          .set({
            status: 'active',
            subscriptionStatus: 'active',
            plan: 'Pro',
            currentPeriodEnd: oneYearOut,
          })
          .where(eq(tenants.id, tenant.id))
          .returning();
        if (updatedTenant) tenant = updatedTenant;
      }
    }

    // 3. Ensure branch, membership, open cash register, and active sample orders exist
    const [firstBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenant.id))
      .orderBy(asc(branches.id))
      .limit(1);

    let [demoMembership] = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.tenantId, tenant.id), eq(memberships.email, DEMO_SANDBOX_EMAIL)))
      .limit(1);

    if (!demoMembership) {
      const [createdMem] = await db
        .insert(memberships)
        .values({
          tenantId: tenant.id,
          branchId: firstBranch?.id ?? null,
          email: DEMO_SANDBOX_EMAIL,
          userUid: demoUser.uid,
          role: 'restaurant_admin',
          isActive: true,
        })
        .returning();
      demoMembership = createdMem;
    } else if (!demoMembership.isActive || demoMembership.role !== 'restaurant_admin') {
      const [updatedMem] = await db
        .update(memberships)
        .set({ isActive: true, role: 'restaurant_admin', userUid: demoUser.uid })
        .where(eq(memberships.id, demoMembership.id))
        .returning();
      if (updatedMem) demoMembership = updatedMem;
    }

    const [openReg] = await db
      .select({ id: cashRegisters.id })
      .from(cashRegisters)
      .where(and(eq(cashRegisters.tenantId, tenant.id), eq(cashRegisters.status, 'open')))
      .limit(1);

    if (!openReg && firstBranch) {
      await db.insert(cashRegisters).values({
        tenantId: tenant.id,
        branchId: firstBranch.id,
        shiftName: 'Turno Demo Noche',
        blindDrop: false,
        status: 'open',
        openedByEmail: DEMO_SANDBOX_EMAIL,
        openingAmountCents: 2500000,
        expectedCashCents: 2500000,
      });
    }

    const tenantTables = await db
      .select()
      .from(tables)
      .where(eq(tables.tenantId, tenant.id))
      .orderBy(asc(tables.id));

    const tableM01 = tenantTables.find((t) => t.code === 'M-01') || tenantTables[0];
    const tableM02 = tenantTables.find((t) => t.code === 'M-02') || tenantTables[1];
    const tableM03 = tenantTables.find((t) => t.code === 'M-03') || tenantTables[2];

    const activeOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, tenant.id),
          inArray(orders.status, ['Received', 'Accepted', 'InPreparation', 'Ready']),
        ),
      )
      .limit(1);

    if (activeOrders.length === 0 && tableM01 && tableM02) {
      const tenantProducts = await db
        .select()
        .from(products)
        .where(eq(products.tenantId, tenant.id))
        .orderBy(asc(products.id));

      const empanadas = tenantProducts[0];
      const ojo = tenantProducts[2] || tenantProducts[0];
      const smash = tenantProducts[3] || tenantProducts[0];
      const ipa = tenantProducts[5] || tenantProducts[0];

      if (empanadas && ojo && smash && ipa) {
        const sessionExpires = new Date(now.getTime() + 12 * 60 * 60_000);
        const [sess1] = await db
          .insert(qrSessions)
          .values({
            id: `qrs-demo-m1-${crypto.randomUUID().slice(0, 8)}`,
            token: tableM01.qrToken,
            tenantId: tenant.id,
            branchId: tableM01.branchId,
            tableId: tableM01.id,
            tableCode: tableM01.code,
            expiresAt: sessionExpires,
            isClosed: false,
            messagesJson: [],
          })
          .returning();

        const [sess2] = await db
          .insert(qrSessions)
          .values({
            id: `qrs-demo-m2-${crypto.randomUUID().slice(0, 8)}`,
            token: tableM02.qrToken,
            tenantId: tenant.id,
            branchId: tableM02.branchId,
            tableId: tableM02.id,
            tableCode: tableM02.code,
            expiresAt: sessionExpires,
            isClosed: false,
            messagesJson: [],
          })
          .returning();

        await db.insert(orders).values([
          {
            tenantId: tenant.id,
            branchId: tableM01.branchId,
            tableId: tableM01.id,
            tableCode: tableM01.code,
            qrSessionId: sess1.id,
            idempotencyKey: `demo-seed-${crypto.randomUUID()}`,
            orderChannel: 'dine_in',
            status: 'Accepted',
            paymentStatus: 'unpaid',
            itemsJson: [
              {
                id: crypto.randomUUID(),
                productId: empanadas.id,
                productName: empanadas.name,
                station: empanadas.station === 'bar' ? 'bar' : 'kitchen',
                unitPriceCents: empanadas.priceCents,
                variantName: null,
                modifiersSummary: [],
                quantity: 1,
                lineTotalCents: empanadas.priceCents,
                notes: '',
              },
              {
                id: crypto.randomUUID(),
                productId: ipa.id,
                productName: ipa.name,
                station: ipa.station === 'bar' ? 'bar' : 'kitchen',
                unitPriceCents: ipa.priceCents,
                variantName: null,
                modifiersSummary: [],
                quantity: 2,
                lineTotalCents: ipa.priceCents * 2,
                notes: 'Bien frías',
              },
            ],
            totalCents: empanadas.priceCents + ipa.priceCents * 2,
            customerNotes: 'Mesa de demostración lista para cocina y cobro.',
          },
          {
            tenantId: tenant.id,
            branchId: tableM02.branchId,
            tableId: tableM02.id,
            tableCode: tableM02.code,
            qrSessionId: sess2.id,
            idempotencyKey: `demo-seed-${crypto.randomUUID()}`,
            orderChannel: 'dine_in',
            status: 'InPreparation',
            paymentStatus: 'unpaid',
            itemsJson: [
              {
                id: crypto.randomUUID(),
                productId: ojo.id,
                productName: ojo.name,
                station: 'kitchen',
                unitPriceCents: ojo.priceCents,
                variantName: null,
                modifiersSummary: ['Punto jugoso'],
                quantity: 1,
                lineTotalCents: ojo.priceCents,
                notes: '',
              },
              {
                id: crypto.randomUUID(),
                productId: smash.id,
                productName: smash.name,
                station: 'kitchen',
                unitPriceCents: smash.priceCents,
                variantName: null,
                modifiersSummary: [],
                quantity: 1,
                lineTotalCents: smash.priceCents,
                notes: 'Sin cebolla',
              },
            ],
            totalCents: ojo.priceCents + smash.priceCents,
            customerNotes: '',
          },
        ]);

        await db
          .update(tables)
          .set({ status: 'occupied' })
          .where(inArray(tables.id, [tableM01.id, tableM02.id]));
      }
    }

    if (tableM03) {
      const pendingReq = await db
        .select({ id: tableRequests.id })
        .from(tableRequests)
        .where(and(eq(tableRequests.tenantId, tenant.id), eq(tableRequests.status, 'pending')))
        .limit(1);

      if (pendingReq.length === 0) {
        const [sess3] = await db
          .insert(qrSessions)
          .values({
            id: `qrs-demo-m3-${crypto.randomUUID().slice(0, 8)}`,
            token: tableM03.qrToken,
            tenantId: tenant.id,
            branchId: tableM03.branchId,
            tableId: tableM03.id,
            tableCode: tableM03.code,
            expiresAt: new Date(now.getTime() + 12 * 60 * 60_000),
            isClosed: false,
            messagesJson: [],
          })
          .returning();

        await db.insert(tableRequests).values({
          tenantId: tenant.id,
          branchId: tableM03.branchId,
          tableId: tableM03.id,
          tableCode: tableM03.code,
          qrSessionId: sess3.id,
          type: 'call_waiter',
          status: 'pending',
          note: '¿Nos traen la carta de postres por favor?',
        });

        await db
          .update(tables)
          .set({ status: 'attention_needed' })
          .where(eq(tables.id, tableM03.id));
      }
    }

    const demoQrTable =
      tenantTables.find((t) => t.code !== 'MOSTRADOR') || tenantTables[0] || null;

    return {
      user: {
        uid: demoUser.uid,
        email: demoUser.email,
        displayName: demoUser.displayName,
      },
      memberships: [
        {
          id: demoMembership.id,
          tenantId: tenant.id,
          branchId: demoMembership.branchId,
          role: 'restaurant_admin' as StaffRole,
          isActive: true,
          tenantName: tenant.name,
          tenantStatus: tenant.status as TenantStatus,
        },
      ],
      tenant: serializeSafeTenant(tenant),
      demoQrToken: demoQrTable?.qrToken || '',
    };
  });
}
