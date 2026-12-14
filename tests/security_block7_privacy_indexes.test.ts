import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { matchRoute } from '../src/hooks/useSpaRouter.ts';
import {
  aiUsageLogs,
  auditLogs,
  branches,
  cashMovements,
  cashRegisters,
  categories,
  diningRooms,
  errorReports,
  fiscalClosures,
  guestFeedbacks,
  guestProfiles,
  ingredients,
  invoices,
  memberships,
  messageDeliveries,
  onboardingVerifications,
  orders,
  passwordResetCodes,
  planChangeRequests,
  products,
  promotions,
  qrPaymentIntents,
  qrSessions,
  reservations,
  stockMovements,
  subscriptionInvoices,
  tableRequests,
  tables,
  waitlistEntries,
} from '../src/db/schema.ts';

test('Bloque 7.1: Esquema PostgreSQL define índices compuestos multi-tenant críticos', () => {
  const expectedIndexes: Array<{ table: Parameters<typeof getTableConfig>[0]; indexes: string[] }> = [
    { table: branches, indexes: ['branches_tenant_idx'] },
    { table: diningRooms, indexes: ['dining_rooms_tenant_branch_idx'] },
    { table: tables, indexes: ['tables_tenant_code_idx'] },
    { table: categories, indexes: ['categories_tenant_sort_idx'] },
    { table: products, indexes: ['products_tenant_cat_idx'] },
    { table: memberships, indexes: ['memberships_tenant_email_idx'] },
    { table: qrSessions, indexes: ['qr_sessions_tenant_token_idx', 'qr_sessions_tenant_open_idx'] },
    {
      table: orders,
      indexes: [
        'orders_tenant_idempotency_idx',
        'orders_tenant_status_created_idx',
        'orders_tenant_session_idx',
        'orders_tenant_tracking_idx',
      ],
    },
    { table: tableRequests, indexes: ['table_requests_tenant_status_idx'] },
    { table: cashRegisters, indexes: ['cash_registers_tenant_status_idx'] },
    { table: cashMovements, indexes: ['cash_movements_tenant_reg_idx'] },
    { table: invoices, indexes: ['invoices_tenant_created_idx', 'invoices_tenant_order_idx'] },
    { table: fiscalClosures, indexes: ['fiscal_closures_tenant_created_idx'] },
    { table: reservations, indexes: ['reservations_tenant_date_idx'] },
    { table: auditLogs, indexes: ['audit_logs_tenant_ts_idx', 'audit_logs_action_ts_idx'] },
    { table: errorReports, indexes: ['error_reports_tenant_status_idx'] },
    { table: passwordResetCodes, indexes: ['password_reset_email_exp_idx'] },
    { table: onboardingVerifications, indexes: ['onboarding_verif_email_exp_idx'] },
    { table: subscriptionInvoices, indexes: ['sub_invoices_tenant_created_idx'] },
    { table: planChangeRequests, indexes: ['plan_change_tenant_status_idx'] },
    {
      table: qrPaymentIntents,
      indexes: ['qr_payment_intents_tenant_idem_idx', 'qr_payment_intents_session_status_idx'],
    },
    {
      table: guestFeedbacks,
      indexes: ['guest_feedbacks_session_idx', 'guest_feedbacks_tenant_created_idx'],
    },
    { table: waitlistEntries, indexes: ['waitlist_tenant_status_idx'] },
    { table: ingredients, indexes: ['ingredients_tenant_name_idx'] },
    { table: stockMovements, indexes: ['stock_movements_tenant_ing_idx'] },
    { table: guestProfiles, indexes: ['guest_profiles_tenant_phone_idx'] },
    { table: promotions, indexes: ['promotions_tenant_active_idx'] },
    { table: messageDeliveries, indexes: ['message_deliveries_tenant_created_idx'] },
    { table: aiUsageLogs, indexes: ['ai_usage_logs_tenant_created_idx'] },
  ];

  for (const spec of expectedIndexes) {
    const cfg = getTableConfig(spec.table);
    const actualNames = new Set(cfg.indexes.map((ix) => ix.config.name));
    for (const idxName of spec.indexes) {
      assert.equal(actualNames.has(idxName), true, `Falta índice ${idxName} en tabla ${cfg.name}`);
    }
  }
});

test('Bloque 7.2: Documentación de Política de Privacidad y Términos (Ley 25.326 / GDPR)', () => {
  const docPath = path.resolve(process.cwd(), 'docs/PRIVACIDAD_Y_TERMINOS.md');
  assert.equal(fs.existsSync(docPath), true, 'Falta docs/PRIVACIDAD_Y_TERMINOS.md');
  const content = fs.readFileSync(docPath, 'utf-8');
  assert.match(content, /Ley\s+25\.326/i);
  assert.match(content, /GDPR|RGPD/i);
  assert.match(content, /ARCO|Acceso.*Rectificación.*Supresión/i);
  assert.match(content, /Responsable.*Encargado/i);
  assert.match(content, /ARCA|AFIP/i);
});

test('Bloque 7.3: Rutas legales (/privacidad y /terminos) y enlaces accesibles en UI', () => {
  const privRoute = matchRoute('/privacidad', '');
  const termsRoute = matchRoute('/terminos', '');
  assert.deepEqual(privRoute, { kind: 'legal', doc: 'privacy' });
  assert.deepEqual(termsRoute, { kind: 'legal', doc: 'terms' });

  const legalPagePath = path.resolve(process.cwd(), 'src/components/LegalDocsPage.tsx');
  assert.equal(fs.existsSync(legalPagePath), true, 'Falta src/components/LegalDocsPage.tsx');

  const portalContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PortalHomeView.tsx'),
    'utf-8',
  );
  const landingContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SaasLandingApp.tsx'),
    'utf-8',
  );
  assert.match(portalContent, /\/privacidad/);
  assert.match(portalContent, /\/terminos/);
  assert.match(landingContent, /\/privacidad/);
  assert.match(landingContent, /\/terminos/);
});
