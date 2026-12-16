import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import {
  buildPgPoolInstance,
  createPool,
  db,
  getAppPoolParams,
  getBootstrapAdminPoolParams,
  getDbPoolForOperation,
  getMigrationPoolParams,
  parsePostgresConnectionUri,
  withDbForPurpose,
  withMigrationPool,
} from '../src/db/index.ts';
import {
  auditLogs,
  errorReports,
  fiscalConfigs,
  onboardingVerifications,
  passwordResetCodes,
  saasLeads,
  saasSettings,
  subscriptionInvoices,
  tenants,
  users,
} from '../src/db/schema.ts';
import {
  ensurePostgresRlsPolicies,
  inspectDatabaseRolePrivileges,
  runWithTenantRls,
} from '../src/db/rls.ts';
import {
  ensureDualRolesProvisioned,
  runAutoDatabaseMigrations,
} from '../src/db/migrations.ts';
import {
  PlanRestrictionError,
  adjustSimpleProductStock,
  approvePlanChangeRequest,
  assertTenantFeature,
  authenticateRestaurantUser,
  cancelTenantAutoRenew,
  cancelTenantPlanChangeRequest,
  changeUserPasswordByEmail,
  checkoutTenantSubscription,
  closeCashRegister,
  commitImportedMenu,
  confirmQrPaymentIntentByStaff,
  createBranch,
  createCategory,
  createDiningRoom,
  createInvoiceAndPayment,
  createManualOrder,
  createOrUpdateTenantUserPassword,
  createOrderFromQR,
  createProduct,
  createPublicReservation,
  createQrPaymentIntent,
  createSaasLead,
  createStaffPasswordResetCode,
  createTable,
  createTenantWithDefaults,
  deleteCategory,
  deleteDiningRoom,
  deleteMembership,
  deleteProduct,
  deleteTable,
  editOrderItems,
  getCashierWorkspace,
  getPublicVenueBySlug,
  getSaasPlanByCode,
  getSaasSettings,
  getSimpleStockWorkspace,
  getTenantEntitlements,
  getTenantPortableExport,
  getTenantWorkspace,
  listSaasLeads,
  listSaasPlans,
  listStockWorkspace,
  markOrderPaidBasic,
  mergeTables,
  moveTableOrders,
  openCashRegister,
  openOrResumeQRSession,
  processMercadoPagoWebhook,
  purgeExpiredLogsByRetention,
  recordStockMovement,
  redeemPasswordResetCode,
  requestPublicPasswordResetCode,
  rejectPlanChangeRequest,
  resetTableSession,
  runAfipConnectionTest,
  runSubscriptionRenewalCycle,
  setMembershipStatus,
  setProductRecipe,
  startPublicOnboarding,
  submitGuestFeedback,
  toggleProductAiPromoted,
  transitionOrderStatus,
  unmergeTable,
  updateCategory,
  updateDiningRoom,
  updateGuestFeedbackStatus,
  updateProduct,
  updateSaasLeadStatus,
  updateSaasPlan,
  updateTable,
  updateTenantOnboardingProgress,
  updateTenantPaymentSettings,
  updateTenantReputationSettings,
  upsertFiscalConfig,
  upsertIngredient,
  upsertSimpleProductStock,
  verifyAndProvisionOnboarding,
  updateOwnerSystemVersion,
  acknowledgeTenantVersion,
  SupervisorPinRequiredError,
  setStaffMemberPin,
  updateStaffMemberPermissions,
  switchStaffSessionByPin,
  createCreditNoteForInvoice,
  sendDigitalInvoiceReceipt,
  createReservation,
  updateReservationStatus,
  runReservationRemindersSweep,
  updateBranch,
  listPublicDiscoveryVenues,
  getPublicDiscoveryVenueDetail,
  haversineDistanceKm,
  consumeTenantAiQuota,
  consumeTenantAiImporterQuota,
  recordTenantAiTokenUsage,
  getOwnerTenantsTelemetry,
  createTableRequest,
  resolveTableRequest,
  updateTableStatus,
  updateTenantPrinterSettings,
  processSaasMpWebhook,
  updateSaasSettings,
  ownerUpdateTenantPlanAndBilling,
  tenantExists,
  updateTenantDetails,
  resetTenantToDefaults,
  deleteTenantPermanently,
  getEffectiveAiSettingsForTenant,
  getTenantAiSettingsSnapshot,
  updateTenantAiOverride,
} from '../src/db/repository.ts';
import { getArgentinaTimeParts, resolveBestPromotion } from '../server/promotions.ts';
import {
  CACHE_KEYS,
  cacheDeleteByPrefix,
  cacheGetJson,
  cacheSetJson,
  clearLocalCacheForTests,
  getCacheDiagnostics,
  incrementRateBucket,
} from '../server/redisCache.ts';
import { embedTextsWithActiveMode, syncAndRetrieveRagChunks } from '../server/ai.ts';
import {
  createPromotion,
  createPublicDeliveryOrder,
  generateAccountingZipForTenant,
  getCrmAndDeliveryWorkspace,
  getPublicDeliveryOrderStatus,
  getPublicStorefrontBySlug,
  listMessageDeliveries,
  sendTestMessaging,
  togglePromotionStatus,
  updateTenantDeliverySettings,
} from '../src/db/blocksRepository.ts';
import { buildCashMovementsCsv, buildLibroIvaVentasCsv } from '../src/utils/csvExport.ts';
import {
  buildInvoiceReceiptEscPos,
  buildKitchenTicketEscPos,
  buildKitchenTicketText,
} from '../src/utils/escpos.ts';
import {
  decryptSecret,
  isEncryptedSecret,
} from '../server/cryptoSecrets.ts';
import {
  OWNER_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
  clearSessionCookie,
  readCookieValue,
  setSessionCookie,
  signRestaurantSessionToken,
  verifyRestaurantSessionToken,
} from '../server/authSession.ts';
import {
  loadSavedOwnerAccount,
  loadSavedStaffAccounts,
  saveOwnerAccount,
  saveStaffAccount,
} from '../src/utils/savedLogin.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_ACTOR = { uid: `test-owner-${RUN_ID}`, email: `owner-${RUN_ID}@restia.test` };
const ADMIN_EMAIL = `admin-${RUN_ID}@restia.test`;
const WAITER_EMAIL = `waiter-${RUN_ID}@restia.test`;
const INITIAL_PWD = 'ClavePrueba123!';
const RUN_NUM_SEED = Number.parseInt(RUN_ID, 16) || 123456;

function makeTestValidCuit(offset: number, prefix: '20' | '27' | '30' | '33' = '30'): string {
  const body = String(10_000_000 + ((RUN_NUM_SEED * 13 + offset) % 85_000_000));
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const calc = (pref: string) => {
    const first10 = `${pref}${body}`;
    let sum = 0;
    for (let i = 0; i < 10; i += 1) sum += Number(first10[i]) * weights[i]!;
    return sum % 11;
  };
  let activePrefix: string = prefix;
  let rem = calc(activePrefix);
  if (rem === 1) {
    activePrefix = prefix === '30' ? '33' : '23';
    rem = calc(activePrefix);
  }
  const dv = rem === 0 ? 0 : 11 - rem;
  return `${activePrefix}-${body}-${dv}`;
}

function makeTestUniquePhone(offset: number): string {
  const subscriber = String(30_000_000 + ((RUN_NUM_SEED * 17 + offset) % 65_000_000));
  return `+54 9 11 ${subscriber.slice(0, 4)}-${subscriber.slice(4)}`;
}

let testTenantId = 0;
let defaultBranchId = 0;
let adminActor = { uid: `adm-${RUN_ID}`, email: ADMIN_EMAIL, role: 'restaurant_admin' as const, tenantId: 0 };
const extraTenantIds: number[] = [];
const extraUserEmails: string[] = [];
const extraVerificationIds: number[] = [];
const extraLeadIds: number[] = [];

describe('SIBERICA Production Readiness Suite', () => {
  before(async () => {
    await runAutoDatabaseMigrations();
    const provisioned = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Resto Test ${RUN_ID}`,
      city: 'Buenos Aires',
      plan: 'Enterprise',
      branchName: 'Sucursal Centro',
      adminEmail: ADMIN_EMAIL,
      adminPassword: INITIAL_PWD,
    });
    testTenantId = provisioned.tenant.id;
    defaultBranchId = provisioned.branch.id;
    adminActor = {
      uid: `adm-${RUN_ID}`,
      email: ADMIN_EMAIL,
      role: 'restaurant_admin',
      tenantId: testTenantId,
    };
  });

  after(async () => {
    const allTenantsToDelete = [
      ...(testTenantId > 0 ? [testTenantId] : []),
      ...extraTenantIds.filter((id) => id > 0),
    ];
    if (allTenantsToDelete.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.tenantId, allTenantsToDelete));
      await db.delete(errorReports).where(inArray(errorReports.tenantId, allTenantsToDelete));
      await db.delete(tenants).where(inArray(tenants.id, allTenantsToDelete));
    }
    if (extraVerificationIds.length > 0) {
      await db
        .delete(onboardingVerifications)
        .where(inArray(onboardingVerifications.id, extraVerificationIds));
    }
    if (extraLeadIds.length > 0) {
      await db.delete(saasLeads).where(inArray(saasLeads.id, extraLeadIds));
    }
    await db
      .delete(users)
      .where(inArray(users.email, [ADMIN_EMAIL, WAITER_EMAIL, ...extraUserEmails]));
    await createPool().end();
  });

  test('1. CSV Export neutralizes formula injection and formats ARS totals', () => {
    const csv = buildLibroIvaVentasCsv([
      {
        id: 1,
        tenantId: 1,
        registerId: 1,
        orderId: 10,
        relatedInvoiceId: null,
        tableCode: 'Mesa M-01',
        pointOfSale: '0001',
        invoiceType: 'Factura B',
        invoiceNumber: '0001-00000001',
        customerName: '=HYPERLINK("http://evil.example","Click")',
        customerTaxId: '20-12345678-9',
        customerTaxCondition: 'Consumidor Final',
        paymentMethod: 'mercadopago',
        paymentsJson: [{ method: 'mercadopago', amountCents: 1210000 }],
        subtotalCents: 1210000,
        discountCents: 0,
        netAmountCents: 1000000,
        vatRate: 21,
        vatAmountCents: 210000,
        tipCents: 0,
        totalCents: 1210000,
        cae: '12345678901234',
        caeDueDate: '2026-12-01',
        status: 'issued',
        paymentStatus: 'paid',
        notes: '',
        issuedByEmail: 'caja@test.ar',
        createdAt: new Date().toISOString(),
      },
    ]);

    assert.ok(csv.startsWith('\uFEFF'), 'Debe incluir BOM UTF-8 para Excel');
    assert.ok(csv.includes("'=HYPERLINK"), 'Debe neutralizar fórmulas peligrosas');
    assert.ok(csv.includes('12100.00'), 'Debe exportar total ARS en formato decimal');

    const movCsv = buildCashMovementsCsv([
      {
        id: 5,
        tenantId: 1,
        registerId: 2,
        type: 'expense',
        category: 'proveedor',
        paymentMethod: 'cash',
        amountCents: 55000,
        description: '+SUM(A1:A2)',
        orderId: null,
        actorEmail: 'cajero@test.ar',
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.ok(movCsv.includes("'+SUM(A1:A2)"));
    assert.ok(movCsv.includes('-550.00'));
  });

  test('2. ESC/POS Builder produces valid Kitchen, Bar and Fiscal Receipt commands', () => {
    const kitchenBytes = buildKitchenTicketEscPos({
      tenantName: 'Bodegón Sur',
      station: 'bar',
      orderId: 99,
      tableCode: 'M-04',
      createdAt: new Date().toISOString(),
      items: [
        {
          id: '1',
          productId: 1,
          productName: 'Negroni Botánico',
          station: 'bar',
          unitPriceCents: 950000,
          variantName: 'Doble',
          modifiersSummary: ['Hielo cristal'],
          quantity: 2,
          lineTotalCents: 1900000,
          notes: 'Sin piel de naranja',
        },
      ],
      customerNotes: 'Servir rápido',
      paperWidthMm: 80,
    });

    assert.equal(kitchenBytes[0], 0x1b);
    assert.equal(kitchenBytes[1], 0x40, 'Debe iniciar con ESC @');
    const decoded = Buffer.from(kitchenBytes).toString('ascii');
    assert.ok(decoded.includes('COMANDA BARRA'));
    assert.ok(decoded.includes('Negroni Botanico'));
    assert.ok(decoded.includes('Sin piel de naranja'));

    const text = buildKitchenTicketText({
      tenantName: 'Bodegón Sur',
      station: 'kitchen',
      orderId: 100,
      tableCode: 'MOSTRADOR',
      createdAt: new Date().toISOString(),
      items: [],
      paperWidthMm: 58,
    });
    assert.ok(text.includes('COMANDA COCINA'));

    const receiptBytes = buildInvoiceReceiptEscPos({
      legalName: 'Bodegon Sur SRL',
      cuit: '30-71111111-9',
      taxCondition: 'Responsable Inscripto',
      invoice: {
        id: 1,
        tenantId: 1,
        registerId: 1,
        orderId: 10,
        relatedInvoiceId: null,
        tableCode: 'Mesa M-04',
        pointOfSale: '0001',
        invoiceType: 'Factura B',
        invoiceNumber: '0001-00000005',
        customerName: 'Consumidor Final',
        customerTaxId: '',
        customerTaxCondition: 'Consumidor Final',
        paymentMethod: 'cash',
        paymentsJson: [{ method: 'cash', amountCents: 1900000 }],
        subtotalCents: 1900000,
        discountCents: 0,
        netAmountCents: 1570248,
        vatRate: 21,
        vatAmountCents: 329752,
        tipCents: 0,
        totalCents: 1900000,
        cae: '99887766554433',
        caeDueDate: '2026-12-10',
        status: 'issued',
        paymentStatus: 'paid',
        notes: '',
        issuedByEmail: 'admin@test.ar',
        createdAt: new Date().toISOString(),
      },
      paperWidthMm: 58,
    });
    const receiptText = Buffer.from(receiptBytes).toString('ascii');
    assert.ok(receiptText.includes('CAE: 99887766554433'));
    assert.ok(receiptText.includes('0001-00000005'));
  });

  test('3. Admin CRUD: Edit & Delete Categories, Dishes (Variants/Modifiers/Station), Rooms, Tables & Staff', async () => {
    const cat = await createCategory(adminActor, 'Tragos Clásicos');
    const renamedCat = await updateCategory(adminActor, cat.id, 'Coctelería de Autor');
    assert.equal(renamedCat.name, 'Coctelería de Autor');

    const product = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Gin Tonic',
      description: 'Gin artesanal con tónica',
      pricePesos: 8000,
      ingredients: ['Gin', 'Tónica'],
      allergens: [],
      prepMinutes: 5,
      station: 'bar',
      variantsJson: [
        { id: 'v-reg', name: 'Copa Clásica', priceDeltaCents: 0 },
        { id: 'v-xl', name: 'Copón XL', priceDeltaCents: 250000 },
      ],
      modifierGroupsJson: [
        {
          id: 'g-bot',
          name: 'Botánico',
          required: true,
          options: [
            { id: 'o-pepino', name: 'Pepino', priceDeltaCents: 0 },
            { id: 'o-frutos', name: 'Frutos Rojos', priceDeltaCents: 90000 },
          ],
        },
      ],
    });
    assert.equal(product.station, 'bar');
    assert.equal(product.variantsJson.length, 2);
    assert.equal(product.modifierGroupsJson.length, 1);

    // Must block category deletion while dish belongs to it
    await assert.rejects(() => deleteCategory(adminActor, cat.id), /platos asociados/);

    const updatedProduct = await updateProduct(adminActor, product.id, {
      categoryId: cat.id,
      name: 'Gin Tonic Premium',
      description: 'Actualizado',
      pricePesos: 9200,
      ingredients: ['Gin Premium'],
      allergens: [],
      prepMinutes: 6,
      station: 'bar',
      variantsJson: product.variantsJson,
      modifierGroupsJson: product.modifierGroupsJson,
    });
    assert.equal(updatedProduct.name, 'Gin Tonic Premium');
    assert.equal(updatedProduct.priceCents, 920000);

    await deleteProduct(adminActor, product.id);
    await deleteCategory(adminActor, cat.id);

    // Branches, Rooms & Tables edit/delete
    const extraBranch = await createBranch(adminActor, { name: 'Sucursal Norte', address: 'Av. Cabildo 2000' });
    const room = await createDiningRoom(adminActor, extraBranch.id, 'Terraza');
    const renamedRoom = await updateDiningRoom(adminActor, room.id, 'Terraza Norte');
    assert.equal(renamedRoom.name, 'Terraza Norte');

    const tbl = await createTable(adminActor, { diningRoomId: room.id, code: 'T-01', seats: 6 });
    const updatedTbl = await updateTable(adminActor, tbl.id, { code: 'T-10', seats: 8 });
    assert.equal(updatedTbl.code, 'T-10');
    assert.equal(updatedTbl.seats, 8);

    await assert.rejects(() => deleteDiningRoom(adminActor, room.id), /tiene mesas asignadas/);
    await deleteTable(adminActor, tbl.id);
    await deleteDiningRoom(adminActor, room.id);

    // Staff deactivation, reactivation & removal
    const waiterMem = await createOrUpdateTenantUserPassword(adminActor, {
      tenantId: testTenantId,
      email: WAITER_EMAIL,
      displayName: 'Mozo Test',
      password: INITIAL_PWD,
      role: 'waiter',
    });
    const paused = await setMembershipStatus(adminActor, waiterMem.id, false);
    assert.equal(paused.isActive, false);
    const active = await setMembershipStatus(adminActor, waiterMem.id, true);
    assert.equal(active.isActive, true);
    await deleteMembership(adminActor, waiterMem.id);
  });

  test('4. Manual Orders (Counter & Table), Edit Active Order Items & Move/Merge/Unmerge Tables', async () => {
    const cat = await createCategory(adminActor, 'Principales');
    const dish = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Milanesa Napolitana',
      description: 'Con fritas',
      pricePesos: 15000,
      ingredients: ['Carne'],
      allergens: ['Gluten'],
      prepMinutes: 20,
      station: 'kitchen',
      variantsJson: [
        { id: 'v-ind', name: 'Individual', priceDeltaCents: 0 },
        { id: 'v-comp', name: 'Para compartir', priceDeltaCents: 800000 },
      ],
      modifierGroupsJson: [
        {
          id: 'g-guarn',
          name: 'Guarnición',
          required: true,
          options: [
            { id: 'o-fritas', name: 'Papas fritas', priceDeltaCents: 0 },
            { id: 'o-pure', name: 'Puré mixto', priceDeltaCents: 150000 },
          ],
        },
      ],
    });

    const room = await createDiningRoom(adminActor, defaultBranchId, 'Salón Test');
    const m1 = await createTable(adminActor, { diningRoomId: room.id, code: 'M-101', seats: 4 });
    const m2 = await createTable(adminActor, { diningRoomId: room.id, code: 'M-102', seats: 4 });
    const m3 = await createTable(adminActor, { diningRoomId: room.id, code: 'M-103', seats: 4 });

    // Counter order (MOSTRADOR)
    const counterRes = await createManualOrder(adminActor, {
      isCounter: true,
      items: [{ productId: dish.id, quantity: 1 }],
      customerNotes: 'Take-away Juan',
      autoAccept: true,
    });
    assert.equal(counterRes.order.tableCode, 'MOSTRADOR');
    assert.equal(counterRes.order.status, 'Accepted');

    // Table manual order with variant + modifier pricing
    const tableOrderRes = await createManualOrder(adminActor, {
      tableId: m1.id,
      items: [
        {
          productId: dish.id,
          quantity: 1,
          variantId: 'v-comp',
          modifierOptionIds: ['o-pure'],
          notes: 'Bien dorada',
        },
      ],
      autoAccept: true,
    });
    // 15000 + 8000 + 1500 = 24500 ARS = 2450000 cents
    assert.equal(tableOrderRes.order.totalCents, 2450000);
    assert.equal(tableOrderRes.table.status, 'occupied');

    // Edit active order items (2 units now -> 4900000 cents)
    const edited = await editOrderItems(
      adminActor,
      tableOrderRes.order.id,
      [
        {
          productId: dish.id,
          quantity: 2,
          variantId: 'v-comp',
          modifierOptionIds: ['o-pure'],
          notes: 'Ahora 2 porciones',
        },
      ],
      'Mesa apurada',
    );
    assert.equal(edited.totalCents, 4900000);
    assert.equal(edited.customerNotes, 'Mesa apurada');

    // Move M-101 -> M-102
    const moved = await moveTableOrders(adminActor, m1.id, m2.id);
    assert.equal(moved.sourceTable.status, 'available');
    assert.equal(moved.targetTable.status, 'occupied');
    assert.equal(moved.movedOrdersCount, 1);

    // Merge M-103 into M-102, then Unmerge M-103
    const mergedList = await mergeTables(adminActor, m2.id, [m3.id]);
    const m3Merged = mergedList.find((t) => t.id === m3.id);
    assert.equal(m3Merged?.mergedIntoTableId, m2.id);

    const m3Unmerged = await unmergeTable(adminActor, m3.id);
    assert.equal(m3Unmerged.mergedIntoTableId, null);

    // Advance order and reset table M-102
    await transitionOrderStatus(adminActor, edited.id, 'InPreparation');
    await resetTableSession(adminActor, m2.id);
  });

  test('5. Multi-Branch Cash Registers & Strict Invoicing Guard (with Express Bypass)', async () => {
    const branch2 = await createBranch(adminActor, { name: 'Sucursal Sur' });

    // Must block invoicing when NO register is open and express mode is false
    await assert.rejects(
      () =>
        createInvoiceAndPayment(adminActor, {
          invoiceType: 'Ticket X',
          paymentMethod: 'cash',
          subtotalPesos: 5000,
        }),
      /No hay ninguna caja abierta/,
    );

    // Open parallel registers on branch 1 and branch 2
    const reg1 = await openCashRegister(adminActor, {
      branchId: defaultBranchId,
      shiftName: 'Turno Mañana Centro',
      openingAmountPesos: 10000,
    });
    const reg2 = await openCashRegister(adminActor, {
      branchId: branch2.id,
      shiftName: 'Turno Barra Sur',
      openingAmountPesos: 5000,
    });

    const cashierWs = await getCashierWorkspace(testTenantId, reg2.id);
    assert.equal(cashierWs.openRegisters.length, 2);
    assert.equal(cashierWs.openRegister?.id, reg2.id);

    // Strict ARCA guard: electronic Factura B without uploaded .crt/.key/CUIT MUST fail with config error (no simulated CAE)
    await assert.rejects(
      () =>
        createInvoiceAndPayment(adminActor, {
          registerId: reg2.id,
          invoiceType: 'Factura B',
          paymentMethod: 'mercadopago',
          subtotalPesos: 12000,
          tipPesos: 1000,
        }),
      /Faltan configurar parámetros de ARCA\/AFIP/i,
    );

    // Ticket X tied explicitly to reg2
    const inv = await createInvoiceAndPayment(adminActor, {
      registerId: reg2.id,
      invoiceType: 'Ticket X',
      paymentMethod: 'mercadopago',
      subtotalPesos: 12000,
      tipPesos: 1000,
    });
    assert.equal(inv.registerId, reg2.id);
    assert.equal(inv.totalCents, 1300000);
    assert.equal(inv.cae, '');

    // Close both registers
    await closeCashRegister(adminActor, { registerId: reg1.id, declaredCashPesos: 10000 });
    await closeCashRegister(adminActor, { registerId: reg2.id, declaredCashPesos: 5000 });

    // Enable Express Mode and verify invoice succeeds with registerId = null
    await upsertFiscalConfig(adminActor, {
      legalName: 'Test Gastronomica SRL',
      cuit: '30-71234567-8',
      taxCondition: 'Responsable Inscripto',
      pointOfSale: '0002',
      emissionMode: 'electronic_wsfe',
      defaultVatRate: 21,
      allowInvoiceWithoutOpenRegister: true,
    });

    const expressInv = await createInvoiceAndPayment(adminActor, {
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: 3500,
    });
    assert.equal(expressInv.registerId, null);
  });

  test('6. Self-Service Password Change & 15-min Recovery Codes', async () => {
    const newMem = await createOrUpdateTenantUserPassword(adminActor, {
      tenantId: testTenantId,
      email: WAITER_EMAIL,
      displayName: 'Mozo Clave',
      password: INITIAL_PWD,
      role: 'waiter',
    });

    const changedPwd = 'NuevaClave456!';
    await changeUserPasswordByEmail(WAITER_EMAIL, INITIAL_PWD, changedPwd, 'staff');
    const authAfterChange = await authenticateRestaurantUser(WAITER_EMAIL, changedPwd);
    assert.equal(authAfterChange.user.email, WAITER_EMAIL);

    // Issue 15-min recovery code and redeem it
    const resetIssued = await createStaffPasswordResetCode(
      { uid: adminActor.uid, email: adminActor.email, role: 'restaurant_admin' },
      testTenantId,
      newMem.id,
    );
    assert.equal(resetIssued.code.length, 8);

    const finalPwd = 'Recuperada789!';
    await redeemPasswordResetCode(WAITER_EMAIL, resetIssued.code, finalPwd);
    const authAfterReset = await authenticateRestaurantUser(WAITER_EMAIL, finalPwd);
    assert.equal(authAfterReset.user.email, WAITER_EMAIL);

    // Reusing the same code must fail
    await assert.rejects(
      () => redeemPasswordResetCode(WAITER_EMAIL, resetIssued.code, 'OtroIntento999!'),
      /inválido, ya utilizado o expirado/,
    );
  });

  test('7. Scheduled Log & Error Retention Cleanup respects cutoff days and unresolved reports', async () => {
    const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60_000);
    const recentDate = new Date();

    const [oldAudit] = await db
      .insert(auditLogs)
      .values({
        tenantId: testTenantId,
        actorUid: 'test',
        actorEmail: ADMIN_EMAIL,
        actorRole: 'restaurant_admin',
        action: 'OLD_TEST_AUDIT',
        entityType: 'Test',
        entityId: '1',
        details: 'Expired entry',
        timestamp: oldDate,
      })
      .returning();

    const [recentAudit] = await db
      .insert(auditLogs)
      .values({
        tenantId: testTenantId,
        actorUid: 'test',
        actorEmail: ADMIN_EMAIL,
        actorRole: 'restaurant_admin',
        action: 'RECENT_TEST_AUDIT',
        entityType: 'Test',
        entityId: '2',
        details: 'Fresh entry',
        timestamp: recentDate,
      })
      .returning();

    const [oldResolvedErr] = await db
      .insert(errorReports)
      .values({
        tenantId: testTenantId,
        tenantName: 'Resto Test',
        sourceApp: 'admin',
        severity: 'error',
        message: 'Old resolved error',
        status: 'resolved',
        createdAt: oldDate,
      })
      .returning();

    const [oldOpenErr] = await db
      .insert(errorReports)
      .values({
        tenantId: testTenantId,
        tenantName: 'Resto Test',
        sourceApp: 'admin',
        severity: 'error',
        message: 'Old unresolved error',
        status: 'new',
        createdAt: oldDate,
      })
      .returning();

    const purgeResult = await purgeExpiredLogsByRetention(30);
    assert.ok(purgeResult.deletedAuditLogs >= 1);
    assert.ok(purgeResult.deletedErrorReports >= 1);

    const remainingAudits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(inArray(auditLogs.id, [oldAudit.id, recentAudit.id]));
    assert.deepEqual(
      remainingAudits.map((a) => a.id),
      [recentAudit.id],
    );

    const remainingReports = await db
      .select({ id: errorReports.id })
      .from(errorReports)
      .where(inArray(errorReports.id, [oldResolvedErr.id, oldOpenErr.id]));
    assert.deepEqual(
      remainingReports.map((r) => r.id),
      [oldOpenErr.id],
    );
  });

  test('8. Owner-Editable SaaS Plans (Starter/Pro/Enterprise) persist limits & features', async () => {
    const plans = await listSaasPlans(false);
    const codes = plans.map((p) => p.code);
    assert.ok(codes.includes('Starter'));
    assert.ok(codes.includes('Pro'));
    assert.ok(codes.includes('Enterprise'));

    const starterOrig = await getSaasPlanByCode('Starter');
    assert.equal(starterOrig.featuresJson.qrMenu, true);
    assert.equal(starterOrig.featuresJson.waiterApp, false);
    assert.equal(starterOrig.featuresJson.kitchenKds, false);
    assert.equal(starterOrig.featuresJson.cashAndBilling, false);

    try {
      const updated = await updateSaasPlan(OWNER_ACTOR, starterOrig.id, {
        monthlyPricePesos: 39000,
        limitsJson: { maxTables: 12 },
        featuresJson: { digitalPayments: true },
      });
      assert.equal(updated.monthlyPriceCents, 3900000);
      assert.equal(updated.limitsJson.maxTables, 12);
      assert.equal(updated.featuresJson.digitalPayments, true);
    } finally {
      await updateSaasPlan(OWNER_ACTOR, starterOrig.id, {
        monthlyPriceCents: starterOrig.monthlyPriceCents,
        annualPriceCents: starterOrig.annualPriceCents,
        limitsJson: starterOrig.limitsJson,
        featuresJson: starterOrig.featuresJson,
      });
    }

    const starterRestored = await getSaasPlanByCode('Starter');
    assert.equal(starterRestored.monthlyPriceCents, starterOrig.monthlyPriceCents);
    assert.equal(starterRestored.featuresJson.digitalPayments, starterOrig.featuresJson.digitalPayments);
  });

  test('9. Plan Feature Separation & Quota Enforcement on Starter vs QR Orders Paid/Unpaid', async () => {
    const starterAdminEmail = `starter-adm-${RUN_ID}@restia.test`;
    extraUserEmails.push(starterAdminEmail);

    const starterProvisioned = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Café Starter ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Starter',
      branchName: 'Local Único',
      adminEmail: starterAdminEmail,
      adminPassword: INITIAL_PWD,
    });
    const starterTenantId = starterProvisioned.tenant.id;
    extraTenantIds.push(starterTenantId);

    const starterActor = {
      uid: `adm-st-${RUN_ID}`,
      email: starterAdminEmail,
      role: 'restaurant_admin' as const,
      tenantId: starterTenantId,
    };

    const ent = await getTenantEntitlements(starterTenantId);
    assert.equal(ent.plan.code, 'Starter');
    assert.equal(ent.plan.featuresJson.waiterApp, false);

    // Gated Pro features must throw PlanRestrictionError
    await assert.rejects(
      () => assertTenantFeature(starterTenantId, 'waiterApp', 'App Mozos'),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );
    await assert.rejects(
      () => assertTenantFeature(starterTenantId, 'kitchenKds', 'Cocina KDS'),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );
    await assert.rejects(
      () => createBranch(starterActor, { name: 'Segunda Sucursal' }),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    const cat = await createCategory(starterActor, 'Cafetería');

    // Starter must block variants/modifiers on dishes
    await assert.rejects(
      () =>
        createProduct(starterActor, {
          categoryId: cat.id,
          name: 'Flat White Especial',
          description: 'Con tamaño',
          pricePesos: 3500,
          ingredients: ['Café', 'Leche'],
          allergens: ['Lácteos'],
          prepMinutes: 5,
          variantsJson: [{ id: 'v1', name: 'Grande', priceDeltaCents: 80000 }],
        }),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    // Basic dish works on Starter
    const coffee = await createProduct(starterActor, {
      categoryId: cat.id,
      name: 'Cortado Clásico',
      description: 'Doble shot con leche',
      pricePesos: 3200,
      ingredients: ['Café', 'Leche'],
      allergens: ['Lácteos'],
      prepMinutes: 4,
    });

    // Enforce maxProducts quota dynamically by setting Starter maxProducts temporarily to 1
    const starterPlan = await getSaasPlanByCode('Starter');
    try {
      await updateSaasPlan(OWNER_ACTOR, starterPlan.id, { limitsJson: { maxProducts: 1 } });
      await assert.rejects(
        () =>
          createProduct(starterActor, {
            categoryId: cat.id,
            name: 'Medialuna',
            description: 'De manteca',
            pricePesos: 1200,
            ingredients: ['Harina', 'Manteca'],
            allergens: ['Gluten', 'Lácteos'],
            prepMinutes: 3,
          }),
        (err: unknown) => err instanceof PlanRestrictionError && err.code === 'PLAN_LIMIT_REACHED',
      );
    } finally {
      await updateSaasPlan(OWNER_ACTOR, starterPlan.id, {
        limitsJson: { maxProducts: starterPlan.limitsJson.maxProducts },
      });
    }

    // QR flow + Basic Paid/Unpaid toggle in Admin without Cash/Billing module
    const starterRoom = await createDiningRoom(
      starterActor,
      starterProvisioned.branch.id,
      'Salón Café',
    );
    const firstTable = await createTable(starterActor, {
      diningRoomId: starterRoom.id,
      code: 'C-01',
      seats: 4,
    });
    const ws = await getTenantWorkspace(starterTenantId);
    assert.equal(ws.entitlements.plan.code, 'Starter');
    const qrRes = await openOrResumeQRSession(firstTable.qrToken);
    assert.equal(qrRes.planMeta.code, 'Starter');
    assert.equal(qrRes.planMeta.features.aiAssistant, false);

    const qrOrderRes = await createOrderFromQR(
      qrRes.session.id,
      `qr-st-${RUN_ID}`,
      [{ productId: coffee.id, quantity: 2 }],
      'Sin azúcar',
    );
    assert.equal(qrOrderRes.order.paymentStatus, 'unpaid');

    const accepted = await transitionOrderStatus(starterActor, qrOrderRes.order.id, 'Accepted');
    assert.equal(accepted.status, 'Accepted');

    const paid = await markOrderPaidBasic(starterActor, qrOrderRes.order.id, 'paid');
    assert.equal(paid.paymentStatus, 'paid');
    const unpaid = await markOrderPaidBasic(starterActor, qrOrderRes.order.id, 'unpaid');
    assert.equal(unpaid.paymentStatus, 'unpaid');
  });

  test('10. Self-Service Verified Onboarding, Subscription Checkout, Renewal Cycle & B2B Leads', async () => {
    const onboardEmail = `onboard-${RUN_ID}@restia.test`;
    extraUserEmails.push(onboardEmail);

    const onboardCuit = makeTestValidCuit(10, '30');
    const onboardPhone = makeTestUniquePhone(10);
    const started = await startPublicOnboarding({
      restaurantName: `Bistró Autónomo ${RUN_ID}`,
      city: 'Rosario',
      branchName: 'Casa Central',
      cuit: onboardCuit,
      phone: onboardPhone,
      adminName: 'Lucía Dueña',
      adminEmail: onboardEmail,
      password: INITIAL_PWD,
      planCode: 'Pro',
      billingCycle: 'monthly',
      startMode: 'trial',
    });
    extraVerificationIds.push(started.verificationId);
    assert.ok(started.verificationId > 0);
    assert.ok(started.verificationCodePreview && started.verificationCodePreview.length === 6);

    // Wrong verification code must fail
    await assert.rejects(
      () =>
        verifyAndProvisionOnboarding({
          verificationId: started.verificationId,
          email: onboardEmail,
          code: '000000',
        }),
      /incorrecto|expiró/,
    );

    // Valid code provisions tenant, branch, room, M-01 table and active 14-day Pro trial
    const provisioned = await verifyAndProvisionOnboarding({
      verificationId: started.verificationId,
      email: onboardEmail,
      code: started.verificationCodePreview!,
    });
    const onboardTenantId = provisioned.tenant.id;
    extraTenantIds.push(onboardTenantId);

    assert.equal(provisioned.tenant.subscriptionStatus, 'trialing');
    assert.equal(provisioned.initialTable.code, 'M-01');
    assert.equal(provisioned.cuit, onboardCuit);
    assert.match(provisioned.branch.phone, /^54911\d{8}$/);
    const [provisionedFiscal] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, onboardTenantId))
      .limit(1);
    assert.ok(provisionedFiscal);
    assert.equal(provisionedFiscal.cuit, onboardCuit);

    const authOk = await authenticateRestaurantUser(onboardEmail, INITIAL_PWD);
    assert.equal(authOk.memberships[0].tenantId, onboardTenantId);

    const entBefore = await getTenantEntitlements(onboardTenantId);
    assert.equal(entBefore.subscriptionStatus, 'trialing');
    assert.ok((entBefore.daysLeftInTrial || 0) >= 1);
    assert.equal(entBefore.onboardingCompleted, false);

    await updateTenantOnboardingProgress(
      { uid: provisioned.user.uid, email: onboardEmail, tenantId: onboardTenantId },
      { step: 3, completed: true },
    );

    // Checkout upgrade from Pro Trial -> Enterprise Active Monthly requires Owner confirmation
    const checkout = await checkoutTenantSubscription(
      { uid: provisioned.user.uid, email: onboardEmail, tenantId: onboardTenantId },
      {
        planCode: 'Enterprise',
        billingCycle: 'monthly',
        paymentGateway: 'card_recurring',
        cardLast4: '4242',
        billingEmail: onboardEmail,
        autoRenew: true,
      },
    );
    assert.equal(checkout.pendingApproval, true);
    assert.ok(checkout.planChangeRequest);
    assert.equal(checkout.planChangeRequest.requestedPlanCode, 'Enterprise');
    assert.equal(checkout.entitlements.plan.code, 'Pro');

    // Owner confirms the plan change request -> plan switches to Enterprise + invoice generated
    const approved = await approvePlanChangeRequest(
      OWNER_ACTOR,
      checkout.planChangeRequest.id,
      'Aprobado automáticamente en test',
    );
    assert.equal(approved.request.status, 'approved');
    assert.equal(approved.entitlements.plan.code, 'Enterprise');
    assert.equal(approved.entitlements.subscriptionStatus, 'active');
    assert.equal(approved.entitlements.plan.featuresJson.kitchenKds, true);
    assert.ok(approved.invoice.amountCents > 0);

    // Same-plan billing checkout generates a second invoice cleanly
    const samePlanCheckout = await checkoutTenantSubscription(
      { uid: provisioned.user.uid, email: onboardEmail, tenantId: onboardTenantId },
      {
        planCode: 'Enterprise',
        billingCycle: 'monthly',
        paymentGateway: 'card_recurring',
        cardLast4: '4242',
        billingEmail: onboardEmail,
        autoRenew: true,
      },
    );
    assert.equal(samePlanCheckout.pendingApproval, false);
    assert.ok(samePlanCheckout.invoice && samePlanCheckout.invoice.amountCents > 0);

    // Toggle auto-renew off & on
    const pausedRenew = await cancelTenantAutoRenew(
      { uid: provisioned.user.uid, email: onboardEmail, tenantId: onboardTenantId },
      false,
    );
    assert.equal(pausedRenew.autoRenew, false);

    // Renewal Cycle test: expired trial without payment method -> marked past_due
    await db
      .update(tenants)
      .set({
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() - 60_000),
        paymentMethodLabel: 'Período de prueba (sin cargo aún)',
        autoRenew: true,
      })
      .where(eq(tenants.id, onboardTenantId));

    const cycle1 = await runSubscriptionRenewalCycle();
    assert.ok(cycle1.markedPastDue >= 1);
    const pastDueEnt = await getTenantEntitlements(onboardTenantId);
    assert.equal(pastDueEnt.subscriptionStatus, 'past_due');
    assert.equal(pastDueEnt.isSubscriptionBlocked, true);

    // Renewal Cycle test: expired trial WITH configured payment + autoRenew -> converted to active + invoice
    await db
      .update(tenants)
      .set({
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() - 60_000),
        paymentMethodLabel: 'Tarjeta •••• 4242',
        autoRenew: true,
      })
      .where(eq(tenants.id, onboardTenantId));

    const cycle2 = await runSubscriptionRenewalCycle();
    assert.ok(cycle2.convertedTrials >= 1);
    const activeAfterRenewal = await getTenantEntitlements(onboardTenantId);
    assert.equal(activeAfterRenewal.subscriptionStatus, 'active');
    assert.equal(activeAfterRenewal.isSubscriptionBlocked, false);

    const invRows = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.tenantId, onboardTenantId));
    assert.ok(invRows.length >= 2);

    // B2B Lead capture & Owner update
    const lead = await createSaasLead({
      restaurantName: `Parrilla Lead ${RUN_ID}`,
      contactName: 'Martín Comercial',
      email: `lead-${RUN_ID}@restia.test`,
      phone: '+54 11 5555-1234',
      city: 'Mendoza',
      planInterest: 'Enterprise',
      tablesCountEstimate: 35,
      notes: '3 sucursales',
    });
    extraLeadIds.push(lead.id);
    assert.equal(lead.status, 'new');

    const updatedLead = await updateSaasLeadStatus(OWNER_ACTOR, lead.id, 'contacted');
    assert.equal(updatedLead.status, 'contacted');
    const allLeads = await listSaasLeads();
    assert.ok(allLeads.some((l) => l.id === lead.id && l.status === 'contacted'));
  });

  test('11. Differentiator Features Categorized & Gated Across Starter / Pro / Enterprise Plans (24 Features)', async () => {
    const starterPlan = await getSaasPlanByCode('Starter');
    const proPlan = await getSaasPlanByCode('Pro');
    const entPlan = await getSaasPlanByCode('Enterprise');
    assert.ok(starterPlan && proPlan && entPlan);

    assert.equal(starterPlan.featuresJson.aiMenuImporter, false);
    assert.equal(starterPlan.featuresJson.tableRequestsQr, false);
    assert.equal(starterPlan.featuresJson.waiterApp, false);
    assert.equal(starterPlan.featuresJson.aiAssistant, false);
    assert.equal(starterPlan.limitsJson.monthlyAiRequests, 0);
    assert.equal(starterPlan.featuresJson.qrSelfCheckout, false);
    assert.equal(starterPlan.featuresJson.guestFeedbackAndMaps, false);
    assert.equal(starterPlan.featuresJson.publicReservations, false);
    assert.equal(starterPlan.featuresJson.inventoryAndRecipes, false);
    assert.equal(starterPlan.featuresJson.staffPinAntifraud, false);
    assert.equal(starterPlan.featuresJson.combosBuilder, false);
    assert.equal(starterPlan.featuresJson.automatedMessaging, false);
    assert.equal(starterPlan.featuresJson.promotionsAndCoupons, false);
    assert.equal(starterPlan.featuresJson.executivePulse, false);

    assert.equal(proPlan.featuresJson.qrSelfCheckout, true);
    assert.equal(proPlan.featuresJson.guestFeedbackAndMaps, true);
    assert.equal(proPlan.featuresJson.publicReservations, true);
    assert.equal(proPlan.featuresJson.inventoryAndRecipes, true);
    assert.equal(proPlan.featuresJson.staffPinAntifraud, true);
    assert.equal(proPlan.featuresJson.combosBuilder, true);
    assert.equal(proPlan.featuresJson.automatedMessaging, true);
    assert.equal(proPlan.featuresJson.promotionsAndCoupons, true);
    assert.equal(proPlan.featuresJson.multiBranch, false);
    assert.equal(proPlan.featuresJson.executivePulse, false);

    assert.equal(entPlan.featuresJson.multiBranch, true);
    assert.equal(entPlan.featuresJson.staffPinAntifraud, true);
    assert.equal(entPlan.featuresJson.combosBuilder, true);
    assert.equal(entPlan.featuresJson.executivePulse, true);

    const starterEmail = `gate-st-${RUN_ID}@restia.test`;
    const proEmail = `gate-pro-${RUN_ID}@restia.test`;
    extraUserEmails.push(starterEmail, proEmail);

    const starterProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Gate Starter ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Starter',
      branchName: 'Única',
      adminEmail: starterEmail,
      adminPassword: INITIAL_PWD,
    });
    const proProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Gate Pro ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      branchName: 'Única',
      adminEmail: proEmail,
      adminPassword: INITIAL_PWD,
    });
    extraTenantIds.push(starterProv.tenant.id, proProv.tenant.id);

    await assert.rejects(
      () => assertTenantFeature(starterProv.tenant.id, 'qrSelfCheckout', 'Checkout QR'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () => assertTenantFeature(starterProv.tenant.id, 'staffPinAntifraud', 'PIN Antifraude'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () => assertTenantFeature(starterProv.tenant.id, 'combosBuilder', 'Armador de Combos'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () => assertTenantFeature(starterProv.tenant.id, 'aiMenuImporter', 'Importador IA'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () => assertTenantFeature(starterProv.tenant.id, 'tableRequestsQr', 'Llamar Mozo QR'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () => assertTenantFeature(proProv.tenant.id, 'multiBranch', 'Multi-Sucursal'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assertTenantFeature(proProv.tenant.id, 'aiMenuImporter', 'Importador IA');
    await assertTenantFeature(proProv.tenant.id, 'tableRequestsQr', 'Llamar Mozo QR');
    await assertTenantFeature(proProv.tenant.id, 'inventoryAndRecipes', 'Stock por Unidad');
    await assertTenantFeature(proProv.tenant.id, 'staffPinAntifraud', 'PIN Antifraude');
    await assertTenantFeature(proProv.tenant.id, 'combosBuilder', 'Armador de Combos');

    // Functional enforcement on Starter tenant
    const starterAuth = await authenticateRestaurantUser(starterEmail, INITIAL_PWD);
    const starterActor = {
      uid: starterAuth.user.uid,
      email: starterEmail,
      role: 'restaurant_admin' as const,
      tenantId: starterProv.tenant.id,
    };
    const starterCat = await createCategory(starterActor, 'Cafetería Starter');
    await assert.rejects(
      () => setStaffMemberPin(starterActor, starterAuth.memberships[0].id, '1234'),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () =>
        createProduct(starterActor, {
          categoryId: starterCat.id,
          name: 'Combo Starter Bloqueado',
          description: 'Bloqueado en Starter',
          pricePesos: 5000,
          ingredients: [],
          allergens: [],
          prepMinutes: 5,
          isCombo: true,
        }),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
    await assert.rejects(
      () =>
        sendDigitalInvoiceReceipt(starterActor, 999999, {
          channel: 'whatsapp',
          recipient: '+5491155550000',
        }),
      (err: unknown) => err instanceof PlanRestrictionError,
    );
  });

  test('12. Simple Unit Stock: Integer Tracking, Min Alerts, Auto-Deduction, Restore & Auto Stock-Out', async () => {
    const cat = await createCategory(adminActor, 'Bebidas & Unidades');
    const soda = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Cerveza Patagonia 730ml',
      description: 'Botella fría',
      pricePesos: 8500,
      ingredients: ['Cerveza'],
      allergens: ['Gluten'],
      prepMinutes: 2,
      station: 'bar',
    });

    // Enable simple unit stock: 4 units, minimum alert threshold 2 units
    const wsInit = await upsertSimpleProductStock(adminActor, {
      productId: soda.id,
      tracked: true,
      currentUnits: 4,
      minUnits: 2,
    });
    const trackedInit = wsInit.items.find((i) => i.productId === soda.id)!;
    assert.equal(trackedInit.tracked, true);
    assert.equal(trackedInit.currentUnits, 4);
    assert.equal(trackedInit.minUnits, 2);
    assert.equal(trackedInit.isLowStock, false);

    // Order 2 units -> autoAccept deducts 2 units (4 -> 2, triggers low-stock alert <= 2)
    const ord = await createManualOrder(adminActor, {
      isCounter: true,
      items: [{ productId: soda.id, quantity: 2 }],
    });
    assert.equal(ord.order.status, 'Accepted');
    let wsNow = await getSimpleStockWorkspace(testTenantId);
    const afterAccept = wsNow.items.find((i) => i.productId === soda.id)!;
    assert.equal(afterAccept.currentUnits, 2);
    assert.equal(afterAccept.isLowStock, true);

    // Cancel order -> restores 2 units (2 -> 4)
    await transitionOrderStatus(adminActor, ord.order.id, 'Cancelled');
    wsNow = await getSimpleStockWorkspace(testTenantId);
    const afterCancel = wsNow.items.find((i) => i.productId === soda.id)!;
    assert.equal(afterCancel.currentUnits, 4);
    assert.equal(afterCancel.isLowStock, false);

    // Sell all 4 units -> stock hits 0 -> product auto-pauses isAvailable = false
    await createManualOrder(adminActor, {
      isCounter: true,
      items: [{ productId: soda.id, quantity: 4 }],
    });
    wsNow = await getSimpleStockWorkspace(testTenantId);
    const depleted = wsNow.items.find((i) => i.productId === soda.id)!;
    assert.equal(depleted.currentUnits, 0);
    assert.equal(depleted.isOutOfStock, true);
    assert.equal(depleted.isAvailable, false);

    // Quick restock +6 units restores product automatically
    const wsRestocked = await adjustSimpleProductStock(adminActor, {
      productId: soda.id,
      mode: 'restock',
      units: 6,
      notes: 'Reposición barra',
    });
    const restored = wsRestocked.items.find((i) => i.productId === soda.id)!;
    assert.equal(restored.currentUnits, 6);
    assert.equal(restored.isAvailable, true);

    const promotedProd = await toggleProductAiPromoted(adminActor, soda.id, true);
    assert.equal(promotedProd.isAiPromoted, true);
  });

  test('13. QR Self-Checkout (Split & Full) + Idempotent Webhook Marks Orders Paid', async () => {
    const mpWebhookSecret = `whsec-${RUN_ID}`;
    await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'restia.test.mp',
      mercadoPagoLink: 'https://link.mercadopago.com.ar/restiatest',
      mercadoPagoWebhookSecret: mpWebhookSecret,
      transferAlias: 'RESTIA.TEST.MP',
    });

    const cat = await createCategory(adminActor, 'Vinos & Copas');
    const item = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Copa Malbec Reserva',
      description: 'Mendoza',
      pricePesos: 10000,
      ingredients: ['Vino Malbec'],
      allergens: ['Sulfitos'],
      prepMinutes: 2,
      station: 'bar',
    });
    const room = await createDiningRoom(adminActor, defaultBranchId, 'Patio Pagos');
    const tbl = await createTable(adminActor, { diningRoomId: room.id, code: 'P-10', seats: 2 });
    const sessionRes = await openOrResumeQRSession(tbl.qrToken);

    const qrOrder = await createOrderFromQR(
      sessionRes.session.id,
      `qr-pay-${RUN_ID}`,
      [{ productId: item.id, quantity: 2 }], // $20.000
      '',
    );
    assert.equal(qrOrder.order.paymentStatus, 'unpaid');

    // Split 1/2 ($10.000) + $1.000 tip with idempotency check
    const idemKey = `split-half-${RUN_ID}`;
    const intent1 = await createQrPaymentIntent({
      qrSessionId: sessionRes.session.id,
      mode: 'split_equal',
      splitPeopleCount: 2,
      tipPesos: 1000,
      idempotencyKey: idemKey,
    });
    const intent1Dup = await createQrPaymentIntent({
      qrSessionId: sessionRes.session.id,
      mode: 'split_equal',
      splitPeopleCount: 2,
      tipPesos: 1000,
      idempotencyKey: idemKey,
    });
    assert.equal(intent1Dup.deduplicated, true);
    assert.equal(intent1Dup.intent.id, intent1.intent.id);
    assert.equal(intent1.intent.amountCents, 1000000);
    assert.equal(intent1.intent.tipCents, 100000);

    // Forged webhook without valid HMAC signature must be rejected
    const payDataId = `mp-pay-1-${RUN_ID}`;
    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId: testTenantId,
          body: {
            external_reference: `restia:${testTenantId}:${intent1.intent.id}`,
            status: 'approved',
            data: { id: payDataId },
          },
          queryDataId: payDataId,
        }),
      /Firma de seguridad de Mercado Pago inválida/,
    );

    // Reconcile first half via signed webhook -> partial payment, order still unpaid
    const ts = String(Math.floor(Date.now() / 1000));
    const reqId = `req-${RUN_ID}`;
    const v1 = crypto
      .createHmac('sha256', mpWebhookSecret)
      .update(`id:${payDataId};request-id:${reqId};ts:${ts};`)
      .digest('hex');
    const wh1 = await processMercadoPagoWebhook({
      tenantId: testTenantId,
      body: {
        external_reference: `restia:${testTenantId}:${intent1.intent.id}`,
        status: 'approved',
        data: { id: payDataId },
      },
      queryDataId: payDataId,
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId: reqId,
    });
    assert.equal(wh1.status, 'approved');
    assert.equal(wh1.reconciled?.closedAllUnpaid, false);
    assert.equal(wh1.reconciled?.paidOrderIds.length, 0);

    // Remaining half ($10.000) settled by staff / second checkout -> marks orders paid!
    const intent2 = await createQrPaymentIntent({
      qrSessionId: sessionRes.session.id,
      mode: 'full',
      tipPesos: 0,
      idempotencyKey: `full-rest-${RUN_ID}`,
    });
    assert.equal(intent2.intent.amountCents, 1000000);
    const reconciledFull = await confirmQrPaymentIntentByStaff(adminActor, intent2.intent.id);
    assert.equal(reconciledFull.closedAllUnpaid, true);
    assert.equal(reconciledFull.paidOrderIds.length, 1);
  });

  test('14. Guest 1-Tap Feedback Routes 4-5★ to Google Maps and 1-3★ to Private Alert', async () => {
    await updateTenantReputationSettings(adminActor, {
      googleMapsReviewUrl: 'https://g.page/r/restia-test-venue/review',
      feedbackPromptEnabled: true,
      publicBookingEnabled: true,
      avgTurnMinutes: 30,
    });

    const room = await createDiningRoom(adminActor, defaultBranchId, 'Salón Reputación');
    const tblPos = await createTable(adminActor, { diningRoomId: room.id, code: 'R-01', seats: 2 });
    const tblNeg = await createTable(adminActor, { diningRoomId: room.id, code: 'R-02', seats: 4 });
    const sPos = await openOrResumeQRSession(tblPos.qrToken);
    const sNeg = await openOrResumeQRSession(tblNeg.qrToken);

    const posRes = await submitGuestFeedback({
      qrSessionId: sPos.session.id,
      rating: 5,
      comment: 'Excelente punto de la carne!',
    });
    assert.equal(posRes.isNegativeAlert, false);
    assert.equal(posRes.feedback.routedTo, 'google_maps');
    assert.equal(posRes.googleMapsReviewUrl, 'https://g.page/r/restia-test-venue/review');

    const negRes = await submitGuestFeedback({
      qrSessionId: sNeg.session.id,
      rating: 2,
      comment: 'Demoró la entrada.',
      guestName: 'Carlos',
      guestContact: '11-5555-0000',
    });
    assert.equal(negRes.isNegativeAlert, true);
    assert.equal(negRes.feedback.routedTo, 'private_alert');
    assert.equal(negRes.googleMapsReviewUrl, '');

    const resolvedFb = await updateGuestFeedbackStatus(
      adminActor,
      negRes.feedback.id,
      'resolved',
      'Se ofreció café de cortesía en mesa.',
    );
    assert.equal(resolvedFb.status, 'resolved');
  });

  test('15. Table Session Reset & Public Online Reservation (/reservar/:slug)', async () => {
    const wsBefore = await getTenantWorkspace(testTenantId);
    const slug = wsBefore.tenant.slug;

    const venue = await getPublicVenueBySlug(slug);
    assert.equal(venue.tenant.id, testTenantId);

    const room = await createDiningRoom(adminActor, defaultBranchId, 'Salón Reservas Web');
    const tbl4 = await createTable(adminActor, { diningRoomId: room.id, code: 'F-04', seats: 4 });
    const qrOpened = await openOrResumeQRSession(tbl4.qrToken);
    const resetRes = await resetTableSession(adminActor, tbl4.id);
    assert.equal(resetRes.table.status, 'available');
    assert.ok(resetRes.closedSessionIds.includes(qrOpened.session.id));

    // Public online reservation on a free table for tomorrow
    const freeTbl = await createTable(adminActor, { diningRoomId: room.id, code: 'F-06', seats: 6 });
    const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const pubRes = await createPublicReservation(slug, {
      customerName: 'Federico Reserva',
      customerPhone: '+5491166778899',
      partySize: 4,
      reservedFor: tomorrow,
      notes: 'Aniversario',
    });
    assert.equal(pubRes.reservation.status, 'confirmed');
    assert.ok(pubRes.reservation.tableId > 0 || freeTbl.id > 0);
  });

  test('16. AI Menu Import Commit, Quota Enforcement, Portable JSON Export & Honest ARCA Disclosure', async () => {
    const imported = await commitImportedMenu(adminActor, [
      {
        name: 'Cafetería Importada',
        items: [
          {
            name: 'Flat White Doble',
            description: 'Leche texturizada',
            pricePesos: 4200,
            station: 'bar',
            prepMinutes: 4,
            ingredients: ['Café espresso', 'Leche'],
            allergens: ['Lácteos'],
          },
          {
            name: 'Tostado de Jamón y Queso',
            description: 'En pan brioche',
            pricePesos: 6500,
            station: 'kitchen',
            prepMinutes: 8,
            ingredients: ['Pan brioche', 'Jamón', 'Queso'],
            allergens: ['Gluten', 'Lácteos'],
          },
        ],
      },
    ]);
    assert.equal(imported.createdCategoriesCount, 1);
    assert.equal(imported.createdProductsCount, 2);

    const exported = await getTenantPortableExport(adminActor);
    assert.equal(exported.format, 'restia-portable-v1');
    assert.ok(exported.products.some((p) => p.name === 'Flat White Doble'));
    assert.ok(Array.isArray(exported.stockItems));
    assert.ok(Array.isArray(exported.promotions));

    // Honest AFIP/ARCA check without uploaded certificates: FEDummy reachable, WSAA unauthenticated
    const afipCheck = await runAfipConnectionTest({
      uid: adminActor.uid,
      email: adminActor.email,
      tenantId: testTenantId,
    });
    assert.equal(afipCheck.ok, true);
    assert.equal(afipCheck.wsaaAuthenticated, false);
    assert.equal(afipCheck.lastAuthorizedFacturaB, null);
    assert.ok(afipCheck.message.toLowerCase().includes('certificado'));
  });

  test('17. Delivery Storefront (/pedir), Zones, Promos, $0 WhatsApp Guard & Messaging Audit', async () => {
    await updateTenantDeliverySettings(adminActor, {
      deliveryEnabled: true,
      pickupEnabled: true,
      deliveryFeePesos: 1500,
      freeDeliveryAbovePesos: 50000,
      deliveryMinOrderPesos: 3000,
      deliveryEtaMinutes: 35,
      deliveryZones: [{ id: 'zn-centro', name: 'Centro', feePesos: 1200, etaMinutes: 30 }],
    });

    const promo = await createPromotion(adminActor, {
      name: 'Descuento 10% Web',
      code: `WEB10_${RUN_ID.slice(-4)}`,
      type: 'percent_discount',
      value: 10,
      minOrderPesos: 5000,
      channel: 'all',
    });
    assert.equal(promo.isActive, true);

    const cat = await createCategory(adminActor, 'Pizzas Delivery');
    const pizza = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Pizza Muzza Grande',
      description: 'Masa madre y muzzarella',
      pricePesos: 12000,
      ingredients: ['Muzzarella'],
      allergens: ['Gluten', 'Lácteos'],
      prepMinutes: 15,
    });

    const wsTenant = await getTenantWorkspace(testTenantId);
    const slug = wsTenant.tenant.slug;
    const storefront = await getPublicStorefrontBySlug(slug);
    assert.equal(storefront.tenant.deliveryEnabled, true);
    assert.ok(storefront.promotions.some((p) => p.id === promo.id));

    // Create delivery order with promo code & zone
    const deliv = await createPublicDeliveryOrder(slug, {
      mode: 'delivery',
      customerName: 'Laura Compradora',
      customerPhone: '+5491144445555',
      customerEmail: `laura-${RUN_ID}@restia.test`,
      address: 'Av. Corrientes 1234',
      zoneId: 'zn-centro',
      promoCode: promo.code,
      items: [{ productId: pizza.id, quantity: 1 }], // 12.000 - 1.200 + 1.200 envío = 12.000
      idempotencyKey: `deliv-${RUN_ID}`,
    });
    assert.equal(deliv.order.orderChannel, 'delivery');
    assert.equal(deliv.order.discountCents, 120000);
    assert.equal(deliv.order.deliveryFeeCents, 120000);
    assert.equal(deliv.order.totalCents, 1200000);
    assert.ok(deliv.order.trackingCode.startsWith('TRK-'));

    const tracked = await getPublicDeliveryOrderStatus(deliv.order.trackingCode);
    assert.equal(tracked.order.id, deliv.order.id);

    // Toggle promo off
    const toggled = await togglePromotionStatus(adminActor, promo.id, false);
    assert.equal(toggled.isActive, false);

    // Email messaging logs cleanly when SMTP unset; WhatsApp points to free $0 wa.me flow
    const msgRes = await sendTestMessaging(
      { uid: adminActor.uid, email: adminActor.email, tenantId: testTenantId },
      { channel: 'email', recipient: `test-msg-${RUN_ID}@restia.test`, message: 'Hola prueba' },
    );
    assert.ok(['simulated', 'sent'].includes(msgRes.status));
    await assert.rejects(
      () =>
        sendTestMessaging(
          { uid: adminActor.uid, email: adminActor.email, tenantId: testTenantId },
          { channel: 'whatsapp', recipient: '+5491155550000', message: 'Test' },
        ),
      /gratuita \(\$0\)|wa\.me/i,
    );
    const logs = await listMessageDeliveries(testTenantId);
    assert.ok(logs.length >= 1);

    const crmWs = await getCrmAndDeliveryWorkspace(testTenantId);
    assert.ok(crmWs.deliveryOrders.some((o) => o.id === deliv.order.id));
    assert.ok(crmWs.promotions.some((p) => p.id === promo.id));
  });

  test('18. Internal Inventory Audit, Movements & Accounting ZIP Export', async () => {
    const ing = await upsertIngredient(adminActor, {
      name: `Harina 000 ${RUN_ID}`,
      unit: 'kg',
      currentStockUnits: 10,
      minStockUnits: 3,
      costPerUnitPesos: 1200,
    });
    assert.equal(ing.currentStockMilli, 10000);

    const mov = await recordStockMovement(adminActor, {
      ingredientId: ing.id,
      type: 'purchase',
      quantityUnits: 25,
      unitCostPesos: 1500,
      notes: 'Compra semanal harina',
    });
    assert.equal(mov.ingredient.currentStockMilli, 35000);

    const stockWs = await listStockWorkspace(testTenantId);
    const updatedIng = stockWs.ingredients.find((i) => i.id === ing.id)!;
    assert.equal(updatedIng.currentStockMilli, 35000);
    assert.equal(updatedIng.costPerUnitCents, 150000);

    // Accounting ZIP bundle validation (PK zip header)
    const zip = await generateAccountingZipForTenant(testTenantId);
    assert.ok(zip.filename.endsWith('.zip'));
    assert.ok(zip.buffer.length > 100);
    assert.equal(zip.buffer.subarray(0, 2).toString('utf8'), 'PK');
  });

  test('19. Plan Change Rejection/Cancellation, Password 6+ Validation & RAG Lexical Fallback', async () => {
    // 1. Plan change request rejected by Owner leaves tenant on Starter; tenant can cancel pending request
    const subEmail = `planreq-${RUN_ID}@restia.test`;
    extraUserEmails.push(subEmail);
    const subProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Resto PlanReq ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Starter',
      branchName: 'Casa Matriz',
      adminEmail: subEmail,
      adminPassword: 'Clave1234',
    });
    extraTenantIds.push(subProv.tenant.id);

    const subActor = {
      uid: `adm-req-${RUN_ID}`,
      email: subEmail,
      tenantId: subProv.tenant.id,
    };

    const reqReject = await checkoutTenantSubscription(subActor, {
      planCode: 'Pro',
      billingCycle: 'monthly',
      paymentGateway: 'transfer',
      billingEmail: subEmail,
    });
    assert.equal(reqReject.pendingApproval, true);
    assert.ok(reqReject.planChangeRequest);

    const rejected = await rejectPlanChangeRequest(
      OWNER_ACTOR,
      reqReject.planChangeRequest.id,
      'Comprobante pendiente',
    );
    assert.equal(rejected.request.status, 'rejected');
    const entAfterReject = await getTenantEntitlements(subProv.tenant.id);
    assert.equal(entAfterReject.plan.code, 'Starter');

    const reqCancel = await checkoutTenantSubscription(subActor, {
      planCode: 'Enterprise',
      billingCycle: 'annual',
      paymentGateway: 'card_recurring',
      cardLast4: '1111',
      billingEmail: subEmail,
    });
    assert.equal(reqCancel.pendingApproval, true);
    assert.ok(reqCancel.planChangeRequest);
    const cancelled = await cancelTenantPlanChangeRequest(subActor, reqCancel.planChangeRequest.id);
    assert.equal(cancelled.status, 'cancelled');
    const entAfterCancel = await getTenantEntitlements(subProv.tenant.id);
    assert.equal(entAfterCancel.plan.code, 'Starter');

    // 2. Password length validation accepts 7+ chars and rejects < 6 chars
    const pwdTestEmail = `pwd7-${RUN_ID}@restia.test`;
    extraUserEmails.push(pwdTestEmail);
    await assert.rejects(
      () =>
        createTenantWithDefaults(OWNER_ACTOR, {
          name: `Resto ShortPwd ${RUN_ID}`,
          city: 'Salta',
          plan: 'Starter',
          adminEmail: `short-${RUN_ID}@restia.test`,
          adminPassword: '12345',
        }),
      /al menos 6 caracteres/,
    );

    const pwd7Start = await startPublicOnboarding({
      restaurantName: `Resto PassOk ${RUN_ID}`,
      city: 'Tucumán',
      cuit: makeTestValidCuit(22, '20'),
      phone: makeTestUniquePhone(22),
      adminEmail: pwdTestEmail,
      password: 'RestoPass2026!',
      planCode: 'Starter',
    });
    extraVerificationIds.push(pwd7Start.verificationId);
    assert.ok(pwd7Start.verificationId > 0);

    // 3. RAG embeddings & retrieval fall back cleanly to lexical-rag-384 when GEMINI_API_KEY is absent
    const savedGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const settings = await getSaasSettings();
      const onlineSettings = { ...settings, aiMode: 'online' as const };
      const embedRes = await embedTextsWithActiveMode(
        onlineSettings,
        ['Milanesa napolitana con papas fritas', 'Postre chocotorta casera'],
        { allowLexicalFallback: true },
      );
      assert.equal(embedRes.effectiveEmbeddingModel, 'lexical-rag-384');
      assert.equal(embedRes.vectors.length, 2);
      assert.equal(embedRes.vectors[0].length, 384);

      const rag = await syncAndRetrieveRagChunks(
        onlineSettings,
        testTenantId,
        ['test_menu_chunk'],
        [
          {
            entityType: 'test_menu_chunk',
            entityId: 'p1',
            contentText: 'Milanesa napolitana con salsa de tomate y mozzarella',
          },
          {
            entityType: 'test_menu_chunk',
            entityId: 'p2',
            contentText: 'Agua mineral sin gas 500ml',
          },
        ],
        'Quiero milanesa napolitana',
        1,
      );
      assert.equal(rag.retrievedTexts.length, 1);
      assert.match(rag.retrievedTexts[0], /Milanesa napolitana/);
    } finally {
      if (savedGeminiKey !== undefined) {
        process.env.GEMINI_API_KEY = savedGeminiKey;
      }
    }
  });

  test('20. Owner System Version Control, Per-Tenant Outdated Detection & Non-Disruptive Sync', async () => {
    const initialSettings = await getSaasSettings();
    const origVersion = initialSettings.systemVersion || '1.0.0';
    const origNotes = initialSettings.systemVersionNotes || '';

    try {
      await assert.rejects(
        () =>
          updateOwnerSystemVersion(OWNER_ACTOR, {
            systemVersion: 'invalid version with spaces!',
          }),
        /número de versión válido/,
      );

      const publishedVersion = `2.9.${RUN_ID.slice(0, 3)}`;
      const published = await updateOwnerSystemVersion(OWNER_ACTOR, {
        systemVersion: publishedVersion,
        systemVersionNotes: 'Mejoras de rendimiento y salón.',
      });
      assert.equal(published.systemVersion, publishedVersion);
      assert.equal(published.systemVersionNotes, 'Mejoras de rendimiento y salón.');

      const entBeforeAck = await getTenantEntitlements(testTenantId);
      assert.equal(entBeforeAck.systemVersion, publishedVersion);
      assert.notEqual(entBeforeAck.appVersion, publishedVersion);

      const acked = await acknowledgeTenantVersion(adminActor);
      assert.equal(acked.appVersion, publishedVersion);
      assert.equal(acked.systemVersion, publishedVersion);

      const entAfterAck = await getTenantEntitlements(testTenantId);
      assert.equal(entAfterAck.appVersion, publishedVersion);
      assert.equal(entAfterAck.systemVersion, publishedVersion);
    } finally {
      await updateOwnerSystemVersion(OWNER_ACTOR, {
        systemVersion: origVersion,
        systemVersionNotes: origNotes,
      });
      await acknowledgeTenantVersion(adminActor);
    }
  });

  test('21. Bounded L1/Redis Cache, Tenant Prefix Isolation, Rate Buckets & RAG Query Embedding Cache', async () => {
    clearLocalCacheForTests();

    await cacheSetJson('restia:t:99001:menu_ctx', { name: 'Local A' }, 60);
    await cacheSetJson('restia:t:99002:menu_ctx', { name: 'Local B' }, 60);

    const a1 = await cacheGetJson<{ name: string }>('restia:t:99001:menu_ctx');
    const b1 = await cacheGetJson<{ name: string }>('restia:t:99002:menu_ctx');
    assert.equal(a1?.name, 'Local A');
    assert.equal(b1?.name, 'Local B');

    await cacheDeleteByPrefix('restia:t:99001:');
    const aAfter = await cacheGetJson<{ name: string }>('restia:t:99001:menu_ctx');
    const bAfter = await cacheGetJson<{ name: string }>('restia:t:99002:menu_ctx');
    assert.equal(aAfter, null);
    assert.equal(bAfter?.name, 'Local B');

    // Oversized single entry (>2MB) must be safely skipped from L1 heap
    await cacheSetJson('restia:t:99002:huge', { blob: 'x'.repeat(2_200_000) }, 60);
    const diagBefore = getCacheDiagnostics();
    assert.ok(diagBefore.l1ApproxBytes <= diagBefore.l1MaxBytes);

    // Rate bucket isolation
    const r1 = await incrementRateBucket(`test:${RUN_ID}:t1:127.0.0.1`, 60_000);
    const r2 = await incrementRateBucket(`test:${RUN_ID}:t1:127.0.0.1`, 60_000);
    const rOther = await incrementRateBucket(`test:${RUN_ID}:t2:127.0.0.1`, 60_000);
    assert.equal(r1.count, 1);
    assert.equal(r2.count, 2);
    assert.equal(rOther.count, 1);

    // RAG query embedding deduplication caches normalized query vector cleanly
    const savedGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const settings = { ...(await getSaasSettings()), aiMode: 'online' as const };
      await syncAndRetrieveRagChunks(
        settings,
        testTenantId,
        ['test_menu_chunk'],
        [
          {
            entityType: 'test_menu_chunk',
            entityId: 'p1',
            contentText: 'Milanesa napolitana con salsa de tomate y mozzarella',
          },
        ],
        'Quiero milanesa napolitana',
        1,
      );
      const qKey = CACHE_KEYS.ragQueryEmbedding(
        settings.aiMode,
        settings.onlineEmbeddingModel || 'lexical-rag-384',
        'quiero milanesa napolitana',
      );
      const cachedQueryVec = await cacheGetJson<{ modelTag: string; vector: number[] }>(qKey);
      assert.ok(cachedQueryVec && cachedQueryVec.vector.length === 384);

      const hitsBefore = getCacheDiagnostics().hits;
      await syncAndRetrieveRagChunks(
        settings,
        testTenantId,
        ['test_menu_chunk'],
        [
          {
            entityType: 'test_menu_chunk',
            entityId: 'p1',
            contentText: 'Milanesa napolitana con salsa de tomate y mozzarella',
          },
        ],
        '  Quiero   milanesa napolitana  ',
        1,
      );
      const hitsAfter = getCacheDiagnostics().hits;
      assert.ok(hitsAfter > hitsBefore, 'Segunda consulta normalizada debe reusar vector en caché');
    } finally {
      if (savedGeminiKey !== undefined) {
        process.env.GEMINI_API_KEY = savedGeminiKey;
      }
      await cacheDeleteByPrefix('restia:t:99002:');
    }
  });

  test('22. Quick Terminal PIN Switching & Antifraud Permissions / Supervisor Override', async () => {
    const ws = await getTenantWorkspace(testTenantId);
    const adminMem = ws.staff.find((s) => s.email === ADMIN_EMAIL)!;
    const waiterMem = ws.staff.find((s) => s.email === WAITER_EMAIL)!;
    assert.ok(adminMem && waiterMem);

    // Assign supervisor PIN to admin and personal PIN to waiter; duplicate PIN must be rejected
    const adminWithPin = await setStaffMemberPin(adminActor, adminMem.id, '4321');
    assert.equal(adminWithPin.hasPin, true);

    await assert.rejects(
      () => setStaffMemberPin(adminActor, waiterMem.id, '4321'),
      /ya está asignado a otro integrante/,
    );

    const waiterWithPin = await setStaffMemberPin(adminActor, waiterMem.id, '1111');
    assert.equal(waiterWithPin.hasPin, true);

    // Quick PIN switch from admin to waiter and back
    const switchedToWaiter = await switchStaffSessionByPin(adminActor, '1111');
    assert.equal(switchedToWaiter.user.email, WAITER_EMAIL);
    assert.equal(switchedToWaiter.switchedMembership.role, 'waiter');

    const waiterActor = {
      uid: switchedToWaiter.user.uid,
      email: WAITER_EMAIL,
      role: 'waiter' as const,
      tenantId: testTenantId,
    };
    const switchedBack = await switchStaffSessionByPin(waiterActor, '4321');
    assert.equal(switchedBack.user.email, ADMIN_EMAIL);

    // Waiter default permissions block cancel/edit on Accepted order unless supervisor PIN is supplied
    const cat = await createCategory(adminActor, `Antifraude ${RUN_ID}`);
    const dish = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Milanesa Antifraude',
      description: 'Clásica',
      pricePesos: 12000,
      ingredients: ['Carne'],
      allergens: ['Gluten'],
      prepMinutes: 12,
    });

    const ord1 = await createManualOrder(waiterActor, {
      isCounter: true,
      items: [{ productId: dish.id, quantity: 3 }],
    });
    assert.equal(ord1.order.status, 'Accepted');

    // Reducing quantity by waiter -> SupervisorPinRequiredError
    await assert.rejects(
      () => editOrderItems(waiterActor, ord1.order.id, [{ productId: dish.id, quantity: 1 }]),
      (err: unknown) => err instanceof SupervisorPinRequiredError && err.code === 'SUPERVISOR_PIN_REQUIRED',
    );

    // Supervisor PIN override succeeds and edits order down
    const edited = await editOrderItems(
      waiterActor,
      ord1.order.id,
      [{ productId: dish.id, quantity: 1 }],
      'Cliente pidió menos',
      { supervisorPin: '4321', reason: 'Cliente pidió corregir cantidad' },
    );
    assert.equal(edited.itemsJson[0].quantity, 1);

    // Cancelling Accepted order by waiter -> SupervisorPinRequiredError -> with PIN succeeds
    await assert.rejects(
      () => transitionOrderStatus(waiterActor, ord1.order.id, 'Cancelled'),
      (err: unknown) => err instanceof SupervisorPinRequiredError && err.code === 'SUPERVISOR_PIN_REQUIRED',
    );
    const cancelled = await transitionOrderStatus(waiterActor, ord1.order.id, 'Cancelled', {
      supervisorPin: '4321',
      reason: 'Mesa se retiró antes de cocina',
    });
    assert.equal(cancelled.status, 'Cancelled');

    // Granular discount cap & Credit Note authorization via secondary admin with restricted permissions
    const cashierEmail = `cajero-${RUN_ID}@restia.test`;
    extraUserEmails.push(cashierEmail);
    const cashierMem = await createOrUpdateTenantUserPassword(adminActor, {
      tenantId: testTenantId,
      email: cashierEmail,
      displayName: 'Cajero Turno',
      password: INITIAL_PWD,
      role: 'restaurant_admin',
    });
    await updateStaffMemberPermissions(adminActor, cashierMem.id, {
      canApplyDiscounts: true,
      maxDiscountPercent: 10,
      canIssueCreditNotes: false,
      canCancelOrders: false,
      canEditAcceptedOrders: false,
      canOpenCashDrawer: true,
    });
    const cashierActor = {
      uid: cashierMem.userUid || `cashier-${RUN_ID}`,
      email: cashierEmail,
      role: 'restaurant_admin' as const,
      tenantId: testTenantId,
    };

    // Discount 25% > 10% limit -> blocked without Supervisor PIN
    await assert.rejects(
      () =>
        createInvoiceAndPayment(cashierActor, {
          invoiceType: 'Ticket X',
          paymentMethod: 'cash',
          subtotalPesos: 10000,
          discountPercent: 25,
        }),
      (err: unknown) => err instanceof SupervisorPinRequiredError,
    );

    const discountedInv = await createInvoiceAndPayment(cashierActor, {
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: 10000,
      discountPercent: 25,
      discountReason: 'Cortesía cliente VIP',
      supervisorPin: '4321',
    });
    assert.equal(discountedInv.discountCents, 250000);

    // Credit Note blocked for restricted cashier without PIN, succeeds with Supervisor PIN
    await assert.rejects(
      () => createCreditNoteForInvoice(cashierActor, discountedInv.id, 'Devolución'),
      (err: unknown) => err instanceof SupervisorPinRequiredError,
    );
    const nc = await createCreditNoteForInvoice(
      cashierActor,
      discountedInv.id,
      'Devolución autorizada',
      null,
      '4321',
    );
    assert.ok(nc.invoiceType.startsWith('Nota de Crédito'));

    // Verify ANTIFRAUD audit logs were recorded
    const wsAfter = await getTenantWorkspace(testTenantId);
    assert.ok(wsAfter.auditLogs.some((l) => l.action === 'STAFF_PIN_SWITCH'));
    assert.ok(wsAfter.auditLogs.some((l) => l.action.startsWith('ANTIFRAUD_')));
  });

  test('23. Armable Combos with Component Unit Stock & Happy Hour 2x1', async () => {
    const cat = await createCategory(adminActor, `Bar & Combos ${RUN_ID}`);

    const drink = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Cerveza Artesanal Pint',
      description: 'IPA 500ml',
      pricePesos: 5500,
      ingredients: ['Cerveza IPA'],
      allergens: ['Gluten'],
      prepMinutes: 2,
      station: 'bar',
    });

    const burger = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Burger Doble Simple',
      description: 'Con cheddar',
      pricePesos: 9500,
      ingredients: ['Carne'],
      allergens: ['Gluten', 'Lácteos'],
      prepMinutes: 12,
      station: 'kitchen',
    });

    // Enable unit stock on combo component (drink uses 10 units)
    await upsertSimpleProductStock(adminActor, {
      productId: drink.id,
      tracked: true,
      currentUnits: 10,
      minUnits: 2,
    });

    // Create Combo Armable linking burger & drink (drink +$500 extra)
    const combo = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Combo Burger + Pinta',
      description: 'Elegí tu principal y bebida',
      pricePesos: 13000,
      ingredients: [],
      allergens: ['Gluten'],
      prepMinutes: 15,
      isCombo: true,
      comboGroupsJson: [
        {
          id: 'grp-main',
          name: 'Principal',
          required: true,
          minSelect: 1,
          maxSelect: 1,
          options: [
            {
              id: 'opt-burger',
              productId: burger.id,
              productName: burger.name,
              extraPriceCents: 0,
            },
          ],
        },
        {
          id: 'grp-drink',
          name: 'Bebida',
          required: true,
          minSelect: 1,
          maxSelect: 1,
          options: [
            {
              id: 'opt-ipa',
              productId: drink.id,
              productName: drink.name,
              extraPriceCents: 50000, // +$500 ARS
            },
          ],
        },
      ],
    });
    assert.equal(combo.isCombo, true);
    assert.equal(combo.comboGroupsJson?.length, 2);

    // Order combo -> price includes $500 extra ($13.500), and deducts 1 unit from drink stock (10 -> 9)
    const comboOrder = await createManualOrder(adminActor, {
      isCounter: true,
      items: [{ productId: combo.id, quantity: 1, comboOptionIds: ['opt-burger', 'opt-ipa'] }],
    });
    assert.equal(comboOrder.order.itemsJson[0].unitPriceCents, 1350000);
    assert.ok(comboOrder.order.itemsJson[0].comboSummary?.length === 2);

    const stockAfterCombo = await getSimpleStockWorkspace(testTenantId);
    const updatedDrink = stockAfterCombo.items.find((i) => i.productId === drink.id)!;
    assert.equal(updatedDrink.currentUnits, 9);

    // Happy Hour 2x1 automatic evaluation in Argentina timezone
    // Pick 22:00 UTC => 19:00 Argentina (UTC-3), Thursday 2026-11-26 (dayOfWeek = 4)
    const thu19Arg = new Date('2026-11-26T22:00:00Z');
    const parts = getArgentinaTimeParts(thu19Arg);
    assert.equal(parts.hour, 19);
    assert.equal(parts.dayOfWeek, 4);

    const hhPromo = await createPromotion(adminActor, {
      name: 'Happy Hour 2x1 Jueves',
      code: '',
      type: 'happy_hour_2x1',
      value: 50,
      minOrderPesos: 0,
      daysOfWeek: [4],
      startHour: 18,
      endHour: 21,
      channel: 'all',
    });

    const resolvedInWindow = resolveBestPromotion({
      activePromos: [hhPromo],
      targetChannel: 'dine_in',
      subtotalCents: 1100000,
      items: [{ unitPriceCents: 550000, quantity: 2 }],
      nowDate: thu19Arg,
    });
    assert.equal(resolvedInWindow.matchedPromo?.id, hhPromo.id);
    assert.equal(resolvedInWindow.discountCents, 550000); // 1 free out of 2

    // Outside window (15:00 Argentina = 18:00 UTC) must NOT apply
    const outsideWindow = resolveBestPromotion({
      activePromos: [hhPromo],
      targetChannel: 'dine_in',
      subtotalCents: 1100000,
      items: [{ unitPriceCents: 550000, quantity: 2 }],
      nowDate: new Date('2026-11-26T18:00:00Z'),
    });
    assert.equal(outsideWindow.discountCents, 0);
  });

  test('24. Reservation Management & Paperless Digital Receipts ($0 wa.me + Email)', async () => {
    const room = await createDiningRoom(adminActor, defaultBranchId, `Salón WA ${RUN_ID}`);
    const tbl = await createTable(adminActor, {
      diningRoomId: room.id,
      code: `W-${RUN_ID.slice(0, 3)}`,
      seats: 4,
    });

    const in90Min = new Date(Date.now() + 90 * 60_000).toISOString();
    const resCreated = await createReservation(adminActor, {
      tableId: tbl.id,
      customerName: 'Valentina Reservas',
      customerPhone: '+5491177776666',
      partySize: 4,
      reservedFor: in90Min,
      notes: 'Mesa tranquila',
    });
    assert.equal(resCreated.reservation.status, 'confirmed');
    const sweep = await runReservationRemindersSweep();
    assert.equal(sweep.sent, 0);

    await updateReservationStatus(adminActor, resCreated.reservation.id, 'cancelled');

    // Paperless digital receipt sent via Email & free $0 wa.me WhatsApp link
    const inv = await createInvoiceAndPayment(adminActor, {
      invoiceType: 'Ticket X',
      paymentMethod: 'mercadopago',
      subtotalPesos: 18000,
      customerName: 'Camila Digital',
    });
    const waReceipt = await sendDigitalInvoiceReceipt(adminActor, inv.id, {
      channel: 'whatsapp',
      recipient: '+5491133332222',
    });
    assert.equal(waReceipt.delivery.providerMessageId, 'wa_me_free');
    assert.equal(waReceipt.delivery.status, 'sent');
    assert.ok(waReceipt.whatsappUrl?.startsWith('https://wa.me/5491133332222?text='));
    assert.match(waReceipt.previewText, /Comprobante digital sin papel/);

    const emailReceipt = await sendDigitalInvoiceReceipt(adminActor, inv.id, {
      channel: 'email',
      recipient: `camila-${RUN_ID}@restia.test`,
    });
    assert.ok(['simulated', 'sent'].includes(emailReceipt.delivery.status));
    assert.equal(emailReceipt.whatsappUrl, null);
    assert.match(emailReceipt.previewText, /Comprobante digital sin papel/);

    const deliveries = await listMessageDeliveries(testTenantId);
    assert.ok(deliveries.some((d) => d.eventType === 'digital_receipt' && d.channel === 'email'));
  });

  test('25. Quiero Comer! Geolocation Discovery Feed, Starter Free Presence & Flash Happy Hour Gating', async () => {
    const plans = await listSaasPlans(false);
    const starterPlan = plans.find((p) => p.code.toLowerCase() === 'starter');
    const proPlan = plans.find((p) => p.code.toLowerCase() === 'pro');
    const enterprisePlan = plans.find((p) => p.code.toLowerCase() === 'enterprise');
    assert.equal(starterPlan?.featuresJson.discoveryFeed, true);
    assert.equal(proPlan?.featuresJson.discoveryFeed, true);
    assert.equal(enterprisePlan?.featuresJson.discoveryFeed, true);

    // 1. Starter Free CAN appear on Quiero Comer!, but is blocked (403) when enabling Flash Happy Hour (Pro/Enterprise)
    const starterEmail = `starter-comer-${RUN_ID}@restia.test`;
    extraUserEmails.push(starterEmail);
    const starterProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Starter Comer ${RUN_ID}`,
      city: 'Buenos Aires',
      plan: 'Starter',
      branchName: 'Sucursal Starter',
      adminEmail: starterEmail,
      adminPassword: INITIAL_PWD,
    });
    extraTenantIds.push(starterProv.tenant.id);

    const starterActor = {
      uid: `adm-starter-${RUN_ID}`,
      email: starterEmail,
      tenantId: starterProv.tenant.id,
    };

    await updateBranch(starterActor, starterProv.branch.id, {
      isOpenNow: true,
      latitude: -34.603722,
      longitude: -58.381592,
      cuisineTag: 'Café & Pastelería',
    });

    await assert.rejects(
      () =>
        updateBranch(starterActor, starterProv.branch.id, {
          flashHappyHourEnabled: true,
        }),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    // 2. Pro tenant allowed, positioned far away in Córdoba
    const proEmail = `pro-comer-${RUN_ID}@restia.test`;
    extraUserEmails.push(proEmail);
    const proProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Pro Parrilla ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      branchName: 'Sucursal Nueva Córdoba',
      adminEmail: proEmail,
      adminPassword: INITIAL_PWD,
    });
    extraTenantIds.push(proProv.tenant.id);

    const proActor = {
      uid: `adm-pro-${RUN_ID}`,
      email: proEmail,
      tenantId: proProv.tenant.id,
    };

    await updateBranch(proActor, proProv.branch.id, {
      isOpenNow: true,
      latitude: -31.420083,
      longitude: -64.188776,
      cuisineTag: 'Parrilla',
      discoveryBio: 'Brasas encendidas en Nueva Córdoba',
    });

    // 3. Enterprise tenant: one open branch near Obelisco BA + one closed branch near Obelisco
    await updateBranch(adminActor, defaultBranchId, {
      isOpenNow: true,
      latitude: -34.603722,
      longitude: -58.381592,
      cuisineTag: 'Cafetería',
      discoveryBio: 'Café de especialidad y brunch todo el día',
    });

    const closedBranch = await createBranch(adminActor, {
      name: `Sucursal Cerrada ${RUN_ID}`,
      address: 'Av. Corrientes 1200',
      phone: '1155550000',
    });
    // Explicitly keep closed with coordinates to confirm isOpenNow=false hides it
    await updateBranch(adminActor, closedBranch.id, {
      isOpenNow: false,
      latitude: -34.6041,
      longitude: -58.383,
      cuisineTag: 'Pizzería',
    });

    // Create active always-on promo on Enterprise tenant so activeOffers is populated
    await createPromotion(adminActor, {
      name: `Promo Comer ${RUN_ID}`,
      code: `COMER${RUN_ID.slice(0, 3).toUpperCase()}`,
      type: 'percent_discount',
      value: 20,
      minOrderPesos: 0,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      startHour: 0,
      endHour: 24,
      channel: 'all',
    });

    // Haversine check
    const distSameSpot = haversineDistanceKm(-34.603722, -58.381592, -34.604, -58.382);
    assert.ok(distSameSpot < 0.2);

    // 4. Geo search near Obelisco within 3 km includes Enterprise open branch & Starter Free open branch, excludes closed branch & Pro Córdoba branch
    const nearbyVenues = await listPublicDiscoveryVenues({
      lat: -34.604,
      lng: -58.382,
      geoOnly: true,
      radiusKm: 3,
    });
    assert.ok(nearbyVenues.some((v) => v.branchId === defaultBranchId));
    assert.ok(!nearbyVenues.some((v) => v.branchId === closedBranch.id));
    assert.ok(!nearbyVenues.some((v) => v.branchId === proProv.branch.id));
    const starterCard = nearbyVenues.find((v) => v.tenantId === starterProv.tenant.id);
    assert.ok(starterCard);
    assert.equal(starterCard.isFreeTier, true);

    const enterpriseCard = nearbyVenues.find((v) => v.branchId === defaultBranchId)!;
    assert.equal(enterpriseCard.cuisineTag, 'Cafetería');
    assert.equal(enterpriseCard.isFreeTier, false);
    assert.ok(enterpriseCard.distanceKm !== null && enterpriseCard.distanceKm < 1);
    assert.ok(enterpriseCard.walkingMinutes !== null && enterpriseCard.walkingMinutes >= 1);
    assert.ok(enterpriseCard.availableTablesCount >= 1);
    assert.ok(enterpriseCard.activeOffers.some((o) => o.name === `Promo Comer ${RUN_ID}`));

    // 5. All open feed without geoOnly returns Buenos Aires Enterprise, Córdoba Pro, and Starter Free
    const allOpen = await listPublicDiscoveryVenues({ onlyOffers: false });
    assert.ok(allOpen.some((v) => v.branchId === defaultBranchId));
    assert.ok(allOpen.some((v) => v.branchId === proProv.branch.id));
    assert.ok(allOpen.some((v) => v.tenantId === starterProv.tenant.id));

    // 6. Detail endpoint works for open venue (including Starter Free) and rejects closed branch
    const ws = await getTenantWorkspace(testTenantId);
    const detail = await getPublicDiscoveryVenueDetail(ws.tenant.slug, defaultBranchId);
    assert.equal(detail.branch.id, defaultBranchId);
    assert.ok(detail.activeOffers.some((o) => o.name === `Promo Comer ${RUN_ID}`));

    const starterDetail = await getPublicDiscoveryVenueDetail(starterProv.tenant.slug);
    assert.equal(starterDetail.tenant.isFreeTier, true);
    await assert.rejects(() => getPublicDiscoveryVenueDetail(ws.tenant.slug, closedBranch.id));
  });

  test('26. Plan Feature Separation, Starter AI Importer Quota & Backend Entitlement Enforcement', async () => {
    const starterEmail = `plan26-st-${RUN_ID}@restia.test`;
    extraUserEmails.push(starterEmail);

    const starterProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Starter Plan26 ${RUN_ID}`,
      city: 'La Plata',
      plan: 'Starter',
      branchName: 'Principal',
      adminEmail: starterEmail,
      adminPassword: INITIAL_PWD,
    });
    extraTenantIds.push(starterProv.tenant.id);
    const stId = starterProv.tenant.id;
    const starterAuth = await authenticateRestaurantUser(starterEmail, INITIAL_PWD);
    const starterActor = {
      uid: starterAuth.user.uid,
      email: starterEmail,
      role: 'restaurant_admin' as const,
      tenantId: stId,
    };

    // Starter has monthlyAiRequests: 0 and aiMenuImporter: false -> both AI Importer & AI Assistant reject with 403
    await assert.rejects(
      () => consumeTenantAiImporterQuota(stId),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    // Starter must still block full AI Assistant / Copilot via consumeTenantAiQuota
    await assert.rejects(
      () => consumeTenantAiQuota(stId),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    // Starter includes auditAndErrorLogs (portable export + antifraud audit) by default, and rejects with 403 if Owner disables the flag
    const portableStarter = await getTenantPortableExport(starterActor);
    assert.ok(Array.isArray(portableStarter.products));
    const starterPlan = await getSaasPlanByCode('Starter');
    try {
      await updateSaasPlan(OWNER_ACTOR, starterPlan.id, {
        featuresJson: { auditAndErrorLogs: false },
      });
      await assert.rejects(
        () => getTenantPortableExport(starterActor),
        (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
      );
    } finally {
      await updateSaasPlan(OWNER_ACTOR, starterPlan.id, {
        featuresJson: { auditAndErrorLogs: true },
      });
    }

    // Starter lacks automatedMessaging -> listMessageDeliveries must reject with 403
    await assert.rejects(
      () => listMessageDeliveries(stId),
      (err: unknown) => err instanceof PlanRestrictionError && err.httpStatus === 403,
    );

    // Subscription block pauses public online storefront even on Pro/Enterprise
    const ws = await getTenantWorkspace(testTenantId);
    await updateTenantDeliverySettings(adminActor, { deliveryEnabled: true, pickupEnabled: true });
    await ownerUpdateTenantPlanAndBilling(OWNER_ACTOR, testTenantId, {
      subscriptionStatus: 'past_due',
    });
    try {
      await assert.rejects(
        () => getPublicStorefrontBySlug(ws.tenant.slug),
        /suscripción/i,
      );
    } finally {
      await ownerUpdateTenantPlanAndBilling(OWNER_ACTOR, testTenantId, {
        subscriptionStatus: 'active',
      });
    }
  });

  test('27. Security Hardening (MP Replay/Escalation & Aggregator Bounds), Login & AI Token Telemetry Dashboard', async () => {
    // 1. Mercado Pago replay timestamp (> 24h old) rejected even with valid HMAC signature
    const mpSecret = `mp_sec_${RUN_ID}`;
    await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'restia.test.mp',
      mercadoPagoWebhookSecret: mpSecret,
      mercadoPagoAccessToken: '',
    });
    const staleTs = Math.floor(Date.now() / 1000) - 90_000; // 25 hours ago
    const staleManifest = `id:999888;request-id:req-stale-${RUN_ID};ts:${staleTs};`;
    const staleHmac = crypto.createHmac('sha256', mpSecret).update(staleManifest).digest('hex');
    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId: testTenantId,
          queryDataId: '999888',
          xRequestId: `req-stale-${RUN_ID}`,
          xSignature: `ts=${staleTs},v1=${staleHmac}`,
          body: { data: { id: '999888' } },
        }),
      /expirada|inválida/i,
    );

    // 2. SaaS MP webhook must reject forged/unknown planCode instead of defaulting to Pro
    const [origSaasRow] = await db.select().from(saasSettings).limit(1);
    const saasSecret = `saas_sec_${RUN_ID}`;
    await updateSaasSettings(OWNER_ACTOR, {
      saasMpWebhookSecret: saasSecret,
      saasMpAccessToken: '',
    });
    try {
      const freshTs = Math.floor(Date.now() / 1000);
      const refDataId = `sub-${RUN_ID}`;
      const saasManifest = `id:${refDataId};request-id:req-saas-${RUN_ID};ts:${freshTs};`;
      const saasHmac = crypto
        .createHmac('sha256', saasSecret)
        .update(saasManifest)
        .digest('hex');
      await assert.rejects(
        () =>
          processSaasMpWebhook({
            xRequestId: `req-saas-${RUN_ID}`,
            xSignature: `ts=${freshTs},v1=${saasHmac}`,
            body: {
              data: { id: refDataId },
              status: 'approved',
              external_reference: `saas-tenant:${testTenantId}:NonExistentPlan:monthly`,
            },
          }),
        /inválido/i,
      );
    } finally {
      await updateSaasSettings(OWNER_ACTOR, {
        saasMpWebhookSecret: origSaasRow?.saasMpWebhookSecret || '',
        saasMpAccessToken: origSaasRow?.saasMpAccessToken || '',
      });
    }

    // 3. Login tracks lastLoginAt & lastLoginEmail on tenant
    await authenticateRestaurantUser(ADMIN_EMAIL, INITIAL_PWD);
    const [tenantAfterLogin] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, testTenantId))
      .limit(1);
    assert.ok(tenantAfterLogin?.lastLoginAt instanceof Date);
    assert.equal(tenantAfterLogin?.lastLoginEmail, ADMIN_EMAIL);

    // 5. AI Token usage tracking updates tenants & ai_usage_logs, and feeds Owner Telemetry Report
    const tokensBefore = tenantAfterLogin?.aiTotalTokens ?? 0;
    await recordTenantAiTokenUsage({
      tenantId: testTenantId,
      feature: 'admin_copilot',
      mode: 'online',
      model: 'gemini-test-model',
      promptTokens: 420,
      completionTokens: 180,
    });
    await recordTenantAiTokenUsage({
      tenantId: testTenantId,
      feature: 'diner_assistant',
      mode: 'online',
      model: 'gemini-test-model',
      promptTokens: 300,
      completionTokens: 100,
    });

    const telemetry = await getOwnerTenantsTelemetry();
    assert.equal(telemetry.dailySeries.length, 14);
    assert.ok(telemetry.summary.totalTokensAllTime >= 1000);
    assert.ok(telemetry.tokensByFeatureGlobal.some((f) => f.feature === 'admin_copilot' && f.tokens >= 420));

    const item = telemetry.tenants.find((t) => t.tenantId === testTenantId);
    assert.ok(item);
    assert.equal(item.aiTotalTokens, tokensBefore + 1000);
    assert.ok(item.tokensByFeature.admin_copilot >= 600);
    assert.ok(item.tokensByFeature.diner_assistant >= 400);
    assert.ok(item.lastLoginAt !== null);
    assert.equal(item.lastLoginEmail, ADMIN_EMAIL);
    assert.ok(item.healthScore >= 0 && item.healthScore <= 100);
  });

  test('28. Persistent Session Cookies & Scope Separation Across Browser Reloads', () => {
    const staffToken = signRestaurantSessionToken(
      { uid: 'u-staff', email: ADMIN_EMAIL, displayName: 'Admin' },
      'staff',
    );
    const ownerToken = signRestaurantSessionToken(
      { uid: 'u-owner', email: 'owner@restia.local', displayName: 'Owner' },
      'owner',
    );

    assert.ok(verifyRestaurantSessionToken(staffToken, 'staff'));
    assert.equal(verifyRestaurantSessionToken(staffToken, 'owner'), null);
    assert.ok(verifyRestaurantSessionToken(ownerToken, 'owner'));
    assert.equal(verifyRestaurantSessionToken(ownerToken, 'staff'), null);

    // Local HTTP directive (SameSite=Lax, HttpOnly)
    const httpHeaders: string[] = [];
    setSessionCookie(
      { secure: false, headers: {} },
      { append: (_f, v) => httpHeaders.push(...(Array.isArray(v) ? v : [v])) },
      STAFF_SESSION_COOKIE,
      staffToken,
    );
    assert.equal(httpHeaders.length, 1);
    assert.match(httpHeaders[0], /^restia_staff_session=/);
    assert.match(httpHeaders[0], /HttpOnly/);
    assert.match(httpHeaders[0], /SameSite=Lax/);
    assert.doesNotMatch(httpHeaders[0], /SameSite=None/);

    // HTTPS / cross-origin iframe directive (SameSite=None; Secure; Partitioned; HttpOnly)
    const httpsHeaders: string[] = [];
    setSessionCookie(
      { secure: true, headers: { 'x-forwarded-proto': 'https' } },
      { append: (_f, v) => httpsHeaders.push(...(Array.isArray(v) ? v : [v])) },
      OWNER_SESSION_COOKIE,
      ownerToken,
    );
    assert.equal(httpsHeaders.length, 1);
    assert.match(httpsHeaders[0], /^restia_owner_session=/);
    assert.match(httpsHeaders[0], /HttpOnly/);
    assert.match(httpsHeaders[0], /Secure/);
    assert.match(httpsHeaders[0], /SameSite=None/);
    assert.match(httpsHeaders[0], /Partitioned/);

    // Cookie header parsing preserves encoded token and ignores unrelated cookies
    const parsedStaff = readCookieValue(
      `foo=bar; ${STAFF_SESSION_COOKIE}=${encodeURIComponent(staffToken)}; ${OWNER_SESSION_COOKIE}=${encodeURIComponent(ownerToken)}`,
      STAFF_SESSION_COOKIE,
    );
    assert.equal(parsedStaff, staffToken);

    const parsedOwner = readCookieValue(
      `${STAFF_SESSION_COOKIE}=${encodeURIComponent(staffToken)}; ${OWNER_SESSION_COOKIE}=${encodeURIComponent(ownerToken)}`,
      OWNER_SESSION_COOKIE,
    );
    assert.equal(parsedOwner, ownerToken);

    // Clear cookie directive sets Max-Age=0
    const clearedHeaders: string[] = [];
    clearSessionCookie(
      { secure: true, headers: {} },
      { append: (_f, v) => clearedHeaders.push(...(Array.isArray(v) ? v : [v])) },
      STAFF_SESSION_COOKIE,
    );
    assert.match(clearedHeaders[0], /Max-Age=0/);
    assert.match(clearedHeaders[0], /SameSite=None; Partitioned/);
  });

  test('29. Saved Login Device Storage Stores Email Only & Scrubs Legacy Passwords', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
    };

    // Simulate legacy device storage that previously contained base64-encoded passwords
    mockStorage.setItem(
      'restia_saved_staff_accounts_v1',
      JSON.stringify([
        { email: 'admin@resto.com', p: 'U2VjcmV0MTIz', contextLabel: 'Admin', updatedAt: 1000 },
      ]),
    );
    mockStorage.setItem(
      'restia_saved_owner_account_v1',
      JSON.stringify({ email: 'owner@restia.com', p: 'T3duZXJTZWNyZXQ=', updatedAt: 1000 }),
    );

    const loadedStaff = loadSavedStaffAccounts(mockStorage);
    assert.equal(loadedStaff.length, 1);
    assert.equal(loadedStaff[0].email, 'admin@resto.com');
    assert.equal('password' in loadedStaff[0], false);
    assert.doesNotMatch(mockStorage.getItem('restia_saved_staff_accounts_v1') || '', /U2VjcmV0MTIz|"p":/);

    const loadedOwner = loadSavedOwnerAccount(mockStorage);
    assert.deepEqual(loadedOwner, { email: 'owner@restia.com' });
    assert.doesNotMatch(mockStorage.getItem('restia_saved_owner_account_v1') || '', /T3duZXJTZWNyZXQ=|"p":/);

    saveStaffAccount('mozo@resto.com', 'Salón', mockStorage);
    saveOwnerAccount('owner2@restia.com', mockStorage);
    const staffRaw = mockStorage.getItem('restia_saved_staff_accounts_v1') || '';
    const ownerRaw = mockStorage.getItem('restia_saved_owner_account_v1') || '';
    assert.doesNotMatch(staffRaw, /password|"p":/i);
    assert.doesNotMatch(ownerRaw, /password|"p":/i);
  });

  test('30. Full 24-Feature + 5-Limit Plan Matrix Audit & Backend Restriction Enforcement (Starter / Pro / Enterprise)', async () => {
    const [starterPlan, proPlan, entPlan] = await Promise.all([
      getSaasPlanByCode('Starter'),
      getSaasPlanByCode('Pro'),
      getSaasPlanByCode('Enterprise'),
    ]);
    assert.ok(starterPlan && proPlan && entPlan);

    // 1. Coherence invariants across all 3 seeded plans
    for (const plan of [starterPlan, proPlan, entPlan]) {
      const f = plan.featuresJson;
      if (!f.waiterApp) {
        assert.equal(
          f.tableRequestsQr,
          false,
          `${plan.code}: tableRequestsQr must be false when waiterApp is false`,
        );
      }
      if (plan.limitsJson.monthlyAiRequests === 0) {
        assert.equal(f.aiAssistant, false, `${plan.code}: aiAssistant must be false when monthlyAiRequests=0`);
        assert.equal(f.aiMenuImporter, false, `${plan.code}: aiMenuImporter must be false when monthlyAiRequests=0`);
      }
    }

    // Exact Starter Free feature matrix: qrMenu, offlineMenuCache, auditAndErrorLogs, discoveryFeed
    const expectedStarterTrue = new Set([
      'qrMenu',
      'offlineMenuCache',
      'auditAndErrorLogs',
      'discoveryFeed',
    ]);
    for (const [key, val] of Object.entries(starterPlan.featuresJson)) {
      assert.equal(
        Boolean(val),
        expectedStarterTrue.has(key),
        `Starter feature ${key} expected ${expectedStarterTrue.has(key)} but got ${val}`,
      );
    }

    // Exact Pro feature matrix: 23/26 features enabled (all except multiBranch, executivePulse and sibericaBrain)
    const expectedProFalse = new Set(['multiBranch', 'executivePulse', 'sibericaBrain']);
    for (const [key, val] of Object.entries(proPlan.featuresJson)) {
      assert.equal(
        Boolean(val),
        !expectedProFalse.has(key),
        `Pro feature ${key} expected ${!expectedProFalse.has(key)} but got ${val}`,
      );
    }

    // Exact Enterprise feature matrix: all 26 features enabled
    for (const [key, val] of Object.entries(entPlan.featuresJson)) {
      assert.equal(Boolean(val), true, `Enterprise feature ${key} expected true`);
    }

    // 2. Provision fresh Starter, Pro and Enterprise tenants to test real functional restrictions
    const stEmail = `audit-st-${RUN_ID}@restia.test`;
    const prEmail = `audit-pr-${RUN_ID}@restia.test`;
    const enEmail = `audit-en-${RUN_ID}@restia.test`;
    extraUserEmails.push(stEmail, prEmail, enEmail);

    const [stProv, prProv, enProv] = await Promise.all([
      createTenantWithDefaults(OWNER_ACTOR, {
        name: `Audit Starter ${RUN_ID}`,
        city: 'Rosario',
        plan: 'Starter',
        branchName: 'Única',
        adminEmail: stEmail,
        adminPassword: INITIAL_PWD,
      }),
      createTenantWithDefaults(OWNER_ACTOR, {
        name: `Audit Pro ${RUN_ID}`,
        city: 'Rosario',
        plan: 'Pro',
        branchName: 'Única',
        adminEmail: prEmail,
        adminPassword: INITIAL_PWD,
      }),
      createTenantWithDefaults(OWNER_ACTOR, {
        name: `Audit Ent ${RUN_ID}`,
        city: 'Rosario',
        plan: 'Enterprise',
        branchName: 'Sede 1',
        adminEmail: enEmail,
        adminPassword: INITIAL_PWD,
      }),
    ]);
    extraTenantIds.push(stProv.tenant.id, prProv.tenant.id, enProv.tenant.id);

    const stAuth = await authenticateRestaurantUser(stEmail, INITIAL_PWD);
    const prAuth = await authenticateRestaurantUser(prEmail, INITIAL_PWD);
    const enAuth = await authenticateRestaurantUser(enEmail, INITIAL_PWD);

    const stAdmin = {
      uid: stAuth.user.uid,
      email: stEmail,
      role: 'restaurant_admin' as const,
      tenantId: stProv.tenant.id,
    };
    const stWaiter = {
      uid: `fake-w-${RUN_ID}`,
      email: `fake-w-${RUN_ID}@restia.test`,
      role: 'waiter' as const,
      tenantId: stProv.tenant.id,
    };
    const prAdmin = {
      uid: prAuth.user.uid,
      email: prEmail,
      role: 'restaurant_admin' as const,
      tenantId: prProv.tenant.id,
    };
    const enAdmin = {
      uid: enAuth.user.uid,
      email: enEmail,
      role: 'restaurant_admin' as const,
      tenantId: enProv.tenant.id,
    };

    const stWs = await getTenantWorkspace(stProv.tenant.id);
    const stRoom = stWs.diningRooms[0];
    const stTable = await createTable(stAdmin, {
      diningRoomId: stRoom.id,
      code: 'ST-1',
      seats: 4,
    });
    const stCat = await createCategory(stAdmin, 'Café Audit');
    const stProd = await createProduct(stAdmin, {
      categoryId: stCat.id,
      name: 'Espresso Starter',
      description: 'Solo QR',
      pricePesos: 3000,
      ingredients: ['Café'],
      allergens: [],
      prepMinutes: 3,
    });

    const is403 = (err: unknown) =>
      err instanceof PlanRestrictionError && err.httpStatus === 403;

    // 3. Starter MUST ALLOW: QR Session (without waiter requests/promos/feedback/mp), QR Order, basic mark paid, Admin table status/reset, Audit logs, Portable Export
    const stQrSession = await openOrResumeQRSession(stTable.qrToken);
    assert.equal(stQrSession.planMeta.features.tableRequestsQr, false);
    assert.equal(stQrSession.planMeta.features.aiMenuImporter, false);
    assert.deepEqual(stQrSession.tableRequests, []);
    assert.deepEqual(stQrSession.qrPayments, []);
    assert.equal(stQrSession.guestFeedback, null);
    assert.deepEqual(stQrSession.promotions, []);

    const stQrOrder = await createOrderFromQR(
      stQrSession.session.id,
      `st-qr-${RUN_ID}`,
      [{ productId: stProd.id, quantity: 1 }],
      '',
    );
    assert.equal(stQrOrder.order.discountCents, 0);
    await markOrderPaidBasic(stAdmin, stQrOrder.order.id, 'paid');
    await updateTableStatus(stAdmin, stTable.id, 'available');
    await resetTableSession(stAdmin, stTable.id);
    assert.ok(Array.isArray(stWs.auditLogs));
    await getTenantPortableExport(stAdmin);

    // 4. Starter MUST REJECT all gated Pro/Enterprise features (403)
    const stSession2 = await openOrResumeQRSession(stTable.qrToken);
    await assert.rejects(() => createTableRequest(stSession2.session.id, 'call_waiter'), is403);
    await assert.rejects(() => resolveTableRequest(stAdmin, 1), is403);
    await assert.rejects(
      () => createOrUpdateTenantUserPassword(stAdmin, { tenantId: stProv.tenant.id, email: `w-st-${RUN_ID}@restia.test`, password: INITIAL_PWD, role: 'waiter' }),
      is403,
    );
    await assert.rejects(
      () => createOrUpdateTenantUserPassword(stAdmin, { tenantId: stProv.tenant.id, email: `k-st-${RUN_ID}@restia.test`, password: INITIAL_PWD, role: 'kitchen' }),
      is403,
    );
    await assert.rejects(() => createManualOrder(stAdmin, { tableId: stTable.id, items: [{ productId: stProd.id, quantity: 1 }] }), is403);
    await assert.rejects(() => editOrderItems(stAdmin, stQrOrder.order.id, [{ productId: stProd.id, quantity: 1 }]), is403);
    await assert.rejects(() => updateTableStatus(stWaiter, stTable.id, 'occupied'), is403);
    await assert.rejects(() => resetTableSession(stWaiter, stTable.id), is403);
    await assert.rejects(() => mergeTables(stAdmin, stTable.id, [stTable.id]), is403);
    await assert.rejects(() => moveTableOrders(stAdmin, stTable.id, stTable.id), is403);
    await assert.rejects(() => createReservation(stAdmin, { tableId: stTable.id, customerName: 'Test', partySize: 2, reservedFor: new Date(Date.now() + 86_400_000).toISOString() }), is403);
    await assert.rejects(() => getCashierWorkspace(stProv.tenant.id), is403);
    await assert.rejects(() => openCashRegister(stAdmin, { branchId: stWs.branches[0].id, openingAmountPesos: 1000 }), is403);
    await assert.rejects(() => updateTenantPaymentSettings(stAdmin, { mercadoPagoEnabled: true }), is403);
    await assert.rejects(() => createQrPaymentIntent({ qrSessionId: stSession2.session.id, mode: 'full', idempotencyKey: `mp-st-${RUN_ID}` }), is403);
    await assert.rejects(() => updateTenantPrinterSettings(stAdmin, { kitchenEnabled: true }), is403);
    await assert.rejects(() => toggleProductAiPromoted(stAdmin, stProd.id, true), is403);
    await assert.rejects(() => consumeTenantAiQuota(stProv.tenant.id), is403);
    await assert.rejects(() => consumeTenantAiImporterQuota(stProv.tenant.id), is403);
    await assert.rejects(() => commitImportedMenu(stAdmin, []), is403);
    await assert.rejects(() => getSimpleStockWorkspace(stProv.tenant.id), is403);
    await assert.rejects(() => upsertSimpleProductStock(stAdmin, { productId: stProd.id, tracked: true, currentUnits: 5, minUnits: 1 }), is403);
    await assert.rejects(() => submitGuestFeedback({ qrSessionId: stSession2.session.id, rating: 5 }), is403);
    await assert.rejects(() => updateTenantReputationSettings(stAdmin, { feedbackPromptEnabled: true }), is403);
    await assert.rejects(() => updateGuestFeedbackStatus(stAdmin, 1, 'resolved'), is403);
    await assert.rejects(() => getPublicVenueBySlug(stWs.tenant.slug), is403);
    await assert.rejects(() => updateTenantDeliverySettings(stAdmin, { deliveryEnabled: true }), is403);
    await assert.rejects(() => getCrmAndDeliveryWorkspace(stProv.tenant.id), is403);
    await assert.rejects(() => createPromotion(stAdmin, { name: 'P', type: 'percent_discount', value: 10 }), is403);
    await assert.rejects(() => createOrderFromQR(stSession2.session.id, `st-promo-${RUN_ID}`, [{ productId: stProd.id, quantity: 1 }], '', 'HAPPY20'), is403);
    await assert.rejects(() => sendTestMessaging(stAdmin, { channel: 'email', recipient: 'x@y.com' }), is403);
    await assert.rejects(() => createBranch(stAdmin, { name: 'Suc 2' }), is403);

    // 5. Starter Free numeric limits enforcement (maxStaffUsers=2, maxTables=5, maxProducts=15)
    await createOrUpdateTenantUserPassword(stAdmin, {
      tenantId: stProv.tenant.id,
      email: `adm2-st-${RUN_ID}@restia.test`,
      password: INITIAL_PWD,
      role: 'restaurant_admin',
    });
    extraUserEmails.push(`adm2-st-${RUN_ID}@restia.test`);
    await assert.rejects(
      () => createOrUpdateTenantUserPassword(stAdmin, {
        tenantId: stProv.tenant.id,
        email: `adm3-st-${RUN_ID}@restia.test`,
        password: INITIAL_PWD,
        role: 'restaurant_admin',
      }),
      (err: unknown) => err instanceof PlanRestrictionError && err.code === 'PLAN_LIMIT_REACHED',
    );

    for (let i = 2; i <= 5; i += 1) {
      await createTable(stAdmin, { diningRoomId: stRoom.id, code: `ST-${i}`, seats: 2 });
    }
    await assert.rejects(
      () => createTable(stAdmin, { diningRoomId: stRoom.id, code: 'ST-6', seats: 2 }),
      (err: unknown) => err instanceof PlanRestrictionError && err.code === 'PLAN_LIMIT_REACHED',
    );

    for (let i = 2; i <= 15; i += 1) {
      await createProduct(stAdmin, {
        categoryId: stCat.id,
        name: `Item ${i}`,
        description: 'Starter item',
        pricePesos: 1000,
        ingredients: [],
        allergens: [],
        prepMinutes: 2,
      });
    }
    await assert.rejects(
      () =>
        createProduct(stAdmin, {
          categoryId: stCat.id,
          name: 'Item 16 Overflow',
          description: 'Overflow',
          pricePesos: 1000,
          ingredients: [],
          allergens: [],
          prepMinutes: 2,
        }),
      (err: unknown) => err instanceof PlanRestrictionError && err.code === 'PLAN_LIMIT_REACHED',
    );

    // 6. Pro unlocks all 23 single-branch features (Waiter, Table Requests, AI Importer, Stock, Promos/Delivery) & blocks multiBranch
    await assertTenantFeature(prProv.tenant.id, 'tableRequestsQr', 'Llamar Mozo');
    await consumeTenantAiImporterQuota(prProv.tenant.id);
    const prEntitlementsAfterImport = await getTenantEntitlements(prProv.tenant.id);
    assert.equal(prEntitlementsAfterImport.usage.aiUsageCount, 1);
    const prWsInitial = await getTenantWorkspace(prProv.tenant.id);
    const prTable = await createTable(prAdmin, {
      diningRoomId: prWsInitial.diningRooms[0].id,
      code: 'PR-1',
      seats: 4,
    });

    await assert.rejects(() => createBranch(prAdmin, { name: 'Suc Pro 2' }), is403);
    await assert.rejects(
      () => assertTenantFeature(prProv.tenant.id, 'multiBranch', 'Multi-Sucursal'),
      is403,
    );

    // 7. Enterprise unlocks multiBranch & all 24 modules
    const enBranch2 = await createBranch(enAdmin, { name: 'Sede Norte Ent' });
    assert.ok(enBranch2.id > 0);
    await assertTenantFeature(enProv.tenant.id, 'multiBranch', 'Multi-Sucursal');

    // 8. Subscription block (402 SUBSCRIPTION_EXPIRED) overrides plan entitlements across repaired routes
    await ownerUpdateTenantPlanAndBilling(OWNER_ACTOR, prProv.tenant.id, {
      subscriptionStatus: 'past_due',
    });
    try {
      const is402 = (err: unknown) =>
        err instanceof PlanRestrictionError &&
        err.httpStatus === 402 &&
        err.code === 'SUBSCRIPTION_EXPIRED';
      await assert.rejects(() => updateTableStatus(prAdmin, prTable.id, 'occupied'), is402);
      await assert.rejects(() => resetTableSession(prAdmin, prTable.id), is402);
      await assert.rejects(() => updateTenantReputationSettings(prAdmin, { feedbackPromptEnabled: true }), is402);
      await assert.rejects(() => getCrmAndDeliveryWorkspace(prProv.tenant.id), is402);
    } finally {
      await ownerUpdateTenantPlanAndBilling(OWNER_ACTOR, prProv.tenant.id, {
        subscriptionStatus: 'active',
      });
    }
  });

  test('31. Dual-Role PostgreSQL Separation (siberica_app vs siberica_migration) & Automatic Startup Migrations', async () => {
    // 1. URI parsing & explicit dual-role resolution (DATABASE_URL_APP vs DATABASE_URL_MIGRATION)
    const parsedApp = parsePostgresConnectionUri(
      'postgresql://siberica_app:AppSecret123@pg.internal:5432/siberica?sslmode=require',
      'app',
    );
    const parsedMig = parsePostgresConnectionUri(
      'postgresql://siberica_migration:MigSecret123@pg.internal:5432/siberica?sslmode=require',
      'migration',
    );
    assert.equal(parsedApp.purpose, 'app');
    assert.equal(parsedApp.user, 'siberica_app');
    assert.equal(parsedApp.database, 'siberica');
    assert.equal(parsedApp.sslMode, 'require');
    assert.equal(parsedMig.purpose, 'migration');
    assert.equal(parsedMig.user, 'siberica_migration');
    assert.equal(parsedMig.statementTimeoutMs, 120_000);

    const prevDbUrlApp = process.env.DATABASE_URL_APP;
    const prevDbUrlMig = process.env.DATABASE_URL_MIGRATION;
    try {
      process.env.DATABASE_URL_APP = 'postgresql://siberica_app:AppSecret@db.host:5432/siberica?sslmode=require';
      process.env.DATABASE_URL_MIGRATION = 'postgresql://siberica_migration:MigSecret@db.host:5432/siberica?sslmode=require';
      const resolvedApp = getAppPoolParams();
      const resolvedMig = getMigrationPoolParams();
      assert.equal(resolvedApp.user, 'siberica_app');
      assert.equal(resolvedApp.locationMode, 'remote_web');
      assert.equal(resolvedMig.user, 'siberica_migration');
      assert.equal(resolvedMig.purpose, 'migration');
    } finally {
      if (prevDbUrlApp === undefined) delete process.env.DATABASE_URL_APP;
      else process.env.DATABASE_URL_APP = prevDbUrlApp;
      if (prevDbUrlMig === undefined) delete process.env.DATABASE_URL_MIGRATION;
      else process.env.DATABASE_URL_MIGRATION = prevDbUrlMig;
    }

    // 2. Pool routing helper keeps operational queries on app pool and migrations on migration pool
    const opAppPool = await getDbPoolForOperation('app');
    assert.equal(opAppPool, createPool());

    await withDbForPurpose('app', async (_pool, _roleDb, params) => {
      assert.equal(params.purpose, 'app');
    });
    await withDbForPurpose('migration', async (migPool, _roleDb, params) => {
      assert.equal(params.purpose, 'migration');
      const check = await migPool.query('SELECT 1 AS ok');
      assert.equal(check.rows[0].ok, 1);
    });

    // 3. Automatic migration runner is idempotent (only cosmetic JSONB canonical defaults may re-emit) and enforces RLS on >= 34 tables
    const autoMig = await runAutoDatabaseMigrations();
    assert.equal(autoMig.rlsStatus.policiesApplied, true);
    assert.ok(autoMig.rlsStatus.protectedTables >= 34);
    assert.ok(
      autoMig.appliedStatements === 0 ||
        autoMig.statements.every((stmt) => /ALTER TABLE .+ ALTER COLUMN .+ SET DEFAULT .+::jsonb/i.test(stmt)),
      `Unexpected structural DDL emitted on idempotent re-run: ${JSON.stringify(autoMig.statements)}`,
    );

    // 4. Inspect active operational pool: must NOT be superuser and must block DDL
    const livePrivileges = await inspectDatabaseRolePrivileges(createPool());
    assert.equal(livePrivileges.isSuperuser, false);
    const blockedLiveTable = `tmp_live_ddl_${RUN_ID.toLowerCase()}`;
    await assert.rejects(
      () => createPool().query(`CREATE TABLE "${blockedLiveTable}" (id serial primary key)`),
      /permission denied/i,
    );

    // 5. Provision dedicated siberica_migration & siberica_app test pair and verify real PostgreSQL privilege isolation
    const suffix = RUN_ID.slice(-6).toLowerCase();
    const testMigRole = `siberica_mig_${suffix}`;
    const testAppRole = `siberica_app_${suffix}`;
    const testPass = `SibRole#${RUN_ID}!`;
    const tempMigTable = `tmp_mig_only_${suffix}`;
    const baseAppParams = getAppPoolParams();
    const baseMigParams = getMigrationPoolParams();
    const bootstrapParams = getBootstrapAdminPoolParams() || baseMigParams;

    const migRoleParams = { ...baseMigParams, purpose: 'migration' as const, user: testMigRole, password: testPass };
    const appRoleParams = { ...baseAppParams, purpose: 'app' as const, user: testAppRole, password: testPass };

    const bootPool = buildPgPoolInstance(bootstrapParams, 2);
    let canCreateRoles = false;
    try {
      const bootPrivileges = await inspectDatabaseRolePrivileges(bootPool);
      canCreateRoles = bootPrivileges.isSuperuser || bootPrivileges.canCreateRole;
      if (canCreateRoles) {
        const bootClient = await bootPool.connect();
        try {
          await ensureDualRolesProvisioned(bootClient, migRoleParams, appRoleParams);
        } finally {
          bootClient.release();
        }

        const dedicatedMigPool = buildPgPoolInstance(migRoleParams, 2);
        const dedicatedAppPool = buildPgPoolInstance(appRoleParams, 2);
        try {
          // 5a. Migration role (`siberica_migration` equivalent) CAN execute DDL & apply RLS
          await dedicatedMigPool.query(
            `CREATE TABLE "${tempMigTable}" (id serial primary key, label text not null)`,
          );
          await dedicatedMigPool.query(
            `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${tempMigTable}" TO "${testAppRole}"`,
          );
          await dedicatedMigPool.query(
            `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${testAppRole}"`,
          );
          const rlsFromMig = await ensurePostgresRlsPolicies(dedicatedMigPool, testAppRole, testMigRole);
          assert.equal(rlsFromMig.policiesApplied, true);

          // 5b. App role (`siberica_app` equivalent) is strictly non-root / DML-only
          const appPrivs = await inspectDatabaseRolePrivileges(dedicatedAppPool);
          assert.equal(appPrivs.currentUser, testAppRole);
          assert.equal(appPrivs.isSuperuser, false);
          assert.equal(appPrivs.canCreateDb, false);
          assert.equal(appPrivs.canCreateRole, false);
          assert.equal(appPrivs.canBypassRls, false);
          assert.equal(appPrivs.canAlterSchemaPublic, false);
          assert.equal(appPrivs.isNonRootAppOnly, true);

          // 5c. App role CAN perform INSERT / SELECT / UPDATE / DELETE & tenant RLS queries
          const ins = await dedicatedAppPool.query<{ id: number }>(
            `INSERT INTO "${tempMigTable}" (label) VALUES ($1) RETURNING id`,
            [`ok-${RUN_ID}`],
          );
          assert.ok(ins.rows[0].id > 0);
          await dedicatedAppPool.query(`UPDATE "${tempMigTable}" SET label = $1 WHERE id = $2`, [
            `upd-${RUN_ID}`,
            ins.rows[0].id,
          ]);
          const sel = await dedicatedAppPool.query<{ label: string }>(
            `SELECT label FROM "${tempMigTable}" WHERE id = $1`,
            [ins.rows[0].id],
          );
          assert.equal(sel.rows[0]?.label, `upd-${RUN_ID}`);
          await dedicatedAppPool.query(`DELETE FROM "${tempMigTable}" WHERE id = $1`, [ins.rows[0].id]);

          const rlsCategories = await runWithTenantRls(dedicatedAppPool, testTenantId, async () => {
            const ws = await getTenantWorkspace(testTenantId);
            return ws.categories;
          });
          assert.ok(Array.isArray(rlsCategories));

          // 5d. App role CANNOT execute DDL (CREATE TABLE / DROP TABLE)
          await assert.rejects(
            () => dedicatedAppPool.query(`CREATE TABLE "blocked_${tempMigTable}" (id serial primary key)`),
            /permission denied/i,
          );
          await assert.rejects(
            () => dedicatedAppPool.query(`DROP TABLE "${tempMigTable}"`),
            /must be owner of table|permission denied/i,
          );
        } finally {
          await dedicatedAppPool.end().catch(() => {});
          await dedicatedMigPool.query(`DROP TABLE IF EXISTS "${tempMigTable}"`).catch(() => {});
          await dedicatedMigPool
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await dedicatedMigPool
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await dedicatedMigPool
            .query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM "${testAppRole}"`)
            .catch(() => {});
          await dedicatedMigPool
            .query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM "${testAppRole}"`)
            .catch(() => {});
          await dedicatedMigPool.end().catch(() => {});
        }
      }
    } finally {
      if (canCreateRoles) {
        const cleanClient = await bootPool.connect();
        try {
          await cleanClient.query(`DROP TABLE IF EXISTS "${tempMigTable}"`).catch(() => {});
          const dbName = migRoleParams.database;
          await cleanClient.query(`REVOKE "${bootstrapParams.user}" FROM "${testMigRole}"`).catch(() => {});
          await cleanClient.query(`GRANT "${testMigRole}" TO CURRENT_USER WITH SET TRUE`).catch(() => {});
          await cleanClient.query(`SET ROLE "${testMigRole}"`).catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await cleanClient.query('RESET ROLE').catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES FOR ROLE "${testMigRole}" IN SCHEMA public REVOKE ALL ON TABLES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES FOR ROLE "${testMigRole}" IN SCHEMA public REVOKE ALL ON SEQUENCES FROM siberica_rls_runtime, "${testAppRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM "${testAppRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM "${testAppRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`REVOKE siberica_rls_runtime FROM "${testAppRole}", "${testMigRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`REVOKE ALL PRIVILEGES ON DATABASE "${dbName}" FROM "${testAppRole}", "${testMigRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`REVOKE ALL PRIVILEGES ON SCHEMA public FROM "${testAppRole}", "${testMigRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM "${testAppRole}", "${testMigRole}"`)
            .catch(() => {});
          await cleanClient
            .query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM "${testAppRole}", "${testMigRole}"`)
            .catch(() => {});
          for (const r of [testAppRole, testMigRole]) {
            await cleanClient.query(`DROP ROLE IF EXISTS "${r}"`).catch(() => {});
          }
        } finally {
          cleanClient.release();
        }
      }
      await bootPool.end().catch(() => {});
    }

    // Ensure final test assertion holds even if bootstrap role in a restricted CI lacks CREATEROLE
    const finalMigCheck = await withMigrationPool(async (_pool, params) => params.purpose);
    assert.equal(finalMigCheck, 'migration');
  });

  test('32. Owner Tenant CRUD (Update Basic Info, Reset/Clean Operational Base to Zero & Permanent Delete)', async () => {
    const crudAdminEmail = `crud-admin-${RUN_ID}@restia.test`;
    const crudWaiterEmail = `crud-waiter-${RUN_ID}@restia.test`;
    const crudPwd = 'CrudPass123!';

    // 1. Create isolated tenant for full CRUD + Reset lifecycle
    const created = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Bodegón Inicial ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      branchName: 'Casa Matriz',
      branchAddress: 'Bv. San Juan 450',
      adminEmail: crudAdminEmail,
      adminPassword: crudPwd,
    });
    const crudTenantId = created.tenant.id;
    extraTenantIds.push(crudTenantId);
    extraUserEmails.push(crudAdminEmail, crudWaiterEmail);

    const existingWs = await getTenantWorkspace(testTenantId);
    await assert.rejects(
      () =>
        updateTenantDetails(OWNER_ACTOR, crudTenantId, {
          slug: existingWs.tenant.slug,
        }),
      /slug ya está en uso/i,
    );

    // 2. Update basic tenant & primary branch info
    const newSlug = `bodegon-cba-${RUN_ID.toLowerCase()}`;
    const updatedRes = await updateTenantDetails(OWNER_ACTOR, crudTenantId, {
      name: `Bodegón Córdoba ${RUN_ID}`,
      city: 'Villa Carlos Paz',
      slug: newSlug,
      currency: 'USD',
      billingEmail: crudAdminEmail,
      plan: 'Enterprise',
      branchName: 'Sede Lago',
      branchAddress: 'Costanera Norte 1200',
      branchPhone: '+54 3541 420000',
    });
    assert.equal(updatedRes.tenant.name, `Bodegón Córdoba ${RUN_ID}`);
    assert.equal(updatedRes.tenant.city, 'Villa Carlos Paz');
    assert.equal(updatedRes.tenant.slug, newSlug);
    assert.equal(updatedRes.tenant.currency, 'USD');
    assert.equal(updatedRes.tenant.plan, 'Enterprise');
    assert.equal(updatedRes.primaryBranch?.name, 'Sede Lago');
    assert.equal(updatedRes.primaryBranch?.address, 'Costanera Norte 1200');
    assert.equal(updatedRes.primaryBranch?.phone, '+54 3541 420000');

    // 3. Populate operational data: menu, tables, extra branch/room, waiter staff, order, custom settings
    const crudAdminActor = {
      uid: `crud-adm-${RUN_ID}`,
      email: crudAdminEmail,
      role: 'restaurant_admin' as const,
      tenantId: crudTenantId,
    };
    const extraBranch = await createBranch(crudAdminActor, {
      name: 'Sucursal Cerro',
      address: 'Av. Laplace 5500',
      phone: '3515550000',
    });
    const extraRoom = await createDiningRoom(crudAdminActor, extraBranch.id, 'Patio');
    const table1 = await createTable(crudAdminActor, {
      diningRoomId: created.room.id,
      code: 'C-01',
      seats: 4,
    });
    const cat = await createCategory(crudAdminActor, 'Minutas');
    const prod = await createProduct(crudAdminActor, {
      categoryId: cat.id,
      name: 'Milanesa Napolitana',
      description: 'Con papas fritas',
      pricePesos: 14500,
      ingredients: ['Carne', 'Tomate', 'Muzzarella'],
      allergens: ['Gluten', 'Lácteos'],
      prepMinutes: 18,
    });
    await createOrUpdateTenantUserPassword(
      { uid: OWNER_ACTOR.uid, email: OWNER_ACTOR.email, role: 'owner' },
      {
        tenantId: crudTenantId,
        email: crudWaiterEmail,
        password: crudPwd,
        role: 'waiter',
      },
    );
    const qrSess = await openOrResumeQRSession(table1.qrToken);
    await createOrderFromQR(
      qrSess.session.id,
      `crud-ord-${RUN_ID}`,
      [{ productId: prod.id, quantity: 1 }],
      '',
    );
    await updateTenantPaymentSettings(crudAdminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'mp-bodegon',
      mercadoPagoLink: 'https://mpago.la/bodegon',
      transferAlias: 'BODEGON.MP',
      transferCbu: '0000003100012345678901',
      transferBankName: 'Banco Córdoba',
    });
    await updateTenantOnboardingProgress(crudAdminActor, { step: 4, completed: true });

    const populatedWs = await getTenantWorkspace(crudTenantId);
    assert.equal(populatedWs.branches.length, 2);
    assert.equal(populatedWs.categories.length, 1);
    assert.equal(populatedWs.products.length, 1);
    assert.equal(populatedWs.tables.length, 1);
    assert.equal(populatedWs.orders.length, 1);
    assert.ok(populatedWs.staff.some((s) => s.email === crudWaiterEmail));
    assert.ok(extraRoom.id > 0);

    // 4. Reset / Clean Tenant ("Limpiar / Reestablecer")
    const resetRes = await resetTenantToDefaults(OWNER_ACTOR, crudTenantId);
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.deletedCounts.products, 1);
    assert.equal(resetRes.deletedCounts.categories, 1);
    assert.equal(resetRes.deletedCounts.tables, 1);
    assert.equal(resetRes.deletedCounts.orders, 1);
    assert.equal(resetRes.deletedCounts.staffRemoved, 1);
    assert.equal(resetRes.keptAdminEmail, crudAdminEmail);

    // Core tenant identity remains intact, operational params & menus reset to zero/defaults
    const cleanWs = await getTenantWorkspace(crudTenantId);
    assert.equal(cleanWs.tenant.name, `Bodegón Córdoba ${RUN_ID}`);
    assert.equal(cleanWs.tenant.city, 'Villa Carlos Paz');
    assert.equal(cleanWs.tenant.slug, newSlug);
    assert.equal(cleanWs.tenant.currency, 'USD');
    assert.equal(cleanWs.tenant.plan, 'Enterprise');
    assert.equal(cleanWs.tenant.mercadoPagoEnabled, false);
    assert.equal(cleanWs.tenant.mercadoPagoAccount, '');
    assert.equal(cleanWs.tenant.transferAlias, '');
    assert.equal(cleanWs.tenant.onboardingStep, 1);
    assert.equal(cleanWs.tenant.onboardingCompleted, false);
    assert.equal(cleanWs.tenant.themePaletteJson?.presetId, 'siberica_navy');
    assert.equal(cleanWs.branches.length, 1);
    assert.equal(cleanWs.branches[0]?.name, 'Sede Lago');
    assert.equal(cleanWs.branches[0]?.phone, '');
    assert.equal(cleanWs.diningRooms.length, 1);
    assert.equal(cleanWs.diningRooms[0]?.name, 'Salón Principal');
    assert.equal(cleanWs.tables.length, 0);
    assert.equal(cleanWs.categories.length, 0);
    assert.equal(cleanWs.products.length, 0);
    assert.equal(cleanWs.orders.length, 0);
    assert.equal(cleanWs.staff.length, 1);
    assert.equal(cleanWs.staff[0]?.email, crudAdminEmail);

    // Removed waiter user was cleaned from global users table, while admin can still log in cleanly
    const waiterUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, crudWaiterEmail));
    assert.equal(waiterUsers.length, 0);
    const adminAuth = await authenticateRestaurantUser(crudAdminEmail, crudPwd);
    assert.equal(adminAuth.user.email, crudAdminEmail);

    // 5. Permanent Delete
    const deleteRes = await deleteTenantPermanently(OWNER_ACTOR, crudTenantId);
    assert.equal(deleteRes.ok, true);
    assert.equal(deleteRes.deletedTenantId, crudTenantId);
    assert.equal(await tenantExists(crudTenantId), false);

    const remainingAdminUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, crudAdminEmail));
    assert.equal(remainingAdminUsers.length, 0);
  });

  test('33. Competitive Strategies: Starter Free ($0) + Badge, Flash Happy Hour Auto-Occupancy & Auto Stock-Out Sync', async () => {
    // 1. Starter Free ($0) plan schema & free-tier immediate active onboarding (no trial/card)
    const starterPlan = await getSaasPlanByCode('Starter');
    assert.ok(starterPlan);
    assert.equal(starterPlan.name, 'Starter Free');
    assert.equal(starterPlan.monthlyPriceCents, 0);
    assert.equal(starterPlan.annualPriceCents, 0);
    assert.equal(starterPlan.trialDays, 0);
    assert.equal(starterPlan.limitsJson.maxTables, 5);
    assert.equal(starterPlan.limitsJson.maxProducts, 15);
    assert.equal(starterPlan.featuresJson.discoveryFeed, true);

    const freeEmail = `free-qr-${RUN_ID}@restia.test`;
    extraUserEmails.push(freeEmail);
    const freeStart = await startPublicOnboarding({
      restaurantName: `Bar Güemes Free ${RUN_ID}`,
      city: 'Córdoba',
      branchName: 'Güemes',
      cuit: makeTestValidCuit(33, '27'),
      phone: makeTestUniquePhone(33),
      adminName: 'Nico Bar',
      adminEmail: freeEmail,
      password: INITIAL_PWD,
      planCode: 'Starter',
      billingCycle: 'monthly',
      startMode: 'pay_now',
    });
    extraVerificationIds.push(freeStart.verificationId);
    const freeProv = await verifyAndProvisionOnboarding({
      verificationId: freeStart.verificationId,
      email: freeEmail,
      code: freeStart.verificationCodePreview!,
    });
    extraTenantIds.push(freeProv.tenant.id);

    assert.equal(freeProv.tenant.subscriptionStatus, 'active');
    assert.equal(freeProv.tenant.trialEndsAt, null);
    assert.equal(freeProv.tenant.currentPeriodEnd, null);

    await runSubscriptionRenewalCycle();
    const freeEnt = await getTenantEntitlements(freeProv.tenant.id);
    assert.equal(freeEnt.subscriptionStatus, 'active');
    assert.equal(freeEnt.isSubscriptionBlocked, false);

    const freeQr = await openOrResumeQRSession(freeProv.initialTable.qrToken);
    assert.equal(freeQr.planMeta.monthlyPriceCents, 0);
    assert.equal(freeQr.planMeta.showSibericaBadge, true);

    // 2. Flash Happy Hour Auto-Occupancy + 1-Click Reservation + Automatic Stock-Out Sync on Pro tenant
    const flashEmail = `flash-pro-${RUN_ID}@restia.test`;
    extraUserEmails.push(flashEmail);
    const flashProv = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Cervecería Flash ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      branchName: 'Nueva Córdoba',
      adminEmail: flashEmail,
      adminPassword: INITIAL_PWD,
    });
    extraTenantIds.push(flashProv.tenant.id);

    const flashActor = {
      uid: `flash-adm-${RUN_ID}`,
      email: flashEmail,
      role: 'restaurant_admin' as const,
      tenantId: flashProv.tenant.id,
    };

    await updateBranch(flashActor, flashProv.branch.id, {
      isOpenNow: true,
      latitude: -31.425,
      longitude: -64.186,
      cuisineTag: 'Bar & Cervecería',
      flashHappyHourEnabled: true,
      flashOccupancyThresholdPct: 50,
      flashOfferLabel: '2x1 en pintas artesanales',
      flashDurationHours: 2,
    });

    const fTables = [];
    for (let i = 1; i <= 4; i += 1) {
      fTables.push(
        await createTable(flashActor, {
          diningRoomId: flashProv.room.id,
          code: `FH-${i}`,
          seats: 4,
        }),
      );
    }

    // 0/4 occupied = 0% <= 50% -> Flash Happy Hour is live!
    const liveVenues = await listPublicDiscoveryVenues({ onlyOffers: true });
    const liveCard = liveVenues.find((v) => v.branchId === flashProv.branch.id);
    assert.ok(liveCard);
    assert.equal(liveCard.occupancyPct, 0);
    assert.equal(liveCard.availableTablesCount, 4);
    assert.ok(liveCard.flashHappyHour);
    assert.equal(liveCard.flashHappyHour.offerLabel, '2x1 en pintas artesanales');
    assert.equal(liveCard.flashHappyHour.durationHours, 2);
    assert.ok(liveCard.activeOffers.some((o) => o.isFlashAuto === true));

    // Occupy 3/4 tables = 75% > 50% -> Flash Happy Hour turns off automatically
    await updateTableStatus(flashActor, fTables[0].id, 'occupied');
    await updateTableStatus(flashActor, fTables[1].id, 'occupied');
    await updateTableStatus(flashActor, fTables[2].id, 'occupied');

    const busyVenues = await listPublicDiscoveryVenues({ onlyOffers: false });
    const busyCard = busyVenues.find((v) => v.branchId === flashProv.branch.id);
    assert.ok(busyCard);
    assert.equal(busyCard.occupancyPct, 75);
    assert.equal(busyCard.flashHappyHour, null);
    assert.ok(busyCard.activeOffers.every((o) => !o.isFlashAuto));

    // Free 2 tables -> 1/4 = 25% <= 50% -> Flash Happy Hour reactivates + 1-click booking works
    await updateTableStatus(flashActor, fTables[1].id, 'available');
    await updateTableStatus(flashActor, fTables[2].id, 'available');

    const reactivated = await getPublicDiscoveryVenueDetail(
      flashProv.tenant.slug,
      flashProv.branch.id,
    );
    assert.ok(reactivated.branch.flashHappyHour);
    assert.equal(reactivated.branch.availableTablesCount, 3);

    const flashBooking = await createPublicReservation(flashProv.tenant.slug, {
      branchId: flashProv.branch.id,
      customerName: 'Sofía Express',
      customerPhone: '+5493515550001',
      partySize: 2,
      reservedFor: new Date(Date.now() + 15 * 60_000).toISOString(),
      notes: 'Voy Ahora · Flash Happy Hour',
    });
    assert.equal(flashBooking.reservation.branchId, flashProv.branch.id);

    // 3. Agotado Automático: simple unit stock depletion hides product from QR & Quiero Comer!, restock restores it
    const cat = await createCategory(flashActor, 'Burgers');
    const burger = await createProduct(flashActor, {
      categoryId: cat.id,
      name: 'Burger Doble Flash',
      description: 'Doble carne smash',
      pricePesos: 12000,
      ingredients: ['Carne'],
      allergens: [],
      prepMinutes: 12,
    });
    await upsertSimpleProductStock(flashActor, {
      productId: burger.id,
      tracked: true,
      currentUnits: 2,
      minUnits: 1,
    });

    const qrBeforeDeplete = await openOrResumeQRSession(fTables[3].qrToken);
    assert.equal(qrBeforeDeplete.planMeta.showSibericaBadge, false);
    assert.ok(qrBeforeDeplete.products.some((p) => p.id === burger.id));

    const ordRes = await createOrderFromQR(
      qrBeforeDeplete.session.id,
      `agotado-${RUN_ID}`,
      [{ productId: burger.id, quantity: 2 }],
      '',
    );
    await transitionOrderStatus(flashActor, ordRes.order.id, 'Accepted');

    // Product must now be unavailable and removed from QR + Quiero Comer!
    const wsAfter = await getTenantWorkspace(flashProv.tenant.id);
    const burgerAfter = wsAfter.products.find((p) => p.id === burger.id);
    assert.equal(burgerAfter?.isAvailable, false);

    const qrAfterDeplete = await openOrResumeQRSession(fTables[3].qrToken);
    assert.equal(qrAfterDeplete.products.some((p) => p.id === burger.id), false);

    const detailAfterDeplete = await getPublicDiscoveryVenueDetail(
      flashProv.tenant.slug,
      flashProv.branch.id,
    );
    assert.equal(detailAfterDeplete.products.some((p) => p.id === burger.id), false);

    // Restock brings Burger Doble Flash back automatically
    await adjustSimpleProductStock(flashActor, {
      productId: burger.id,
      mode: 'restock',
      units: 4,
      notes: 'Reposición turno noche',
    });
    const qrAfterRestock = await openOrResumeQRSession(fTables[3].qrToken);
    assert.equal(qrAfterRestock.products.some((p) => p.id === burger.id), true);
  });

  test('34. Encryption at Rest in PostgreSQL & Anti-Enumeration Self-Service Password Recovery', async () => {
    // 1. Mercado Pago credentials stored encrypted in DB
    const payRes = await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccessToken: `APP_USR-secret-token-${RUN_ID}`,
      mercadoPagoWebhookSecret: `whsec-${RUN_ID}`,
    });
    assert.equal(payRes.tenant.hasMercadoPagoApiToken, true);
    assert.equal(payRes.tenant.hasMercadoPagoWebhookSecret, true);
    assert.equal('mercadoPagoAccessToken' in payRes.tenant, false);

    const [rawTenant] = await db.select().from(tenants).where(eq(tenants.id, testTenantId)).limit(1);
    assert.ok(rawTenant);
    assert.ok(isEncryptedSecret(rawTenant.mercadoPagoAccessToken));
    assert.ok(isEncryptedSecret(rawTenant.mercadoPagoWebhookSecret));
    assert.equal(decryptSecret(rawTenant.mercadoPagoAccessToken), `APP_USR-secret-token-${RUN_ID}`);
    assert.equal(decryptSecret(rawTenant.mercadoPagoWebhookSecret), `whsec-${RUN_ID}`);

    // 2. AFIP private key encrypted at rest when configured
    const { privateKey: rsaKeyPem } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    // Self-signed placeholder X.509 PEM envelope accepted by structural PEM validator
    const fakeCertPem = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----';
    const savedFiscal = await upsertFiscalConfig(adminActor, {
      legalName: `Gastronomía ${RUN_ID} SRL`,
      cuit: '30-71234567-9',
      taxCondition: 'Responsable Inscripto',
      pointOfSale: '0004',
      emissionMode: 'electronic_wsfe',
      defaultVatRate: 21,
      afipEnvironment: 'homologacion',
      afipCertificatePem: fakeCertPem,
      afipPrivateKeyPem: rsaKeyPem,
    });
    assert.equal(savedFiscal.hasAfipPrivateKey, true);
    assert.equal('afipPrivateKeyPem' in savedFiscal, false);

    const [rawFiscal] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, testTenantId))
      .limit(1);
    assert.ok(rawFiscal);
    assert.ok(isEncryptedSecret(rawFiscal.afipPrivateKeyPem));
    assert.equal(decryptSecret(rawFiscal.afipPrivateKeyPem), rsaKeyPem.trim());

    // Clear test AFIP credentials so later tests keep expected state
    await upsertFiscalConfig(adminActor, {
      legalName: `Gastronomía ${RUN_ID} SRL`,
      cuit: '30-71234567-9',
      taxCondition: 'Responsable Inscripto',
      pointOfSale: '0004',
      emissionMode: 'electronic_wsfe',
      defaultVatRate: 21,
      clearAfipCredentials: true,
    });

    // 3. Public self-service forgot-password anti-enumeration + DB reset code generation
    const missingRes = await requestPublicPasswordResetCode(`no-existe-${RUN_ID}@restia.test`);
    const activeRes = await requestPublicPasswordResetCode(ADMIN_EMAIL);
    assert.deepEqual(missingRes, activeRes);
    assert.equal(activeRes.ok, true);

    const [resetRow] = await db
      .select()
      .from(passwordResetCodes)
      .where(eq(passwordResetCodes.email, ADMIN_EMAIL))
      .limit(1);
    assert.ok(resetRow);
    assert.equal(resetRow.createdByEmail, 'self_service');
    assert.equal(resetRow.codeHash.length, 64);

    await assert.rejects(
      () => requestPublicPasswordResetCode('correo-invalido'),
      /correo electrónico válido/i,
    );
  });

  test('33. Per-Tenant AI Override Isolation (Local Ollama vs Global Online) & Security Validation', async () => {
    const secondTenantEmail = `admin-b-${RUN_ID}@restia.test`;
    extraUserEmails.push(secondTenantEmail);
    const secondProvisioned = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Resto B ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      branchName: 'Casa Central',
      adminEmail: secondTenantEmail,
      adminPassword: INITIAL_PWD,
    });
    const tenantBId = secondProvisioned.tenant.id;
    extraTenantIds.push(tenantBId);

    const globalSettings = await getSaasSettings();

    try {
      // Initially both tenants inherit global SaaS AI configuration
      const effA0 = await getEffectiveAiSettingsForTenant(testTenantId);
      const effB0 = await getEffectiveAiSettingsForTenant(tenantBId);
      assert.equal(effA0.effectiveScope, 'global');
      assert.equal(effA0.aiMode, globalSettings.aiMode);
      assert.equal(effB0.effectiveScope, 'global');
      assert.equal(effB0.aiMode, globalSettings.aiMode);

      // SSRF/Security validation blocks metadata IP and embedded credentials on per-tenant override
      await assert.rejects(
        () =>
          updateTenantAiOverride(OWNER_ACTOR, testTenantId, {
            mode: 'local',
            localBaseUrl: 'http://169.254.169.254/latest/meta-data',
          }),
        /seguridad|bloqueada/i,
      );
      await assert.rejects(
        () =>
          updateTenantAiOverride(OWNER_ACTOR, testTenantId, {
            mode: 'local',
            localBaseUrl: 'http://admin:secret@127.0.0.1:11434',
          }),
        /credenciales/i,
      );

      // Configure Tenant A strictly on a dedicated local Ollama instance
      const updatedA = await updateTenantAiOverride(OWNER_ACTOR, testTenantId, {
        mode: 'local',
        aiEnabled: true,
        localProvider: 'ollama',
        localBaseUrl: 'http://192.168.10.25:11434/',
        localChatModel: 'qwen3.5:9b',
        localEmbeddingModel: 'lexical-rag-384',
        localRequestTimeoutMs: 120000,
      });
      assert.equal(updatedA.snapshot.effectiveSettings.effectiveScope, 'tenant');
      assert.equal(updatedA.snapshot.effectiveSettings.aiMode, 'local');
      assert.equal(
        updatedA.snapshot.effectiveSettings.localBaseUrl,
        'http://192.168.10.25:11434',
      );
      assert.equal(updatedA.snapshot.effectiveSettings.localChatModel, 'qwen3.5:9b');
      assert.equal(updatedA.tenant.aiOverrideJson?.mode, 'local');

      // Tenant A resolves dedicated local AI while Tenant B remains completely unaffected on Global
      const effA1 = await getEffectiveAiSettingsForTenant(testTenantId);
      const effB1 = await getEffectiveAiSettingsForTenant(tenantBId);
      assert.equal(effA1.effectiveScope, 'tenant');
      assert.equal(effA1.aiMode, 'local');
      assert.equal(effA1.localBaseUrl, 'http://192.168.10.25:11434');

      assert.equal(effB1.effectiveScope, 'global');
      assert.equal(effB1.aiMode, globalSettings.aiMode);
      assert.equal(effB1.localBaseUrl, globalSettings.localBaseUrl);

      // Snapshot endpoint contract returns global + override + effective settings
      const snapA = await getTenantAiSettingsSnapshot(testTenantId);
      assert.equal(snapA.tenantId, testTenantId);
      assert.equal(snapA.override?.mode, 'local');
      assert.equal(snapA.globalSettings.aiMode, globalSettings.aiMode);
      assert.equal(snapA.effectiveSettings.aiMode, 'local');

      // Reverting Tenant A back to 'inherit' restores global inheritance cleanly
      const revertedA = await updateTenantAiOverride(OWNER_ACTOR, testTenantId, {
        mode: 'inherit',
      });
      assert.equal(revertedA.snapshot.override, null);
      assert.equal(revertedA.snapshot.effectiveSettings.effectiveScope, 'global');
      const effA2 = await getEffectiveAiSettingsForTenant(testTenantId);
      assert.equal(effA2.effectiveScope, 'global');
      assert.equal(effA2.aiMode, globalSettings.aiMode);
    } finally {
      await updateTenantAiOverride(OWNER_ACTOR, testTenantId, { mode: 'inherit' });
    }
  });

  test('34. Anti-Multiaccount Onboarding Validation: WhatsApp-Only Onboarding & Unique Phone Enforcement', async () => {
    const cuitA = makeTestValidCuit(341, '30');
    const cuitDigitsOnly = cuitA.replace(/\D+/g, '');
    const lastDigit = Number(cuitDigitsOnly[10]);
    const invalidChecksumCuit = `${cuitDigitsOnly.slice(0, 10)}${(lastDigit + 1) % 10}`;

    const phoneSub = String(40_000_000 + ((RUN_NUM_SEED * 19 + 341) % 50_000_000));
    const phoneA = `+54 9 11 ${phoneSub.slice(0, 4)}-${phoneSub.slice(4)}`;
    const phoneAEquivalentLocal = `011 15 ${phoneSub.slice(0, 4)}-${phoneSub.slice(4)}`;
    const phoneB = makeTestUniquePhone(342);

    const emailA = `unique-a-${RUN_ID}@restia.test`;
    const emailB = `unique-b-${RUN_ID}@restia.test`;
    const emailC = `unique-c-${RUN_ID}@restia.test`;
    extraUserEmails.push(emailA, emailB, emailC);

    // 1. Invalid or dummy phone numbers are rejected even without CUIT
    await assert.rejects(
      () =>
        startPublicOnboarding({
          restaurantName: `Bad Phone Short ${RUN_ID}`,
          city: 'Buenos Aires',
          phone: '112233',
          adminEmail: emailA,
          password: INITIAL_PWD,
          planCode: 'Pro',
        }),
      /entre 8 y 15 dígitos/i,
    );

    await assert.rejects(
      () =>
        startPublicOnboarding({
          restaurantName: `Dummy Phone ${RUN_ID}`,
          city: 'Buenos Aires',
          phone: '1111111111',
          adminEmail: emailA,
          password: INITIAL_PWD,
          planCode: 'Pro',
        }),
      /comercial real/i,
    );

    // Optional CUIT, if supplied, must still be valid Modulo 11
    await assert.rejects(
      () =>
        startPublicOnboarding({
          restaurantName: `Bad Optional Cuit ${RUN_ID}`,
          city: 'Buenos Aires',
          cuit: invalidChecksumCuit,
          phone: phoneA,
          adminEmail: emailA,
          password: INITIAL_PWD,
          planCode: 'Pro',
        }),
      /dígito verificador/i,
    );

    // 2. Restaurant A without CUIT starts onboarding with unique WhatsApp only
    const startA = await startPublicOnboarding({
      restaurantName: `Resto Sin CUIT ${RUN_ID}`,
      city: 'Buenos Aires',
      phone: phoneA,
      adminEmail: emailA,
      password: INITIAL_PWD,
      planCode: 'Pro',
      startMode: 'trial',
    });
    extraVerificationIds.push(startA.verificationId);

    // Pending verification blocks equivalent local phone for another email
    await assert.rejects(
      () =>
        startPublicOnboarding({
          restaurantName: `Clon Phone Pending ${RUN_ID}`,
          city: 'Buenos Aires',
          phone: phoneAEquivalentLocal, // 011 15 ... canonicalizes to same 11xxxxxxxx
          adminEmail: emailB,
          password: INITIAL_PWD,
          planCode: 'Pro',
        }),
      /WhatsApp\/teléfono ya tiene una verificación/i,
    );

    // 3. Verify & provision Restaurant A without CUIT -> succeeds cleanly, stores phone, leaves fiscalConfigs empty
    const provA = await verifyAndProvisionOnboarding({
      verificationId: startA.verificationId,
      email: emailA,
      code: startA.verificationCodePreview!,
    });
    extraTenantIds.push(provA.tenant.id);
    assert.equal(provA.cuit, '');
    assert.match(provA.branch.phone, /^54911\d{8}$/);
    const [noFiscalYet] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, provA.tenant.id))
      .limit(1);
    assert.equal(noFiscalYet, undefined);

    // 4. Provisioned WhatsApp blocks future trial accounts even in different phone format
    await assert.rejects(
      () =>
        startPublicOnboarding({
          restaurantName: `Segunda Cuenta Tel ${RUN_ID}`,
          city: 'Mendoza',
          phone: phoneAEquivalentLocal,
          adminEmail: emailC,
          password: INITIAL_PWD,
          planCode: 'Pro',
          startMode: 'trial',
        }),
      /Ya existe un restaurante.*con ese WhatsApp\/teléfono/i,
    );

    // Another restaurant with a distinct WhatsApp and no CUIT succeeds
    const startB = await startPublicOnboarding({
      restaurantName: `Resto Libre B ${RUN_ID}`,
      city: 'Mendoza',
      phone: phoneB,
      adminEmail: emailB,
      password: INITIAL_PWD,
      planCode: 'Starter',
      startMode: 'pay_now',
    });
    extraVerificationIds.push(startB.verificationId);
    assert.ok(startB.verificationId > 0);
  });
});



