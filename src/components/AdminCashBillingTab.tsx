import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Mail,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Settings2,
  ShieldAlert,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOnlineStatus } from './OfflineIndicator.tsx';
import { SupervisorPinOverrideModal } from './StaffPinControls.tsx';
import { enqueueOfflineOp, isNetworkOfflineError } from '../lib/offlineQueue.ts';
import { buildWhatsAppUrl } from '../utils/whatsappLink.ts';
import {
  ARG_BILL_DENOMINATIONS,
  PAYMENT_METHOD_LABELS,
  formatARS,
  type Branch,
  type CashMovement,
  type CashRegister,
  type CashSummary,
  type FiscalClosureRecord,
  type FiscalConfig,
  type FiscalEmissionMode,
  type InvoicePaymentPart,
  type InvoiceRecord,
  type InvoiceType,
  type Order,
  type PaymentMethod,
  type PrinterConfig,
  type TaxCondition,
} from '../types.ts';
import {
  buildCashMovementsCsv,
  buildLibroIvaVentasCsv,
  downloadCsvFile,
} from '../utils/csvExport.ts';
import {
  buildInvoiceReceiptEscPos,
  bytesToBase64,
  isWebSerialSupported,
  sendEscPosOverWebSerial,
} from '../utils/escpos.ts';

interface AdminCashBillingTabProps {
  tenantId: number;
  tenantName: string;
  actorEmail?: string;
  authToken: string;
  branches: Branch[];
  fiscalConfig: FiscalConfig | null;
  openRegister: CashRegister | null;
  openRegisters: CashRegister[];
  selectedRegisterId: number | null;
  onSelectRegister: (registerId: number) => void;
  printerConfig?: PrinterConfig;
  closedRegisters: CashRegister[];
  movements: CashMovement[];
  invoices: InvoiceRecord[];
  fiscalClosures: FiscalClosureRecord[];
  unpaidOrders: Order[];
  summary: CashSummary | null;
  automatedMessagingEnabled?: boolean;
  executivePulseEnabled?: boolean;
  onUpgradeEnterprise?: () => void;
  onOfflineMovementRecorded?: (movement: CashMovement) => void;
  onOfflineInvoiceIssued?: (invoice: InvoiceRecord, paidOrderIds: number[]) => void;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

type CashSection = 'pos' | 'register' | 'closures' | 'fiscal';

export function AdminCashBillingTab({
  tenantId,
  tenantName,
  actorEmail,
  authToken,
  branches,
  fiscalConfig,
  openRegister,
  openRegisters,
  selectedRegisterId,
  onSelectRegister,
  printerConfig,
  closedRegisters,
  movements,
  invoices,
  fiscalClosures,
  unpaidOrders,
  summary,
  automatedMessagingEnabled = true,
  executivePulseEnabled = false,
  onUpgradeEnterprise,
  onOfflineMovementRecorded,
  onOfflineInvoiceIssued,
  onRefresh,
  onFeedback,
  onError,
}: AdminCashBillingTabProps) {
  const isOnline = useOnlineStatus();
  const [section, setSection] = useState<CashSection>('pos');
  const [busy, setBusy] = useState(false);

  // POS / Invoicing state
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);
  const [splitDiners, setSplitDiners] = useState<number>(1);
  const [isPartialSplit, setIsPartialSplit] = useState(false);
  const [itemSplitMode, setItemSplitMode] = useState(false);
  const [selectedItemQtyByKey, setSelectedItemQtyByKey] = useState<Record<string, number>>({});
  const [invTableCode, setInvTableCode] = useState('Mostrador');
  const [invType, setInvType] = useState<InvoiceType>('Factura B');
  const [invSubtotalPesos, setInvSubtotalPesos] = useState('');
  const [invDiscountPct, setInvDiscountPct] = useState('0');
  const [invTipPesos, setInvTipPesos] = useState('0');
  const [invCustomerName, setInvCustomerName] = useState('Consumidor Final');
  const [invCustomerTaxId, setInvCustomerTaxId] = useState('');
  const [invCustomerTaxCondition, setInvCustomerTaxCondition] =
    useState<TaxCondition>('Consumidor Final');
  const [invNotes, setInvNotes] = useState('');
  const [invDiscountReason, setInvDiscountReason] = useState('');
  const [sendDigitalOnEmit, setSendDigitalOnEmit] = useState<'none' | 'whatsapp' | 'email'>('none');
  const [digitalRecipient, setDigitalRecipient] = useState('');

  // Single vs Mixto Payment
  const [multiPaymentMode, setMultiPaymentMode] = useState(false);
  const [singleMethod, setSingleMethod] = useState<PaymentMethod>('cash');
  const [paymentParts, setPaymentParts] = useState<Array<{ method: PaymentMethod; amountPesos: string; reference: string }>>([
    { method: 'cash', amountPesos: '', reference: '' },
    { method: 'mercadopago', amountPesos: '', reference: '' },
  ]);

  // Cash Register Open / Close / Movements
  const [openBranchId, setOpenBranchId] = useState<number>(branches[0]?.id || 0);
  const [showOpenExtraBranchForm, setShowOpenExtraBranchForm] = useState(false);
  const [openShiftName, setOpenShiftName] = useState('Mediodía');
  const [openBlindDrop, setOpenBlindDrop] = useState(false);
  const [openingCashPesos, setOpeningCashPesos] = useState('0');
  const [openingNotes, setOpeningNotes] = useState('');

  const [showCloseModal, setShowCloseModal] = useState(false);
  const [billCounts, setBillCounts] = useState<Record<number, string>>({});
  const [coinsExtraPesos, setCoinsExtraPesos] = useState('0');
  const [manualDeclaredPesos, setManualDeclaredPesos] = useState('');
  const [useBillCounter, setUseBillCounter] = useState(true);
  const [closingNotes, setClosingNotes] = useState('');
  const [sendNightlyWaOnClose, setSendNightlyWaOnClose] = useState(true);
  const [nightlySummaryModal, setNightlySummaryModal] = useState<{
    registerId: number | null;
    summaryText: string;
    defaultPhone: string;
  } | null>(null);
  const [nightlySummaryLoading, setNightlySummaryLoading] = useState(false);
  const registeredWhatsAppPhone = useMemo(() => {
    const activeBranchId =
      openRegister?.branchId ?? closedRegisters[0]?.branchId ?? branches[0]?.id;
    const branchPhone =
      branches.find((b) => b.id === activeBranchId)?.phone ||
      branches.find((b) => b.phone && b.phone.trim())?.phone ||
      '';
    return branchPhone.trim();
  }, [branches, openRegister?.branchId, closedRegisters]);
  const [nightlyWhatsAppPhone, setNightlyWhatsAppPhone] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const saved = window.localStorage.getItem(`siberica_nightly_wa_phone_${tenantId}`);
      if (saved !== null) return saved;
      const legacy = window.localStorage.getItem(`siberica_owner_wa_phone_${tenantId}`);
      if (legacy && legacy.trim()) return legacy;
    } catch {
      // Ignore storage error
    }
    return registeredWhatsAppPhone;
  });
  const [nightlyCopied, setNightlyCopied] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`siberica_nightly_wa_phone_${tenantId}`);
      if (saved !== null) {
        setNightlyWhatsAppPhone(saved);
        return;
      }
      const legacy = window.localStorage.getItem(`siberica_owner_wa_phone_${tenantId}`);
      if (legacy && legacy.trim()) {
        setNightlyWhatsAppPhone(legacy);
        return;
      }
    } catch {
      // Ignore storage error
    }
    setNightlyWhatsAppPhone(registeredWhatsAppPhone);
  }, [tenantId, registeredWhatsAppPhone]);

  const [movType, setMovType] = useState<'income' | 'expense'>('expense');
  const [movCategory, setMovCategory] = useState('proveedor');
  const [movMethod, setMovMethod] = useState<PaymentMethod>('cash');
  const [movAmountPesos, setMovAmountPesos] = useState('');
  const [movDescription, setMovDescription] = useState('');

  // Receipt, Digital Ticket, Credit Note & Antifraud Override modals
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [creditNoteTarget, setCreditNoteTarget] = useState<InvoiceRecord | null>(null);
  const [creditReason, setCreditReason] = useState('Error de facturación / devolución');
  const [previewClosure, setPreviewClosure] = useState<FiscalClosureRecord | null>(null);
  const [digitalTargetInvoice, setDigitalTargetInvoice] = useState<InvoiceRecord | null>(null);
  const [digitalChannel, setDigitalChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [digitalSendTo, setDigitalSendTo] = useState('');
  const [previewWhatsAppPhone, setPreviewWhatsAppPhone] = useState('');
  const [sendingDigital, setSendingDigital] = useState(false);
  const [supervisorOverride, setSupervisorOverride] = useState<{
    action: 'invoice' | 'credit_note';
    description: string;
  } | null>(null);
  const [supervisorOverrideError, setSupervisorOverrideError] = useState<string | null>(null);
  const [supervisorBusy, setSupervisorBusy] = useState(false);

  // Fiscal Config form
  const [fcLegalName, setFcLegalName] = useState(fiscalConfig?.legalName || tenantName);
  const [fcCuit, setFcCuit] = useState(fiscalConfig?.cuit || '');
  const [fcTaxCondition, setFcTaxCondition] = useState<TaxCondition>(
    fiscalConfig?.taxCondition || 'Responsable Inscripto',
  );
  const [fcPos, setFcPos] = useState(fiscalConfig?.pointOfSale || '0001');
  const [fcMode, setFcMode] = useState<FiscalEmissionMode>(
    fiscalConfig?.emissionMode || 'electronic_wsfe',
  );
  const [fcIibb, setFcIibb] = useState(fiscalConfig?.iibb || '');
  const [fcActivityStart, setFcActivityStart] = useState(fiscalConfig?.activityStartDate || '');
  const [fcVatRate, setFcVatRate] = useState(String(fiscalConfig?.defaultVatRate ?? 21));
  const [fcAllowNoRegister, setFcAllowNoRegister] = useState(
    Boolean(fiscalConfig?.allowInvoiceWithoutOpenRegister),
  );
  const [fcAfipEnv, setFcAfipEnv] = useState<'homologacion' | 'produccion'>(
    fiscalConfig?.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion',
  );
  const [fcAfipCertPem, setFcAfipCertPem] = useState('');
  const [fcAfipKeyPem, setFcAfipKeyPem] = useState('');
  const [fcClearCerts, setFcClearCerts] = useState(false);
  const [testingAfip, setTestingAfip] = useState(false);
  const [afipTestResult, setAfipTestResult] = useState<{
    ok: boolean;
    environment: string;
    wsfeDummy: string;
    wsaaAuthenticated: boolean;
    lastAuthorizedFacturaB: number | null;
    message: string;
  } | null>(null);

  const branchesWithoutOpenRegister = useMemo(
    () => branches.filter((b) => !openRegisters.some((r) => r.branchId === b.id)),
    [branches, openRegisters],
  );

  useEffect(() => {
    if (branchesWithoutOpenRegister.length > 0 && !branchesWithoutOpenRegister.some((b) => b.id === openBranchId)) {
      setOpenBranchId(branchesWithoutOpenRegister[0].id);
    } else if (branches.length > 0 && !branches.some((b) => b.id === openBranchId)) {
      setOpenBranchId(branches[0].id);
    }
  }, [branches, branchesWithoutOpenRegister, openBranchId]);

  useEffect(() => {
    if (!fiscalConfig) return;
    setFcLegalName(fiscalConfig.legalName || tenantName);
    setFcCuit(fiscalConfig.cuit || '');
    setFcTaxCondition(fiscalConfig.taxCondition || 'Responsable Inscripto');
    setFcPos(fiscalConfig.pointOfSale || '0001');
    setFcMode(fiscalConfig.emissionMode || 'electronic_wsfe');
    setFcIibb(fiscalConfig.iibb || '');
    setFcActivityStart(fiscalConfig.activityStartDate || '');
    setFcVatRate(String(fiscalConfig.defaultVatRate ?? 21));
    setFcAllowNoRegister(Boolean(fiscalConfig.allowInvoiceWithoutOpenRegister));
    setFcAfipEnv(fiscalConfig.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion');
  }, [fiscalConfig, tenantName]);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authToken}`,
  };

  // Group unpaid orders by table for POS
  const unpaidByTable = useMemo(() => {
    const map = new Map<string, { tableCode: string; orders: Order[]; totalCents: number }>();
    for (const ord of unpaidOrders) {
      const entry = map.get(ord.tableCode) || {
        tableCode: ord.tableCode,
        orders: [],
        totalCents: 0,
      };
      entry.orders.push(ord);
      entry.totalCents += ord.totalCents;
      map.set(ord.tableCode, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.tableCode.localeCompare(b.tableCode));
  }, [unpaidOrders]);

  const selectedOrders = useMemo(
    () => unpaidOrders.filter((o) => selectedOrderIds.includes(o.id)),
    [unpaidOrders, selectedOrderIds],
  );

  const selectedOrdersTotalCents = useMemo(
    () => selectedOrders.reduce((acc, o) => acc + o.totalCents, 0),
    [selectedOrders],
  );

  const flattenedSelectedItems = useMemo(() => {
    const list: Array<{
      key: string;
      orderId: number;
      productName: string;
      variantName?: string;
      quantity: number;
      unitPriceCents: number;
    }> = [];
    for (const ord of selectedOrders) {
      for (const it of ord.itemsJson) {
        list.push({
          key: `${ord.id}:${it.id}`,
          orderId: ord.id,
          productName: it.productName,
          variantName: it.variantName || undefined,
          quantity: it.quantity,
          unitPriceCents: it.unitPriceCents,
        });
      }
    }
    return list;
  }, [selectedOrders]);

  const applyItemizedSplitSelection = (nextMap: Record<string, number>) => {
    setSelectedItemQtyByKey(nextMap);
    let totalCents = 0;
    const summaryParts: string[] = [];
    for (const item of flattenedSelectedItems) {
      const q = Math.max(0, Math.min(item.quantity, nextMap[item.key] || 0));
      if (q > 0) {
        totalCents += item.unitPriceCents * q;
        summaryParts.push(`${q}× ${item.productName}`);
      }
    }
    setIsPartialSplit(true);
    setInvSubtotalPesos(totalCents > 0 ? String(Math.round(totalCents / 100)) : '0');
    setInvNotes(
      summaryParts.length > 0
        ? `Cobro por ítems (${invTableCode}): ${summaryParts.join(', ')}`
        : '',
    );
  };

  // Live invoice preview math
  const subtotalPesosNum = Math.max(0, Number(invSubtotalPesos || 0));
  const discountPctNum = Math.max(0, Math.min(100, Number(invDiscountPct || 0)));
  const tipPesosNum = Math.max(0, Number(invTipPesos || 0));
  const discountPesos = Math.round((subtotalPesosNum * discountPctNum) / 100);
  const afterDiscountPesos = Math.max(0, subtotalPesosNum - discountPesos);
  const vatRateNum =
    (invType === 'Factura A' || invType === 'Factura B') &&
    (fiscalConfig?.taxCondition || 'Responsable Inscripto') === 'Responsable Inscripto'
      ? (fiscalConfig?.defaultVatRate ?? 21)
      : 0;
  const netPreviewPesos =
    vatRateNum > 0 ? Math.round(afterDiscountPesos / (1 + vatRateNum / 100)) : afterDiscountPesos;
  const vatPreviewPesos = afterDiscountPesos - netPreviewPesos;
  const grandTotalPesos = afterDiscountPesos + tipPesosNum;

  const mixtoSumPesos = useMemo(
    () => paymentParts.reduce((acc, p) => acc + Math.max(0, Number(p.amountPesos || 0)), 0),
    [paymentParts],
  );

  const countedBillsPesos = useMemo(() => {
    const billsSum = ARG_BILL_DENOMINATIONS.reduce(
      (acc, d) => acc + d * Math.max(0, Math.floor(Number(billCounts[d] || 0))),
      0,
    );
    return billsSum + Math.max(0, Number(coinsExtraPesos || 0));
  }, [billCounts, coinsExtraPesos]);

  const effectiveDeclaredPesos = useBillCounter
    ? countedBillsPesos
    : Math.max(0, Number(manualDeclaredPesos || 0));

  const invoiceBlockedNoRegister =
    !openRegister && !(fiscalConfig?.allowInvoiceWithoutOpenRegister);
  const expressModeWarning =
    !openRegister && Boolean(fiscalConfig?.allowInvoiceWithoutOpenRegister);
  const arcaCredentialsReady = Boolean(
    fiscalConfig &&
      (fiscalConfig.cuit || '').replace(/\D/g, '').length === 11 &&
      fiscalConfig.hasAfipCertificate &&
      fiscalConfig.hasAfipPrivateKey &&
      fiscalConfig.emissionMode !== 'internal',
  );
  const fiscalRequiresArcaError = invType !== 'Ticket X' && !arcaCredentialsReady;
  const offlineRequiresTicketXError = !isOnline && invType !== 'Ticket X';

  const selectTableForCheckout = (
    tableCode: string,
    tableOrders: Order[],
    diners = 1,
    byItems = false,
  ) => {
    const ids = tableOrders.map((o) => o.id);
    const totalPesos = Math.round(
      tableOrders.reduce((acc, o) => acc + o.totalCents, 0) / 100,
    );
    setSelectedOrderIds(ids);
    setInvTableCode(tableCode === 'MOSTRADOR' ? 'Mostrador' : `Mesa ${tableCode}`);
    setSplitDiners(diners);
    setSelectedItemQtyByKey({});
    if (byItems) {
      setItemSplitMode(true);
      setIsPartialSplit(true);
      setInvSubtotalPesos('0');
      setInvNotes(`Cobro por ítems · ${tableCode}`);
    } else if (diners > 1) {
      setItemSplitMode(false);
      setIsPartialSplit(true);
      setInvSubtotalPesos(String(Math.ceil(totalPesos / diners)));
      setInvNotes(`División de cuenta 1/${diners} · Mesa ${tableCode}`);
    } else {
      setItemSplitMode(false);
      setIsPartialSplit(false);
      setInvSubtotalPesos(String(totalPesos));
      setInvNotes(`Pedidos: ${ids.map((id) => `#${id}`).join(', ')}`);
    }
  };

  const submitInvoiceRequest = async (override?: { supervisorPin: string; reason: string }) => {
    if (invoiceBlockedNoRegister) {
      onError('Debés abrir una caja de turno antes de emitir comprobantes (o habilitar Modo Expreso en Configuración Fiscal).');
      return;
    }
    onError('');
    if (override) {
      setSupervisorBusy(true);
      setSupervisorOverrideError(null);
    } else {
      setBusy(true);
    }

    const clientOpId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const normalizedParts = multiPaymentMode
      ? paymentParts
          .filter((p) => Number(p.amountPesos) > 0)
          .map((p) => ({
            method: p.method,
            amountPesos: Number(p.amountPesos),
            reference: p.reference.trim(),
          }))
      : undefined;

    const invoicePayload = {
      tenantId,
      registerId: openRegister?.id || undefined,
      orderIds: selectedOrderIds.length > 0 ? selectedOrderIds : undefined,
      markOrdersPaid: selectedOrderIds.length > 0 ? !isPartialSplit : undefined,
      tableCode: invTableCode.trim(),
      invoiceType: invType,
      customerName: invCustomerName.trim() || 'Consumidor Final',
      customerTaxId: invCustomerTaxId.trim(),
      customerTaxCondition: invCustomerTaxCondition,
      paymentMethod: singleMethod,
      payments: normalizedParts,
      subtotalPesos: Number(invSubtotalPesos),
      discountPercent: discountPctNum,
      discountReason: (override?.reason || invDiscountReason).trim() || undefined,
      supervisorPin: override?.supervisorPin,
      tipPesos: tipPesosNum,
      notes: invNotes.trim(),
      clientOpId,
      digitalReceipt:
        sendDigitalOnEmit === 'email' && digitalRecipient.trim()
          ? { channel: 'email' as const, recipient: digitalRecipient.trim() }
          : undefined,
    };

    const enqueueOfflineTicketX = () => {
      if (invType !== 'Ticket X') {
        throw new Error(
          `ARCA/AFIP requiere internet para emitir ${invType}. Cambiá a "Ticket X" para cobrar sin conexión ahora.`,
        );
      }
      const pos = fiscalConfig?.pointOfSale || '0001';
      const nowIso = new Date().toISOString();
      const tempInvoiceId = -Math.floor(Date.now() % 100_000_000);
      const paymentsJson: InvoicePaymentPart[] =
        normalizedParts && normalizedParts.length > 0
          ? normalizedParts.map((p) => ({
              method: p.method,
              amountCents: Math.round(p.amountPesos * 100),
              reference: p.reference,
            }))
          : [
              {
                method: singleMethod,
                amountCents: Math.round(grandTotalPesos * 100),
              },
            ];

      const optimisticInvoice: InvoiceRecord = {
        id: tempInvoiceId,
        tenantId,
        registerId: openRegister?.id || null,
        orderId: selectedOrderIds[0] || null,
        relatedInvoiceId: null,
        tableCode: invTableCode.trim() || 'Mostrador',
        pointOfSale: pos,
        invoiceType: 'Ticket X',
        invoiceNumber: `${pos}-OFF-${String(invoices.length + 1).padStart(4, '0')}`,
        customerName: invCustomerName.trim() || 'Consumidor Final',
        customerTaxId: invCustomerTaxId.trim(),
        customerTaxCondition: invCustomerTaxCondition,
        paymentMethod: paymentsJson[0]?.method || singleMethod,
        paymentsJson,
        subtotalCents: Math.round(subtotalPesosNum * 100),
        discountCents: Math.round(discountPesos * 100),
        netAmountCents: Math.round(afterDiscountPesos * 100),
        vatRate: 0,
        vatAmountCents: 0,
        tipCents: Math.round(tipPesosNum * 100),
        totalCents: Math.round(grandTotalPesos * 100),
        cae: '',
        caeDueDate: '',
        status: 'issued',
        paymentStatus: 'paid',
        notes: invNotes.trim(),
        issuedByEmail: actorEmail || 'offline',
        createdAt: nowIso,
      };

      enqueueOfflineOp({
        tenantId,
        kind: 'cash_invoice',
        label: `Ticket X ${optimisticInvoice.invoiceNumber} (${optimisticInvoice.tableCode}) · ${formatARS(optimisticInvoice.totalCents)}`,
        payload: {
          clientOpId,
          registerId: openRegister?.id ?? null,
          orderId: selectedOrderIds.length === 1 ? selectedOrderIds[0] : null,
          orderIds: selectedOrderIds.length > 0 ? selectedOrderIds : undefined,
          markOrdersPaid: selectedOrderIds.length > 0 ? !isPartialSplit : undefined,
          tableCode: optimisticInvoice.tableCode,
          invoiceType: 'Ticket X',
          customerName: optimisticInvoice.customerName,
          customerTaxId: optimisticInvoice.customerTaxId,
          customerTaxCondition: optimisticInvoice.customerTaxCondition,
          paymentMethod: optimisticInvoice.paymentMethod,
          payments: normalizedParts,
          subtotalPesos: Number(invSubtotalPesos),
          discountPercent: discountPctNum,
          tipPesos: tipPesosNum,
          notes: invNotes.trim(),
          supervisorPin: override?.supervisorPin,
          discountReason: (override?.reason || invDiscountReason).trim() || undefined,
          optimisticInvoice,
        },
      });

      const paidIds = !isPartialSplit ? [...selectedOrderIds] : [];
      onOfflineInvoiceIssued?.(optimisticInvoice, paidIds);

      if (!isPartialSplit) {
        setSelectedOrderIds([]);
        setInvSubtotalPesos('');
        setInvTableCode('Mostrador');
        setItemSplitMode(false);
        setSelectedItemQtyByKey({});
      }
      setSupervisorOverride(null);
      setSupervisorOverrideError(null);
      setInvTipPesos('0');
      setInvDiscountPct('0');
      setInvDiscountReason('');
      setInvNotes('');
      const waPhoneSnapshot =
        sendDigitalOnEmit === 'whatsapp' ? digitalRecipient.trim() : '';
      setSendDigitalOnEmit('none');
      setDigitalRecipient('');
      setPreviewWhatsAppPhone(waPhoneSnapshot);
      setPreviewInvoice(optimisticInvoice);
      onFeedback(
        `Sin internet: ${optimisticInvoice.invoiceNumber} cobrado en modo offline (${formatARS(optimisticInvoice.totalCents)}) y encolado para sincronizar.`,
      );
    };

    if (!isOnline) {
      try {
        enqueueOfflineTicketX();
      } catch (err) {
        onError(err instanceof Error ? err.message : 'No se pudo emitir sin conexión.');
      } finally {
        setBusy(false);
        setSupervisorBusy(false);
      }
      return;
    }

    if (fiscalRequiresArcaError) {
      onError(
        `Falta configurar parámetros ARCA/AFIP (CUIT de 11 dígitos, certificado .crt y clave privada .key en modo Factura Electrónica) para emitir ${invType}. Podés cargarlos en Configuración Fiscal o seleccionar "Ticket X".`,
      );
      setBusy(false);
      setSupervisorBusy(false);
      return;
    }

    try {
      const res = await fetch('/api/admin/cash/invoices', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(invoicePayload),
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'SUPERVISOR_PIN_REQUIRED') {
        if (override) {
          setSupervisorOverrideError(data.error || 'PIN de supervisor incorrecto.');
        } else {
          setSupervisorOverrideError(null);
          setSupervisorOverride({
            action: 'invoice',
            description:
              data.error ||
              `Descuento del ${discountPctNum}% requiere autorización con PIN de Supervisor.`,
          });
        }
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Error emitiendo comprobante.');
      const issued = data.invoice as InvoiceRecord;
      if (!isPartialSplit) {
        setSelectedOrderIds([]);
        setInvSubtotalPesos('');
        setInvTableCode('Mostrador');
        setItemSplitMode(false);
        setSelectedItemQtyByKey({});
      }
      setSupervisorOverride(null);
      setSupervisorOverrideError(null);
      setInvTipPesos('0');
      setInvDiscountPct('0');
      setInvDiscountReason('');
      setInvNotes('');
      const waPhoneSnapshot =
        sendDigitalOnEmit === 'whatsapp' ? digitalRecipient.trim() : '';
      setSendDigitalOnEmit('none');
      setDigitalRecipient('');
      setPreviewWhatsAppPhone(waPhoneSnapshot);
      setPreviewInvoice(issued);
      onFeedback(
        `${issued.invoiceType} ${issued.invoiceNumber} emitida${issued.cae ? ` (CAE ${issued.cae})` : ''}${
          invoicePayload.digitalReceipt
            ? ' · Ticket sin papel enviado por Email'
            : ''
        }.`,
      );
      await onRefresh();
    } catch (err) {
      if (invType === 'Ticket X' && isNetworkOfflineError(err)) {
        try {
          enqueueOfflineTicketX();
          return;
        } catch (offlineErr) {
          onError(offlineErr instanceof Error ? offlineErr.message : 'Error guardando cobro offline.');
          return;
        }
      }
      const msg =
        isNetworkOfflineError(err) && invType !== 'Ticket X'
          ? `Se cortó la conexión: ARCA/AFIP requiere internet para ${invType}. Cambiá a "Ticket X" para cobrar ahora.`
          : err instanceof Error
            ? err.message
            : 'Error emitiendo comprobante.';
      if (override) setSupervisorOverrideError(msg);
      else onError(msg);
    } finally {
      setBusy(false);
      setSupervisorBusy(false);
    }
  };

  const handleIssueInvoice = async (e: FormEvent) => {
    e.preventDefault();
    await submitInvoiceRequest();
  };

  const submitCreditNoteRequest = async (override?: { supervisorPin: string; reason: string }) => {
    if (!creditNoteTarget) return;
    if (override) {
      setSupervisorBusy(true);
      setSupervisorOverrideError(null);
    } else {
      setBusy(true);
    }
    onError('');
    try {
      const res = await fetch(`/api/admin/cash/invoices/${creditNoteTarget.id}/credit-note`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          registerId: openRegister?.id || undefined,
          reason: (override?.reason || creditReason).trim(),
          supervisorPin: override?.supervisorPin,
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'SUPERVISOR_PIN_REQUIRED') {
        if (override) {
          setSupervisorOverrideError(data.error || 'PIN de supervisor incorrecto.');
        } else {
          setSupervisorOverrideError(null);
          setSupervisorOverride({
            action: 'credit_note',
            description:
              data.error ||
              `Anular ${creditNoteTarget.invoiceType} ${creditNoteTarget.invoiceNumber} requiere autorización de Supervisor.`,
          });
        }
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Error emitiendo Nota de Crédito.');
      setSupervisorOverride(null);
      setSupervisorOverrideError(null);
      setCreditNoteTarget(null);
      setPreviewWhatsAppPhone('');
      setPreviewInvoice(data.invoice);
      onFeedback(`${data.invoice.invoiceType} ${data.invoice.invoiceNumber} emitida correctamente.`);
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error emitiendo Nota de Crédito.';
      if (override) setSupervisorOverrideError(msg);
      else onError(msg);
    } finally {
      setBusy(false);
      setSupervisorBusy(false);
    }
  };

  const handleIssueCreditNote = async (e: FormEvent) => {
    e.preventDefault();
    await submitCreditNoteRequest();
  };

  const handleSendDigitalReceipt = async (e: FormEvent) => {
    e.preventDefault();
    if (!digitalTargetInvoice || !digitalSendTo.trim()) return;
    setSendingDigital(true);
    onError('');
    try {
      const res = await fetch(`/api/admin/cash/invoices/${digitalTargetInvoice.id}/send-digital`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          channel: digitalChannel,
          recipient: digitalSendTo.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar el ticket sin papel.');
      onFeedback(
        `Ticket ${digitalTargetInvoice.invoiceType} ${digitalTargetInvoice.invoiceNumber} enviado por ${
          digitalChannel === 'whatsapp' ? 'WhatsApp' : 'Email'
        } a ${digitalSendTo.trim()}.`,
      );
      setDigitalTargetInvoice(null);
      setDigitalSendTo('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error enviando ticket sin papel.');
    } finally {
      setSendingDigital(false);
    }
  };

  const handleOpenRegister = async (e: FormEvent) => {
    e.preventDefault();
    const targetBranch = openBranchId || branchesWithoutOpenRegister[0]?.id || branches[0]?.id;
    if (!targetBranch) return;
    setBusy(true);
    onError('');
    try {
      const res = await fetch('/api/admin/cash/open', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          branchId: targetBranch,
          shiftName: openShiftName,
          blindDrop: openBlindDrop,
          openingAmountPesos: Number(openingCashPesos || 0),
          notes: openingNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error abriendo turno de caja.');
      setOpeningNotes('');
      setShowOpenExtraBranchForm(false);
      onSelectRegister(data.register.id);
      onFeedback(`Caja #${data.register.id} (${data.register.shiftName}) abierta.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error abriendo caja.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (!openRegister) return;
    setBusy(true);
    onError('');
    try {
      const denominations = useBillCounter
        ? ARG_BILL_DENOMINATIONS.map((d) => ({
            denominationPesos: d,
            quantity: Math.max(0, Math.floor(Number(billCounts[d] || 0))),
          })).filter((x) => x.quantity > 0)
        : undefined;

      const res = await fetch('/api/admin/cash/close', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          registerId: openRegister.id,
          declaredCashPesos: effectiveDeclaredPesos,
          denominations,
          notes: closingNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cerrando caja.');
      setShowCloseModal(false);
      setBillCounts({});
      setCoinsExtraPesos('0');
      setManualDeclaredPesos('');
      setClosingNotes('');
      onFeedback(
        `Arqueo cerrado (Caja #${data.register.id}). Diferencia: ${formatARS(data.register.differenceCents || 0)}.`,
      );
      await onRefresh();
      if (executivePulseEnabled && sendNightlyWaOnClose && isOnline) {
        void handleOpenNightlySummary(data.register.id);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error cerrando caja.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNightlySummary = async (registerId?: number | null) => {
    if (!executivePulseEnabled) {
      onUpgradeEnterprise?.();
      return;
    }
    setNightlySummaryLoading(true);
    onError('');
    try {
      const params = new URLSearchParams({ tenantId: String(tenantId) });
      if (registerId) {
        params.set('registerId', String(registerId));
      }
      const res = await fetch(`/api/admin/cash/nightly-summary?${params.toString()}`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el Resumen Nocturno Ejecutivo.');
      }
      const fallbackPhone = String(
        data.defaultWhatsAppPhone || registeredWhatsAppPhone || '',
      ).trim();
      setNightlyCopied(false);
      setNightlySummaryModal({
        registerId: data.registerId ?? registerId ?? null,
        summaryText: String(data.summaryText || ''),
        defaultPhone: fallbackPhone,
      });
      try {
        const saved = window.localStorage.getItem(`siberica_nightly_wa_phone_${tenantId}`);
        const legacy = window.localStorage.getItem(`siberica_owner_wa_phone_${tenantId}`);
        if (saved === null && (!legacy || !legacy.trim()) && fallbackPhone) {
          setNightlyWhatsAppPhone(fallbackPhone);
        }
      } catch {
        // Ignore storage error
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error generando Resumen Nocturno.');
    } finally {
      setNightlySummaryLoading(false);
    }
  };

  const handleCreateMovement = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    const clientOpId = `mov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const movementPayload = {
      tenantId,
      registerId: openRegister?.id || undefined,
      type: movType,
      category: movCategory,
      paymentMethod: movMethod,
      amountPesos: Number(movAmountPesos),
      description: movDescription.trim(),
      clientOpId,
    };

    const enqueueOfflineMovement = () => {
      const amountNum = Number(movAmountPesos || 0);
      const amountCents = Math.round(amountNum * 100);
      const optimisticMovement: CashMovement = {
        id: -Math.floor(Date.now() % 100_000_000),
        tenantId,
        registerId: openRegister?.id || 0,
        type: movType,
        category: movCategory,
        paymentMethod: movMethod,
        amountCents,
        description: movDescription.trim(),
        orderId: null,
        actorEmail: actorEmail || 'offline',
        createdAt: new Date().toISOString(),
      };
      enqueueOfflineOp({
        tenantId,
        kind: 'cash_movement',
        label: `${movType === 'income' ? 'Entrada' : 'Salida'} de caja (${movCategory}) · ${formatARS(amountCents)}`,
        payload: {
          clientOpId,
          registerId: openRegister?.id ?? null,
          type: movType,
          category: movCategory,
          paymentMethod: movMethod,
          amountPesos: amountNum,
          description: movDescription.trim(),
          optimisticMovement,
        },
      });
      onOfflineMovementRecorded?.(optimisticMovement);
      setMovAmountPesos('');
      setMovDescription('');
      onFeedback(
        `Sin internet: ${movType === 'income' ? 'entrada' : 'salida'} guardada en cola offline (${formatARS(amountCents)}) y en espera de sincronización.`,
      );
    };

    try {
      if (!isOnline) {
        enqueueOfflineMovement();
        return;
      }

      const res = await fetch('/api/admin/cash/movements', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(movementPayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error registrando movimiento.');
      setMovAmountPesos('');
      setMovDescription('');
      onFeedback(`${movType === 'income' ? 'Entrada' : 'Salida'} registrada en caja.`);
      await onRefresh();
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        enqueueOfflineMovement();
        return;
      }
      onError(err instanceof Error ? err.message : 'Error registrando movimiento.');
    } finally {
      setBusy(false);
    }
  };

  const handleFiscalClosure = async (closureType: 'X' | 'Z') => {
    setBusy(true);
    onError('');
    try {
      const res = await fetch('/api/admin/cash/closure', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          closureType,
          registerId: openRegister?.id || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error emitiendo cierre fiscal.');
      setPreviewClosure(data.closure);
      onFeedback(`Cierre ${closureType} #${String(data.closure.zNumber).padStart(4, '0')} generado.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error emitiendo cierre fiscal.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFiscalConfig = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      const res = await fetch('/api/admin/cash/fiscal-config', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          legalName: fcLegalName.trim(),
          cuit: fcCuit.trim(),
          taxCondition: fcTaxCondition,
          pointOfSale: fcPos.trim(),
          emissionMode: fcMode,
          iibb: fcIibb.trim(),
          activityStartDate: fcActivityStart.trim(),
          defaultVatRate: Number(fcVatRate || 21),
          allowInvoiceWithoutOpenRegister: fcAllowNoRegister,
          afipEnvironment: fcAfipEnv,
          afipCertificatePem: fcAfipCertPem.trim() || undefined,
          afipPrivateKeyPem: fcAfipKeyPem.trim() || undefined,
          clearAfipCredentials: fcClearCerts,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando configuración fiscal.');
      setFcAfipCertPem('');
      setFcAfipKeyPem('');
      setFcClearCerts(false);
      onFeedback(
        `Configuración fiscal guardada (PV ${data.fiscalConfig.pointOfSale} · ${data.fiscalConfig.taxCondition}).`,
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando configuración fiscal.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestAfip = async () => {
    setTestingAfip(true);
    setAfipTestResult(null);
    onError('');
    try {
      const res = await fetch('/api/admin/cash/test-afip', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo probar la conexión ARCA/AFIP.');
      setAfipTestResult(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error probando conexión ARCA.');
    } finally {
      setTestingAfip(false);
    }
  };

  const handleEscPosInvoicePrint = async (inv: InvoiceRecord) => {
    onError('');
    try {
      const bytes = buildInvoiceReceiptEscPos({
        legalName: fiscalConfig?.legalName || tenantName,
        cuit: fiscalConfig?.cuit,
        taxCondition: fiscalConfig?.taxCondition,
        iibb: fiscalConfig?.iibb,
        invoice: inv,
        paperWidthMm: printerConfig?.paperWidthMm || 80,
      });
      if (isOnline && printerConfig?.kitchenMode === 'tcp' && printerConfig.kitchenTcpHost) {
        try {
          const res = await fetch('/api/staff/print-escpos', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              tenantId,
              station: 'kitchen',
              rawBase64: bytesToBase64(bytes),
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Error enviando ticket a la impresora de red.');
          onFeedback(`Ticket ${inv.invoiceNumber} impreso por red (${data.host}:${data.port}).`);
          return;
        } catch (tcpErr) {
          if (!isNetworkOfflineError(tcpErr)) throw tcpErr;
        }
      }
      if (printerConfig?.kitchenMode === 'serial' && isWebSerialSupported()) {
        const res = await sendEscPosOverWebSerial(bytes, true);
        if (res.printed) {
          onFeedback(`Ticket ${inv.invoiceNumber} enviado a impresora térmica USB.`);
          return;
        }
        throw new Error(res.reason || 'No se pudo enviar por impresora USB.');
      }
      window.print();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo imprimir el ticket térmico.');
    }
  };

  const buildDigitalInvoiceMessage = (inv: InvoiceRecord) =>
    [
      `*${fiscalConfig?.legalName || tenantName}*`,
      `${inv.invoiceType} N° ${inv.invoiceNumber}`,
      `Cliente: ${inv.customerName}${inv.customerTaxId ? ` (${inv.customerTaxId})` : ''}`,
      `Total: ${formatARS(inv.totalCents)}`,
      inv.cae ? `CAE ARCA/AFIP: ${inv.cae} (Vto: ${inv.caeDueDate})` : 'Comprobante interno no fiscal',
    ].join('\n');

  const buildAfipQrString = (inv: InvoiceRecord) => {
    if (!inv.cae || !inv.cae.trim()) return '';
    const cleanCuit = Number((fiscalConfig?.cuit || '').replace(/\D/g, ''));
    if (!cleanCuit) return '';
    const cleanDocDigits = (inv.customerTaxId || '').replace(/\D/g, '');
    const tipoCmpMap: Record<string, number> = {
      'Factura A': 1,
      'Nota de Crédito A': 3,
      'Factura B': 6,
      'Nota de Crédito B': 8,
      'Factura C': 11,
      'Nota de Crédito C': 13,
    };
    const tipoDocRec = cleanDocDigits.length === 11 ? 80 : cleanDocDigits.length >= 7 ? 96 : 99;
    const payload = {
      ver: 1,
      fecha: inv.createdAt.slice(0, 10),
      cuit: cleanCuit,
      ptoVta: Number(inv.pointOfSale) || 1,
      tipoCmp: tipoCmpMap[inv.invoiceType] || 6,
      nroCmp: Number(inv.invoiceNumber.split('-')[1] || 1),
      importe: Number((inv.totalCents / 100).toFixed(2)),
      moneda: 'PES',
      ctz: 1,
      tipoDocRec,
      nroDocRec: Number(cleanDocDigits) || 0,
      tipoCodAut: 'E',
      codAut: Number(inv.cae),
    };
    const encoded = typeof btoa !== 'undefined' ? btoa(JSON.stringify(payload)) : '';
    return `https://www.afip.gob.ar/fe/qr/?p=${encoded}`;
  };

  return (
    <div className="space-y-6">
      {/* SUB-NAVIGATION BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'pos', label: 'POS Cobro & Facturación', icon: Receipt },
              { id: 'register', label: 'Turno, Movimientos & Arqueo', icon: Calculator },
              { id: 'closures', label: 'Comprobantes & Cierre Z', icon: FileSpreadsheet },
              { id: 'fiscal', label: 'Configuración Fiscal (AFIP/ARCA)', icon: Settings2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                  section === tab.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-3 text-xs text-slate-500">
          {openRegisters.length > 1 ? (
            <select
              value={selectedRegisterId || openRegister?.id || ''}
              onChange={(e) => onSelectRegister(Number(e.target.value))}
              className="rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-blue-900 transition-colors focus:border-blue-700 focus:outline-none"
            >
              {openRegisters.map((reg) => {
                const br = branches.find((b) => b.id === reg.branchId);
                return (
                  <option key={reg.id} value={reg.id}>
                    Caja #{reg.id} · {reg.shiftName} ({br?.name || `Suc. ${reg.branchId}`})
                  </option>
                );
              })}
            </select>
          ) : openRegister ? (
            <span className="font-semibold text-blue-800">
              Caja #{openRegister.id} · Turno {openRegister.shiftName}
              {branches.find((b) => b.id === openRegister.branchId)?.name
                ? ` (${branches.find((b) => b.id === openRegister.branchId)?.name})`
                : ''}
            </span>
          ) : (
            <span className="font-semibold text-amber-700">Caja Cerrada</span>
          )}
          <span className="text-slate-300">·</span>
          <span className="font-mono">PV {fiscalConfig?.pointOfSale || '0001'}</span>
          {executivePulseEnabled ? (
            <button
              type="button"
              disabled={nightlySummaryLoading}
              onClick={() =>
                void handleOpenNightlySummary(openRegister?.id ?? closedRegisters[0]?.id ?? null)
              }
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              title="Al finalizar el día, generá el Resumen Nocturno en 30 Segundos para enviarlo gratis ($0 vía wa.me) por WhatsApp"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Finalizar Día · Enviar WhatsApp
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onUpgradeEnterprise?.()}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              title="Exclusivo Plan Enterprise: enviar Resumen Nocturno en 30 Segundos por WhatsApp al finalizar el día"
            >
              <Crown className="h-3.5 w-3.5" />
              Finalizar Día WhatsApp (Enterprise)
            </button>
          )}
        </div>
      </div>

      {/* SECTION 1: POS COBRO & FACTURACIÓN ELECTRÓNICA */}
      {section === 'pos' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT: CUENTAS ABIERTAS POR MESA */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                  Cuentas Pendientes por Mesa ({unpaidByTable.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrderIds([]);
                    setIsPartialSplit(false);
                    setItemSplitMode(false);
                    setSelectedItemQtyByKey({});
                    setSplitDiners(1);
                    setInvTableCode('Mostrador');
                    setInvSubtotalPesos('');
                    setInvNotes('');
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  + Venta Mostrador
                </button>
              </div>

              {unpaidByTable.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                  No hay mesas con consumo pendiente de cobro. Podés cargar una venta de mostrador a
                  la derecha.
                </p>
              ) : (
                <div className="space-y-3">
                  {unpaidByTable.map((grp) => {
                    const allSelected = grp.orders.every((o) => selectedOrderIds.includes(o.id));
                    return (
                      <div
                        key={grp.tableCode}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          allSelected
                            ? 'border-blue-700 bg-sky-50/40'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-mono text-sm font-extrabold text-slate-900">
                              Mesa {grp.tableCode}
                            </p>
                            <p className="text-xs text-slate-500">
                              {grp.orders.length} pedido(s) ·{' '}
                              <span className="font-mono font-bold text-blue-800 tabular-nums">
                                {formatARS(grp.totalCents)}
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => selectTableForCheckout(grp.tableCode, grp.orders, 1)}
                            className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                          >
                            Cobrar Mesa
                          </button>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <Split className="h-3 w-3" />
                            Dividir cuenta:
                          </span>
                          {[2, 3, 4].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => selectTableForCheckout(grp.tableCode, grp.orders, n)}
                              className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              ÷{n} ({formatARS(Math.ceil(grp.totalCents / n))})
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => selectTableForCheckout(grp.tableCode, grp.orders, 1, true)}
                            className="rounded-md border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-sky-100"
                          >
                            Por ítems
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: FORMULARIO DE FACTURACIÓN ELECTRÓNICA & PAGO MIXTO */}
          <form
            onSubmit={(e) => void handleIssueInvoice(e)}
            className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
          >
            {invoiceBlockedNoRegister && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <div>
                    <p className="font-bold">Caja cerrada — Emisión bloqueada</p>
                    <p className="text-red-800">
                      Abrí un turno de caja para que los cobros ingresen al arqueo (o habilitá Modo Expreso en Config. Fiscal).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('register')}
                  className="rounded-xl bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                >
                  Ir a Abrir Caja
                </button>
              </div>
            )}

            {expressModeWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  <strong>Modo Expreso activo:</strong> no hay turno de caja abierto. Este comprobante se emitirá sin quedar vinculado a un arqueo de turno.
                </span>
              </div>
            )}

            {offlineRequiresTicketXError && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <div>
                    <p className="font-bold">Sin internet — ARCA/AFIP no disponible para {invType}</p>
                    <p className="text-red-900">
                      La autorización de CAE requiere conexión. Podés cambiar a <strong>Ticket X</strong> para cobrar igual ahora y sincronizar automáticamente al volver internet.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInvType('Ticket X')}
                  className="rounded-xl bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                >
                  Cambiar a Ticket X
                </button>
              </div>
            )}

            {!isOnline && invType === 'Ticket X' && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  <strong>Cobro Offline activo:</strong> el Ticket X se emitirá e imprimirá en el acto y quedará en la cola local para registrarse al volver internet.
                </span>
              </div>
            )}

            {isOnline && fiscalRequiresArcaError && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold">Falta configurar parámetros ARCA/AFIP para {invType}</p>
                    <p className="text-amber-900">
                      El local debe cargar CUIT (11 dígitos), certificado digital (.crt) y clave privada (.key) en Configuración Fiscal para emitir comprobantes con CAE real. Podés emitir <strong>Ticket X</strong> mientras tanto.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('fiscal')}
                  className="rounded-xl bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-900"
                >
                  Configurar ARCA
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                  Emisión de Comprobante y Cobro
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedOrderIds.length > 0
                    ? `Vinculado a ${selectedOrderIds.length} pedido(s) (${formatARS(selectedOrdersTotalCents)})${
                        itemSplitMode
                          ? ' · Selección por ítems'
                          : isPartialSplit
                            ? ` · Pago dividido (1/${splitDiners})`
                            : ''
                      }`
                    : 'Venta directa de mostrador / delivery'}
                </p>
              </div>
              {selectedOrderIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                    <input
                      type="checkbox"
                      checked={itemSplitMode}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setItemSplitMode(checked);
                        if (checked) {
                          applyItemizedSplitSelection(selectedItemQtyByKey);
                        } else if (!isPartialSplit) {
                          setInvSubtotalPesos(String(Math.round(selectedOrdersTotalCents / 100)));
                        }
                      }}
                    />
                    Por ítems consumidos
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={isPartialSplit}
                      onChange={(e) => {
                        setIsPartialSplit(e.target.checked);
                        if (!e.target.checked) {
                          setItemSplitMode(false);
                          setInvSubtotalPesos(String(Math.round(selectedOrdersTotalCents / 100)));
                        }
                      }}
                    />
                    Pago parcial (Split)
                  </label>
                </div>
              )}
            </div>

            {itemSplitMode && flattenedSelectedItems.length > 0 && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-2">
                <p className="text-xs font-bold text-blue-950">
                  Seleccioná las unidades a facturar en este comprobante:
                </p>
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {flattenedSelectedItems.map((it) => {
                    const chosen = selectedItemQtyByKey[it.key] || 0;
                    return (
                      <div
                        key={it.key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-sky-100 bg-white px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {it.productName}
                            {it.variantName ? ` (${it.variantName})` : ''}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {formatARS(it.unitPriceCents)} c/u · Máx {it.quantity}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              applyItemizedSplitSelection({
                                ...selectedItemQtyByKey,
                                [it.key]: Math.max(0, chosen - 1),
                              })
                            }
                            className="h-7 w-7 rounded-md border border-slate-300 font-bold text-slate-700 hover:bg-slate-100"
                          >
                            -
                          </button>
                          <span className="w-6 text-center font-mono font-bold tabular-nums">
                            {chosen}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              applyItemizedSplitSelection({
                                ...selectedItemQtyByKey,
                                [it.key]: Math.min(it.quantity, chosen + 1),
                              })
                            }
                            className="h-7 w-7 rounded-md border border-slate-300 font-bold text-slate-700 hover:bg-slate-100"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                Tipo Comprobante
                <select
                  value={invType}
                  onChange={(e) => {
                    const next = e.target.value as InvoiceType;
                    setInvType(next);
                    if (next === 'Factura A') {
                      setInvCustomerTaxCondition('Responsable Inscripto');
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                >
                  <option value="Factura B">Factura B (Cons. Final / Exento)</option>
                  <option value="Factura A">Factura A (Resp. Inscripto)</option>
                  <option value="Factura C">Factura C (Monotributo)</option>
                  <option value="Ticket X">Ticket X (Interno No Fiscal)</option>
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Mesa / Origen
                <input
                  type="text"
                  required
                  value={invTableCode}
                  onChange={(e) => setInvTableCode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Condición IVA Receptor
                <select
                  value={invCustomerTaxCondition}
                  onChange={(e) => setInvCustomerTaxCondition(e.target.value as TaxCondition)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                >
                  <option value="Consumidor Final">Consumidor Final</option>
                  <option value="Responsable Inscripto">Responsable Inscripto</option>
                  <option value="Monotributista">Monotributista</option>
                  <option value="Exento">Exento</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Razón Social / Cliente
                <input
                  type="text"
                  value={invCustomerName}
                  onChange={(e) => setInvCustomerName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                CUIT / DNI {invType === 'Factura A' ? '(requerido para Factura A)' : '(opcional)'}
                <input
                  type="text"
                  required={invType === 'Factura A'}
                  value={invCustomerTaxId}
                  onChange={(e) => setInvCustomerTaxId(e.target.value)}
                  placeholder="30-71234567-9"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                Subtotal Bruto (ARS)
                <input
                  type="number"
                  min="1"
                  required
                  readOnly={selectedOrderIds.length > 0 && !isPartialSplit}
                  value={invSubtotalPesos}
                  onChange={(e) => setInvSubtotalPesos(e.target.value)}
                  placeholder="25000"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none read-only:bg-slate-100"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Descuento / Cortesía (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={invDiscountPct}
                  onChange={(e) => setInvDiscountPct(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Propina (ARS)
                <input
                  type="number"
                  min="0"
                  value={invTipPesos}
                  onChange={(e) => setInvTipPesos(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
            </div>

            {discountPctNum > 0 && (
              <label className="block text-xs font-semibold text-slate-700">
                Motivo del descuento / cortesía ({discountPctNum}%)
                <input
                  type="text"
                  value={invDiscountReason}
                  onChange={(e) => setInvDiscountReason(e.target.value)}
                  placeholder="Ej: Promoción cliente frecuente / Cortesía encargado"
                  className="mt-1 w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2 text-xs transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
            )}

            {/* PAYMENT METHOD: SINGLE VS MULTI-METHOD SPLIT */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800">Forma de Pago</span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setMultiPaymentMode(false)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      !multiPaymentMode ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    1 Medio
                  </button>
                  <button
                    type="button"
                    onClick={() => setMultiPaymentMode(true)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      multiPaymentMode ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    Pago Mixto
                  </button>
                </div>
              </div>

              {!multiPaymentMode ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.entries(PAYMENT_METHOD_LABELS) as Array<[PaymentMethod, string]>).map(
                    ([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSingleMethod(k)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          singleMethod === k
                            ? 'border-blue-700 bg-sky-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {label}
                      </button>
                    ),
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {paymentParts.map((part, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <select
                        value={part.method}
                        onChange={(e) =>
                          setPaymentParts((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, method: e.target.value as PaymentMethod } : p,
                            ),
                          )
                        }
                        className="col-span-5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        placeholder="Monto ARS"
                        value={part.amountPesos}
                        onChange={(e) =>
                          setPaymentParts((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, amountPesos: e.target.value } : p,
                            ),
                          )
                        }
                        className="col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Lote / Cupón"
                        value={part.reference}
                        onChange={(e) =>
                          setPaymentParts((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, reference: e.target.value } : p,
                            ),
                          )
                        }
                        className="col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentParts((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                          )
                        }
                        className="col-span-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPaymentParts((prev) => [
                          ...prev,
                          { method: 'card', amountPesos: '', reference: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Agregar medio de pago
                    </button>
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        Math.abs(mixtoSumPesos - grandTotalPesos) <= 1
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      Cubierto: {formatARS(mixtoSumPesos * 100)} / {formatARS(grandTotalPesos * 100)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* FISCAL BREAKDOWN BAR */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-900 p-4 text-white sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-slate-400">Neto Gravado</p>
                <p className="font-mono text-sm font-bold tabular-nums">
                  {formatARS(netPreviewPesos * 100)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">IVA ({vatRateNum}%)</p>
                <p className="font-mono text-sm font-bold tabular-nums">
                  {formatARS(vatPreviewPesos * 100)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Desc. / Propina</p>
                <p className="font-mono text-xs font-semibold tabular-nums text-slate-200">
                  -{formatARS(discountPesos * 100)} / +{formatARS(tipPesosNum * 100)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-sky-300">Total a Cobrar</p>
                <p className="font-mono text-lg font-extrabold tabular-nums text-white">
                  {formatARS(grandTotalPesos * 100)}
                </p>
              </div>
            </div>

            {/* PAPERLESS DIGITAL RECEIPT TOGGLE */}
            {automatedMessagingEnabled ? (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold text-slate-800">
                    Ticket sin papel (Email automático o WhatsApp Web $0)
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Enviá por Email al cobrar o abrí el ticket prearmado en tu WhatsApp Web sin pagar API.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSendDigitalOnEmit('none')}
                    className={`rounded-md px-2.5 py-1 ${
                      sendDigitalOnEmit === 'none' ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    No enviar
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendDigitalOnEmit('whatsapp')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                      sendDigitalOnEmit === 'whatsapp'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    <MessageCircle className="h-3 w-3" />
                    WhatsApp ($0)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendDigitalOnEmit('email')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                      sendDigitalOnEmit === 'email'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    <Mail className="h-3 w-3" />
                    Email
                  </button>
                </div>
              </div>

              {sendDigitalOnEmit !== 'none' && (
                <div className="space-y-2">
                  <input
                    type={sendDigitalOnEmit === 'email' ? 'email' : 'text'}
                    required={sendDigitalOnEmit === 'email'}
                    value={digitalRecipient}
                    onChange={(e) => setDigitalRecipient(e.target.value)}
                    placeholder={
                      sendDigitalOnEmit === 'whatsapp'
                        ? 'WhatsApp del cliente (ej: +54 9 11 5555-1234)'
                        : 'Email del cliente (ej: cliente@correo.com)'
                    }
                    className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                  />
                  {sendDigitalOnEmit === 'whatsapp' && (
                    <p className="text-[11px] text-emerald-800">
                      Luego de emitir el comprobante se habilitará el botón directo a WhatsApp Web ($0) con el detalle prearmado.
                    </p>
                  )}
                </div>
              )}
            </div>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
                <strong>Ticket sin papel</strong> (Email automático y WhatsApp Web $0) incluido desde Plan Pro.
              </div>
            )}

            <button
              type="submit"
              disabled={
                busy ||
                invoiceBlockedNoRegister ||
                offlineRequiresTicketXError ||
                (isOnline && fiscalRequiresArcaError)
              }
              className="min-h-[44px] w-full rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {invoiceBlockedNoRegister
                ? 'Abrí una caja para emitir comprobantes'
                : offlineRequiresTicketXError
                  ? `Cambiá a Ticket X para cobrar sin internet`
                  : isOnline && fiscalRequiresArcaError
                    ? `Faltan parámetros ARCA (.crt/.key) para ${invType}`
                    : !isOnline
                      ? 'Cobrar y Emitir Ticket X (Offline)'
                      : `Confirmar Cobro y Emitir ${invType}`}
            </button>
          </form>
        </div>
      )}

      {/* SECTION 2: TURNO DE CAJA, MOVIMIENTOS Y ARQUEO POR BILLETES */}
      {section === 'register' && (
        <div className="space-y-6">
          {openRegisters.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Cajas Abiertas ({openRegisters.length}):
                </span>
                {openRegisters.map((reg) => {
                  const br = branches.find((b) => b.id === reg.branchId);
                  const active = reg.id === openRegister?.id;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => onSelectRegister(reg.id)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      #{reg.id} · {br?.name || `Suc. ${reg.branchId}`} ({reg.shiftName})
                    </button>
                  );
                })}
              </div>
              {branchesWithoutOpenRegister.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOpenExtraBranchForm((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showOpenExtraBranchForm ? 'Ocultar apertura' : 'Abrir Caja en otra Sucursal'}
                </button>
              )}
            </div>
          )}

          {(!openRegister || (showOpenExtraBranchForm && branchesWithoutOpenRegister.length > 0)) && (
            <form
              onSubmit={(e) => void handleOpenRegister(e)}
              className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
            >
              <div>
                <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
                  Apertura de Turno de Caja
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Declarando el fondo inicial en efectivo queda habilitado el registro de entradas,
                  salidas y cobros por turno en la sucursal elegida.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Sucursal
                  <select
                    value={openBranchId || branchesWithoutOpenRegister[0]?.id || branches[0]?.id || ''}
                    onChange={(e) => setOpenBranchId(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:outline-none"
                  >
                    {(openRegister ? branchesWithoutOpenRegister : branches).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Turno
                  <select
                    value={openShiftName}
                    onChange={(e) => setOpenShiftName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:outline-none"
                  >
                    <option value="Mañana">Mañana</option>
                    <option value="Mediodía">Mediodía</option>
                    <option value="Tarde">Tarde</option>
                    <option value="Noche">Noche</option>
                    <option value="General">Jornada Completa</option>
                  </select>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Fondo Inicial Efectivo (ARS)
                  <input
                    type="number"
                    min="0"
                    required
                    value={openingCashPesos}
                    onChange={(e) => setOpeningCashPesos(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Notas de apertura
                  <input
                    type="text"
                    value={openingNotes}
                    onChange={(e) => setOpeningNotes(e.target.value)}
                    placeholder="Cambio en caja..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={openBlindDrop}
                    onChange={(e) => setOpenBlindDrop(e.target.checked)}
                  />
                  Habilitar Arqueo Ciego (el cajero cuenta sin ver el efectivo esperado)
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Abrir Turno de Caja
                </button>
              </div>
            </form>
          )}
          {openRegister && (
            <section className="rounded-2xl border border-sky-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
                    Caja #{openRegister.id} · Turno {openRegister.shiftName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Abierta por {openRegister.openedByEmail} ·{' '}
                    {new Date(openRegister.openedAt).toLocaleString('es-AR')}
                    {openRegister.blindDrop ? ' · Modo Arqueo Ciego' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCloseModal((s) => !s)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {showCloseModal ? 'Ocultar Arqueo' : 'Cerrar Caja (Arqueo)'}
                </button>
              </div>

              {summary && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Fondo Inicial</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatARS(openRegister.openingAmountCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-3">
                    <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                      {openRegister.blindDrop ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      Efectivo Esperado
                    </p>
                    <p className="mt-1 font-mono text-sm font-extrabold text-emerald-800 tabular-nums">
                      {openRegister.blindDrop ? 'Oculto (Ciego)' : formatARS(summary.expectedCashCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Tarjetas</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatARS(summary.cardInCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Transferencias</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatARS(summary.transferInCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Mercado Pago</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatARS(summary.mercadoPagoInCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50 p-3">
                    <p className="text-[11px] text-sky-700">Propinas</p>
                    <p className="mt-1 font-mono text-sm font-bold text-sky-900 tabular-nums">
                      {formatARS(summary.tipsTotalCents)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-red-50 p-3">
                    <p className="text-[11px] text-red-700">Salidas / Retiros</p>
                    <p className="mt-1 font-mono text-sm font-bold text-red-700 tabular-nums">
                      {formatARS(summary.totalExpenseCents)}
                    </p>
                  </div>
                </div>
              )}

              {/* ARQUEO CON CONTADOR DE BILLETES */}
              {showCloseModal && (
                <form
                  onSubmit={(e) => void handleCloseRegister(e)}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                      Conteo Físico y Cierre de Turno
                    </h3>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setUseBillCounter(true)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                          useBillCounter ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Por Billetes
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseBillCounter(false)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                          !useBillCounter ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Monto Directo
                      </button>
                    </div>
                  </div>

                  {useBillCounter ? (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
                      {ARG_BILL_DENOMINATIONS.map((denom) => {
                        const qty = Math.max(0, Math.floor(Number(billCounts[denom] || 0)));
                        return (
                          <label
                            key={denom}
                            className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                          >
                            <span className="block font-mono font-bold text-slate-900">
                              ${denom.toLocaleString('es-AR')}
                            </span>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={billCounts[denom] || ''}
                              onChange={(e) =>
                                setBillCounts((prev) => ({ ...prev, [denom]: e.target.value }))
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
                            />
                            <span className="mt-1 block font-mono text-[10px] text-slate-500 tabular-nums">
                              = {formatARS(denom * qty * 100)}
                            </span>
                          </label>
                        );
                      })}
                      <label className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs">
                        <span className="block font-bold text-slate-900">Monedas/Varios</span>
                        <input
                          type="number"
                          min="0"
                          value={coinsExtraPesos}
                          onChange={(e) => setCoinsExtraPesos(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </label>
                    </div>
                  ) : (
                    <label className="block max-w-xs text-xs font-semibold text-slate-700">
                      Total Efectivo Contado (ARS)
                      <input
                        type="number"
                        min="0"
                        required
                        value={manualDeclaredPesos}
                        onChange={(e) => setManualDeclaredPesos(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
                      />
                    </label>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
                    <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2.5">
                      <p className="text-[11px] text-slate-500">Total Contado Declarado</p>
                      <p className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
                        {formatARS(effectiveDeclaredPesos * 100)}
                      </p>
                      {!openRegister.blindDrop && summary && (
                        <p
                          className={`font-mono text-xs font-bold tabular-nums ${
                            effectiveDeclaredPesos * 100 - summary.expectedCashCents === 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          Diferencia:{' '}
                          {formatARS(effectiveDeclaredPesos * 100 - summary.expectedCashCents)}
                        </p>
                      )}
                    </div>

                    <label className="block text-xs font-semibold text-slate-700">
                      Observaciones de Arqueo
                      <input
                        type="text"
                        value={closingNotes}
                        onChange={(e) => setClosingNotes(e.target.value)}
                        placeholder="Novedades de turno / retiros..."
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[42px] rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
                    >
                      Confirmar Arqueo y Cerrar Caja
                    </button>
                  </div>

                  {executivePulseEnabled ? (
                    <label className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-semibold text-emerald-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendNightlyWaOnClose}
                        onChange={(e) => setSendNightlyWaOnClose(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-emerald-700"
                      />
                      <span>
                        Al finalizar el día, abrir el{' '}
                        <strong>Resumen Nocturno en 30 Segundos</strong> para enviarlo por WhatsApp{' '}
                        <span className="font-mono text-[11px] text-emerald-800">($0 gratis vía wa.me)</span>
                      </span>
                    </label>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
                      <span>
                        <strong>Exclusivo Plan Enterprise:</strong> al cerrar la caja podés generar el
                        Resumen Nocturno en 30s para enviar por WhatsApp ($0).
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpgradeEnterprise?.()}
                        className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                      >
                        Ver Enterprise
                      </button>
                    </div>
                  )}
                </form>
              )}
            </section>
          )}

          {/* MOVIMIENTOS DE CAJA + HISTORIAL DE TURNOS */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={(e) => void handleCreateMovement(e)}
              className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 h-fit"
            >
              <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
                Registrar Entrada o Salida de Caja
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMovType('income');
                    setMovCategory('refuerzo_cambio');
                  }}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                    movType === 'income'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <ArrowUpCircle className="h-4 w-4" />
                  Entrada
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMovType('expense');
                    setMovCategory('proveedor');
                  }}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                    movType === 'expense'
                      ? 'border-red-700 bg-red-50 text-red-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <ArrowDownCircle className="h-4 w-4" />
                  Salida
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Concepto
                  <select
                    value={movCategory}
                    onChange={(e) => setMovCategory(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  >
                    {movType === 'expense' ? (
                      <>
                        <option value="proveedor">Pago a Proveedor / Insumos</option>
                        <option value="retiro_gerencia">Retiro de Socio / Gerencia</option>
                        <option value="sueldos">Adelanto de Sueldo</option>
                        <option value="servicios">Servicios / Limpieza / Hielo</option>
                        <option value="devolucion">Devolución a Cliente</option>
                      </>
                    ) : (
                      <>
                        <option value="refuerzo_cambio">Refuerzo de Cambio</option>
                        <option value="cobro_externo">Cobro Cuenta Corriente / Evento</option>
                        <option value="otro_ingreso">Otro Ingreso</option>
                      </>
                    )}
                  </select>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Medio
                  <select
                    value={movMethod}
                    onChange={(e) => setMovMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Importe (ARS)
                  <input
                    type="number"
                    min="1"
                    required
                    value={movAmountPesos}
                    onChange={(e) => setMovAmountPesos(e.target.value)}
                    placeholder="15000"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Detalle / N° Remito
                  <input
                    type="text"
                    required
                    value={movDescription}
                    onChange={(e) => setMovDescription(e.target.value)}
                    placeholder="Ej: Carnicería Remito 441"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={!openRegister || busy}
                className="min-h-[42px] w-full rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                {openRegister
                  ? `Guardar ${movType === 'income' ? 'Entrada' : 'Salida'}`
                  : 'Abrí un turno de caja primero'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-5">
              <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Libro Diario de Movimientos ({movements.length})
                  </h3>
                  <button
                    type="button"
                    disabled={movements.length === 0}
                    onClick={() => {
                      downloadCsvFile(
                        `movimientos-caja-t${tenantId}.csv`,
                        buildCashMovementsCsv(movements),
                      );
                      onFeedback('Archivo de movimientos exportado para contabilidad.');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5 text-blue-700" />
                    Exportar Movimientos
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {movements.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Sin movimientos registrados.
                    </p>
                  ) : (
                    movements.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{m.description}</p>
                          <p className="text-[11px] text-slate-500">
                            {PAYMENT_METHOD_LABELS[m.paymentMethod]} · {m.category} ·{' '}
                            {new Date(m.createdAt).toLocaleTimeString('es-AR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            m.type === 'income' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.type === 'income' ? '+' : '-'}
                          {formatARS(m.amountCents)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Historial de Arqueos de Turno ({closedRegisters.length})
                  </h3>
                  {executivePulseEnabled ? (
                    <button
                      type="button"
                      disabled={nightlySummaryLoading}
                      onClick={() => void handleOpenNightlySummary(closedRegisters[0]?.id ?? null)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Resumen Nocturno WhatsApp ($0)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpgradeEnterprise?.()}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Crown className="h-3.5 w-3.5" />
                      Resumen Nocturno WhatsApp (Enterprise)
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 font-bold">Turno</th>
                        <th className="px-3 py-2.5 font-bold text-right">Esperado</th>
                        <th className="px-3 py-2.5 font-bold text-right">Contado</th>
                        <th className="px-3 py-2.5 font-bold text-right">Tarj. + Dig.</th>
                        <th className="px-3 py-2.5 font-bold text-right">Diferencia</th>
                        <th className="px-3 py-2.5 font-bold text-right">Resumen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {closedRegisters.map((reg) => (
                        <tr key={reg.id}>
                          <td className="px-3 py-2 text-slate-700">
                            #{reg.id} · {reg.shiftName} ·{' '}
                            {reg.closedAt
                              ? new Date(reg.closedAt).toLocaleDateString('es-AR')
                              : ''}
                          </td>
                          <td className="px-3 py-2 font-mono text-right tabular-nums">
                            {formatARS(reg.expectedCashCents)}
                          </td>
                          <td className="px-3 py-2 font-mono text-right tabular-nums">
                            {formatARS(reg.declaredCashCents || 0)}
                          </td>
                          <td className="px-3 py-2 font-mono text-right tabular-nums text-slate-600">
                            {formatARS((reg.cardTotalCents || 0) + (reg.digitalTotalCents || 0))}
                          </td>
                          <td
                            className={`px-3 py-2 font-mono font-bold text-right tabular-nums ${
                              (reg.differenceCents || 0) === 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {formatARS(reg.differenceCents || 0)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {executivePulseEnabled ? (
                              <button
                                type="button"
                                disabled={nightlySummaryLoading}
                                onClick={() => void handleOpenNightlySummary(reg.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <MessageCircle className="h-3 w-3" />
                                WhatsApp
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onUpgradeEnterprise?.()}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                <Lock className="h-3 w-3 text-amber-600" />
                                Enterprise
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: COMPROBANTES ELECTRÓNICOS, NOTAS DE CRÉDITO Y CIERRE X / Z */}
      {section === 'closures' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
                Cierres Fiscales de Jornada (Reporte X / Cierre Z)
              </h2>
              <p className="text-xs text-slate-500">
                El <strong>Reporte X</strong> consulta el acumulado parcial sin cerrar período. El{' '}
                <strong>Cierre Z</strong> consolida IVA, neto y rango de comprobantes diarios.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFiscalClosure('X')}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                Emitir Corte X
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFiscalClosure('Z')}
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
              >
                Ejecutar Cierre Z Diario
              </button>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Comprobantes Electrónicos Emitidos ({invoices.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={invoices.length === 0}
                  onClick={() => {
                    downloadCsvFile(
                      `libro-iva-ventas-t${tenantId}.csv`,
                      buildLibroIvaVentasCsv(invoices),
                    );
                    onFeedback('Libro IVA Ventas descargado.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5 text-blue-700" />
                  Exportar Libro IVA
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await fetch(`/api/admin/cash/export-zip?tenantId=${tenantId}`, {
                        headers: { Authorization: `Bearer ${authToken}` },
                      });
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        throw new Error(err.error || 'No se pudo descargar el ZIP contable.');
                      }
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `siberica-contabilidad-t${tenantId}.zip`;
                      a.click();
                      URL.revokeObjectURL(url);
                      onFeedback('Paquete contable (.zip) descargado.');
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Error descargando ZIP.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-sky-300" />
                  Descargar ZIP Contable
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-bold">Comprobante</th>
                    <th className="px-3 py-2.5 font-bold">Cliente / Mesa</th>
                    <th className="px-3 py-2.5 font-bold">CAE</th>
                    <th className="px-3 py-2.5 font-bold text-right">Neto / IVA</th>
                    <th className="px-3 py-2.5 font-bold text-right">Total</th>
                    <th className="px-3 py-2.5 font-bold">Estado</th>
                    <th className="px-3 py-2.5 font-bold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => {
                    const isCreditNote = inv.invoiceType.startsWith('Nota de Crédito');
                    return (
                      <tr key={inv.id}>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">
                          {inv.invoiceType} {inv.invoiceNumber}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {inv.customerName}
                          {inv.customerTaxId ? ` (${inv.customerTaxId})` : ''} · {inv.tableCode}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                          {inv.cae || 'No fiscal'}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-right tabular-nums text-slate-600">
                          {formatARS(inv.netAmountCents)} / {formatARS(inv.vatAmountCents)}
                        </td>
                        <td
                          className={`px-3 py-2.5 font-mono font-bold text-right tabular-nums ${
                            isCreditNote ? 'text-red-700' : 'text-blue-800'
                          }`}
                        >
                          {isCreditNote ? '-' : ''}
                          {formatARS(inv.totalCents)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-semibold text-slate-700">
                            {inv.status === 'credited' ? 'Anulado (NC)' : 'Vigente'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            className="font-semibold text-blue-700 hover:underline"
                          >
                            Ticket / QR
                          </button>
                          {automatedMessagingEnabled && (
                            <button
                              type="button"
                              onClick={() => {
                                setDigitalTargetInvoice(inv);
                                setDigitalChannel('whatsapp');
                                setDigitalSendTo('');
                              }}
                              className="font-semibold text-emerald-700 hover:underline"
                            >
                              Ticket Digital
                            </button>
                          )}
                          {inv.status === 'issued' && !isCreditNote && (
                            <button
                              type="button"
                              onClick={() => setCreditNoteTarget(inv)}
                              className="font-semibold text-red-700 hover:underline"
                            >
                              Anular (NC)
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Historial de Cierres X / Z ({fiscalClosures.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-bold">Cierre</th>
                    <th className="px-3 py-2.5 font-bold">Rango Comprobantes</th>
                    <th className="px-3 py-2.5 font-bold text-right">Comp. / NC</th>
                    <th className="px-3 py-2.5 font-bold text-right">Neto</th>
                    <th className="px-3 py-2.5 font-bold text-right">IVA</th>
                    <th className="px-3 py-2.5 font-bold text-right">Total</th>
                    <th className="px-3 py-2.5 font-bold text-right">Ver</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fiscalClosures.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">
                        {c.closureType} #{String(c.zNumber).padStart(4, '0')} · PV {c.pointOfSale}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {c.fromInvoiceNumber} → {c.toInvoiceNumber}
                      </td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {c.invoicesCount} / {c.creditNotesCount}
                      </td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {formatARS(c.netCents)}
                      </td>
                      <td className="px-3 py-2 font-mono text-right tabular-nums">
                        {formatARS(c.vatCents)}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-blue-800 text-right tabular-nums">
                        {formatARS(c.totalCents)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setPreviewClosure(c)}
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          Imprimir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 4: CONFIGURACIÓN FISCAL AFIP/ARCA */}
      {section === 'fiscal' && (
        <form
          onSubmit={(e) => void handleSaveFiscalConfig(e)}
          className="max-w-3xl rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
        >
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
              Configuración Fiscal del Restaurante (ARCA / AFIP)
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Estos datos figuran en la cabecera de todos los comprobantes electrónicos, tickets QR
              y Cierres Z.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Razón Social
              <input
                type="text"
                required
                value={fcLegalName}
                onChange={(e) => setFcLegalName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              CUIT
              <input
                type="text"
                value={fcCuit}
                onChange={(e) => setFcCuit(e.target.value)}
                placeholder="30-71234567-9"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-700">
              Condición frente al IVA
              <select
                value={fcTaxCondition}
                onChange={(e) => setFcTaxCondition(e.target.value as TaxCondition)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                <option value="Responsable Inscripto">Responsable Inscripto</option>
                <option value="Monotributista">Monotributista</option>
                <option value="Exento">Exento</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Punto de Venta (4 dígitos)
              <input
                type="text"
                maxLength={4}
                value={fcPos}
                onChange={(e) => setFcPos(e.target.value)}
                placeholder="0001"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Alícuota IVA Default (%)
              <select
                value={fcVatRate}
                onChange={(e) => setFcVatRate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                <option value="21">21%</option>
                <option value="10">10.5% / Reducida</option>
                <option value="0">0% (Exento)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-700">
              Modo de Emisión
              <select
                value={fcMode}
                onChange={(e) => setFcMode(e.target.value as FiscalEmissionMode)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                <option value="electronic_wsfe">Factura Electrónica ARCA / AFIP</option>
                <option value="internal">Solo Ticket Interno (No Fiscal)</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Ingresos Brutos (IIBB)
              <input
                type="text"
                value={fcIibb}
                onChange={(e) => setFcIibb(e.target.value)}
                placeholder="901-123456-7"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Inicio de Actividades
              <input
                type="text"
                value={fcActivityStart}
                onChange={(e) => setFcActivityStart(e.target.value)}
                placeholder="01/03/2024"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={fcAllowNoRegister}
              onChange={(e) => setFcAllowNoRegister(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-amber-700"
            />
            <span>
              <strong className="block font-bold text-slate-900">
                Permitir emitir comprobantes sin caja abierta (Modo Expreso)
              </strong>
              <span className="text-[11px] text-slate-600">
                Por defecto se exige abrir un turno de caja para que cada cobro quede en el arqueo. Activá esto solo si querés facturar sin abrir caja.
              </span>
            </span>
          </label>

          {/* REAL ARCA / AFIP WSAA + WSFEv1 CREDENTIALS */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                  Conexión Real ARCA / AFIP en vivo
                </h3>
                <p className="text-[11px] text-slate-500">
                  Cargá tu certificado digital (.crt) y clave privada (.key) emitidos en ARCA para
                  solicitar CAE oficial en tiempo real.
                </p>
              </div>
              <span
                className={`text-[11px] font-bold ${
                  fiscalConfig?.hasAfipCertificate && fiscalConfig?.hasAfipPrivateKey
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {fiscalConfig?.hasAfipCertificate && fiscalConfig?.hasAfipPrivateKey
                  ? 'Certificado y clave configurados'
                  : 'Faltan parámetros ARCA (.crt y .key requeridos para Factura A/B/C)'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Entorno ARCA
                <select
                  value={fcAfipEnv}
                  onChange={(e) =>
                    setFcAfipEnv(e.target.value === 'produccion' ? 'produccion' : 'homologacion')
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="homologacion">Homologación / Pruebas</option>
                  <option value="produccion">Producción (CAE Fiscal Real)</option>
                </select>
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  disabled={testingAfip}
                  onClick={() => void handleTestAfip()}
                  className="min-h-[38px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  {testingAfip ? 'Probando conexión con ARCA...' : 'Probar Conexión ARCA'}
                </button>
              </div>
            </div>

            {afipTestResult && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  afipTestResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <p className="font-bold">
                  {afipTestResult.ok ? 'Conexión ARCA OK' : 'Diagnóstico ARCA'}:{' '}
                  {afipTestResult.message}
                </p>
                <p className="mt-0.5 font-mono text-[11px]">
                  Servidores ARCA: {afipTestResult.wsfeDummy} · Certificado:{' '}
                  {afipTestResult.wsaaAuthenticated ? 'Autenticado' : 'Sin ticket'}
                  {afipTestResult.lastAuthorizedFacturaB !== null
                    ? ` · Último comp. B: ${afipTestResult.lastAuthorizedFacturaB}`
                    : ''}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Certificado X.509 (.crt / PEM)
                <input
                  type="file"
                  accept=".crt,.pem,.cer,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then((txt) => setFcAfipCertPem(txt));
                  }}
                  className="mt-1 block w-full text-[11px] text-slate-600"
                />
                <textarea
                  rows={3}
                  value={fcAfipCertPem}
                  onChange={(e) => setFcAfipCertPem(e.target.value)}
                  placeholder={
                    fiscalConfig?.hasAfipCertificate
                      ? 'Certificado guardado en servidor (pegá uno nuevo para reemplazar)'
                      : '-----BEGIN CERTIFICATE-----'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Clave Privada RSA (.key / PEM)
                <input
                  type="file"
                  accept=".key,.pem,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then((txt) => setFcAfipKeyPem(txt));
                  }}
                  className="mt-1 block w-full text-[11px] text-slate-600"
                />
                <textarea
                  rows={3}
                  value={fcAfipKeyPem}
                  onChange={(e) => setFcAfipKeyPem(e.target.value)}
                  placeholder={
                    fiscalConfig?.hasAfipPrivateKey
                      ? 'Clave privada guardada en servidor (pegá una nueva para reemplazar)'
                      : '-----BEGIN PRIVATE KEY-----'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            {(fiscalConfig?.hasAfipCertificate || fiscalConfig?.hasAfipPrivateKey) && (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-red-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fcClearCerts}
                  onChange={(e) => setFcClearCerts(e.target.checked)}
                />
                Limpiar certificado y clave privada guardados al guardar
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <CheckCircle2 className="h-4 w-4" />
            Guardar Configuración Fiscal
          </button>
        </form>
      )}

      {/* THERMAL RECEIPT / QR MODAL */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-500">Vista Previa Térmica 80mm</span>
              <button
                type="button"
                onClick={() => {
                  setPreviewInvoice(null);
                  setPreviewWhatsAppPhone('');
                }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 font-mono text-xs text-slate-900 space-y-2">
              <div className="text-center border-b border-dashed border-slate-300 pb-2">
                <p className="text-sm font-extrabold">{fiscalConfig?.legalName || tenantName}</p>
                {fiscalConfig?.cuit && <p>CUIT: {fiscalConfig.cuit}</p>}
                <p>{fiscalConfig?.taxCondition || 'Responsable Inscripto'}</p>
                {fiscalConfig?.iibb && <p>IIBB: {fiscalConfig.iibb}</p>}
              </div>

              <div className="flex justify-between font-bold">
                <span>{previewInvoice.invoiceType}</span>
                <span>N° {previewInvoice.invoiceNumber}</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Fecha: {new Date(previewInvoice.createdAt).toLocaleString('es-AR')}
              </p>
              <p className="text-[11px] text-slate-600">
                Cliente: {previewInvoice.customerName}
                {previewInvoice.customerTaxId ? ` (${previewInvoice.customerTaxId})` : ''}
              </p>
              <p className="text-[11px] text-slate-600">Origen: {previewInvoice.tableCode}</p>

              <div className="border-y border-dashed border-slate-300 py-2 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatARS(previewInvoice.subtotalCents)}</span>
                </div>
                {previewInvoice.discountCents > 0 && (
                  <div className="flex justify-between">
                    <span>Descuento</span>
                    <span>-{formatARS(previewInvoice.discountCents)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>Neto Gravado</span>
                  <span>{formatARS(previewInvoice.netAmountCents)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>IVA ({previewInvoice.vatRate}%)</span>
                  <span>{formatARS(previewInvoice.vatAmountCents)}</span>
                </div>
                {previewInvoice.tipCents > 0 && (
                  <div className="flex justify-between">
                    <span>Propina</span>
                    <span>{formatARS(previewInvoice.tipCents)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-sm font-extrabold">
                  <span>TOTAL</span>
                  <span>{formatARS(previewInvoice.totalCents)}</span>
                </div>
              </div>

              {previewInvoice.cae && buildAfipQrString(previewInvoice) && (
                <div className="pt-2 flex flex-col items-center gap-2 text-center">
                  <QRCodeSVG value={buildAfipQrString(previewInvoice)} size={96} />
                  <p className="text-[11px] font-bold">CAE: {previewInvoice.cae}</p>
                  <p className="text-[10px] text-slate-500">
                    Vto. CAE: {previewInvoice.caeDueDate}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleEscPosInvoicePrint(previewInvoice)}
                className="inline-flex flex-1 min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Printer className="h-4 w-4" />
                Imprimir Ticket Térmico
              </button>
              {automatedMessagingEnabled &&
                (() => {
                  const directWaUrl = previewWhatsAppPhone
                    ? buildWhatsAppUrl(
                        previewWhatsAppPhone,
                        buildDigitalInvoiceMessage(previewInvoice),
                      )
                    : '';
                  return directWaUrl ? (
                    <a
                      href={directWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Enviar por WhatsApp ($0)
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDigitalTargetInvoice(previewInvoice);
                        setDigitalChannel('whatsapp');
                        setDigitalSendTo(previewWhatsAppPhone);
                      }}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Enviar Sin Papel
                    </button>
                  );
                })()}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Navegador
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewInvoice(null);
                  setPreviewWhatsAppPhone('');
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SEND PAPERLESS DIGITAL TICKET MODAL */}
      {digitalTargetInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => {
              if (digitalChannel === 'whatsapp') {
                e.preventDefault();
                return;
              }
              void handleSendDigitalReceipt(e);
            }}
            className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                  Enviar Ticket Sin Papel
                </h3>
                <p className="text-xs text-slate-500">
                  {digitalTargetInvoice.invoiceType} {digitalTargetInvoice.invoiceNumber} ·{' '}
                  {formatARS(digitalTargetInvoice.totalCents)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDigitalTargetInvoice(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDigitalChannel('whatsapp')}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                  digitalChannel === 'whatsapp'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp Web ($0)
              </button>
              <button
                type="button"
                onClick={() => setDigitalChannel('email')}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                  digitalChannel === 'email'
                    ? 'border-blue-700 bg-sky-50 text-blue-900'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <Mail className="h-4 w-4" />
                Email Automático
              </button>
            </div>

            <label className="block text-xs font-semibold text-slate-700">
              {digitalChannel === 'whatsapp' ? 'Número de WhatsApp' : 'Correo electrónico'}
              <input
                type={digitalChannel === 'email' ? 'email' : 'text'}
                required
                value={digitalSendTo}
                onChange={(e) => setDigitalSendTo(e.target.value)}
                placeholder={
                  digitalChannel === 'whatsapp' ? '+54 9 11 5555-1234' : 'cliente@correo.com'
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDigitalTargetInvoice(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              {digitalChannel === 'whatsapp' ? (
                (() => {
                  const waUrl = buildWhatsAppUrl(
                    digitalSendTo,
                    buildDigitalInvoiceMessage(digitalTargetInvoice),
                  );
                  return waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        setDigitalTargetInvoice(null);
                        setDigitalSendTo('');
                      }}
                      className="flex flex-1 min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 text-xs font-bold text-white hover:bg-emerald-800"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Abrir WhatsApp ($0)
                    </a>
                  ) : (
                    <span className="flex flex-1 min-h-[40px] items-center justify-center rounded-xl bg-slate-200 px-3 text-xs font-semibold text-slate-500">
                      Ingresá un teléfono válido
                    </span>
                  );
                })()
              ) : (
                <button
                  type="submit"
                  disabled={sendingDigital}
                  className="flex-1 min-h-[40px] rounded-xl bg-blue-700 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {sendingDigital ? 'Enviando...' : 'Enviar Email'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* CREDIT NOTE MODAL */}
      {creditNoteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleIssueCreditNote(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
              Emitir Nota de Crédito
            </h3>
            <p className="text-xs text-slate-600">
              Se anulará contablemente{' '}
              <strong className="font-mono">
                {creditNoteTarget.invoiceType} {creditNoteTarget.invoiceNumber}
              </strong>{' '}
              por {formatARS(creditNoteTarget.totalCents)} sin eliminar el registro fiscal.
            </p>
            <label className="block text-xs font-semibold text-slate-700">
              Motivo de anulación
              <input
                type="text"
                required
                value={creditReason}
                onChange={(e) => setCreditReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreditNoteTarget(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[40px] rounded-xl bg-red-700 text-xs font-bold text-white hover:bg-red-800"
              >
                Confirmar Nota de Crédito
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FISCAL Z/X CLOSURE PRINT MODAL */}
      {previewClosure && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-500">
                Cierre {previewClosure.closureType} #{String(previewClosure.zNumber).padStart(4, '0')}
              </span>
              <button
                type="button"
                onClick={() => setPreviewClosure(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 font-mono text-xs space-y-1.5">
              <p className="text-center text-sm font-extrabold">
                CIERRE {previewClosure.closureType} N°{' '}
                {String(previewClosure.zNumber).padStart(4, '0')}
              </p>
              <p className="text-center text-[11px] text-slate-600">
                {fiscalConfig?.legalName || tenantName} · PV {previewClosure.pointOfSale}
              </p>
              <div className="border-t border-dashed border-slate-300 pt-2 space-y-1">
                <div className="flex justify-between">
                  <span>Desde</span>
                  <span>{previewClosure.fromInvoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span>Hasta</span>
                  <span>{previewClosure.toInvoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span>Emitidos / NC</span>
                  <span>
                    {previewClosure.invoicesCount} / {previewClosure.creditNotesCount}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Neto Gravado</span>
                  <span>{formatARS(previewClosure.netCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>IVA Total</span>
                  <span>{formatARS(previewClosure.vatCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Efectivo</span>
                  <span>{formatARS(previewClosure.cashCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tarjetas</span>
                  <span>{formatARS(previewClosure.cardCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Digital / MP / Transf.</span>
                  <span>{formatARS(previewClosure.digitalCents)}</span>
                </div>
                <div className="flex justify-between border-t border-dashed border-slate-300 pt-1 text-sm font-extrabold">
                  <span>TOTAL PERIODO</span>
                  <span>{formatARS(previewClosure.totalCents)}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" />
              Imprimir Cierre {previewClosure.closureType}
            </button>
          </div>
        </div>
      )}

      {nightlySummaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="my-auto w-full max-w-lg rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  Solo Plan Enterprise · Cierre del Día ($0 vía wa.me)
                </p>
                <h3 className="mt-0.5 font-display text-base font-extrabold text-slate-900">
                  Resumen Nocturno en 30 Segundos · WhatsApp
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNightlySummaryModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="block text-xs font-semibold text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="nightly-whatsapp-phone">
                  Número de WhatsApp (precargado del registro · editable a cualquier número)
                </label>
                {nightlySummaryModal.defaultPhone &&
                  nightlyWhatsAppPhone.trim() !== nightlySummaryModal.defaultPhone && (
                    <button
                      type="button"
                      onClick={() => {
                        setNightlyWhatsAppPhone(nightlySummaryModal.defaultPhone);
                        try {
                          window.localStorage.removeItem(`siberica_nightly_wa_phone_${tenantId}`);
                          window.localStorage.removeItem(`siberica_owner_wa_phone_${tenantId}`);
                        } catch {
                          // Ignore storage error
                        }
                      }}
                      className="text-[11px] font-bold text-blue-700 hover:underline"
                    >
                      Usar nro. registrado ({nightlySummaryModal.defaultPhone})
                    </button>
                  )}
              </div>
              <input
                id="nightly-whatsapp-phone"
                type="tel"
                value={nightlyWhatsAppPhone}
                onChange={(e) => {
                  const next = e.target.value;
                  setNightlyWhatsAppPhone(next);
                  try {
                    window.localStorage.setItem(`siberica_nightly_wa_phone_${tenantId}`, next);
                  } catch {
                    // Ignore storage error
                  }
                }}
                placeholder="Ej: 1155667788 (vacío para elegir contacto en WhatsApp)"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>

            <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-[11px] leading-relaxed text-slate-800">
              {nightlySummaryModal.summaryText}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={
                  buildWhatsAppUrl(nightlyWhatsAppPhone, nightlySummaryModal.summaryText) ||
                  `https://wa.me/?text=${encodeURIComponent(nightlySummaryModal.summaryText.trim())}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <MessageCircle className="h-4 w-4" />
                Enviar por WhatsApp ($0)
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(nightlySummaryModal.summaryText)
                    .then(() => {
                      setNightlyCopied(true);
                      window.setTimeout(() => setNightlyCopied(false), 2000);
                    });
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                {nightlyCopied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-700" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-slate-600" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <SupervisorPinOverrideModal
        open={Boolean(supervisorOverride)}
        title={
          supervisorOverride?.action === 'credit_note'
            ? 'Autorizar Nota de Crédito'
            : 'Autorizar Descuento Especial'
        }
        description={supervisorOverride?.description || ''}
        busy={supervisorBusy}
        error={supervisorOverrideError}
        onClose={() => {
          setSupervisorOverride(null);
          setSupervisorOverrideError(null);
        }}
        onConfirm={(override) => {
          if (supervisorOverride?.action === 'credit_note') {
            void submitCreditNoteRequest(override);
          } else if (supervisorOverride?.action === 'invoice') {
            void submitInvoiceRequest(override);
          }
        }}
      />
    </div>
  );
}
