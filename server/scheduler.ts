import type { SchedulerRunSummary, SchedulerStatePort } from './ports/index.ts';

export interface SchedulerCallbacks {
  stateStore: SchedulerStatePort;
  onBillingCycle: (actorEmail: string) => Promise<unknown>;
  onPurgeLogs: (retentionDays: number, actorEmail: string) => Promise<unknown>;
  onReservationReminders?: () => Promise<unknown>;
  onBrainSweep?: () => Promise<unknown>;
}

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const BRAIN_SWEEP_INTERVAL_MS = 60 * 1000;
const MIN_DAILY_GAP_MS = 23 * 60 * 60 * 1000;

let schedulerTimer: NodeJS.Timeout | null = null;
let brainSweepTimer: NodeJS.Timeout | null = null;
let isTickRunning = false;
let isBrainSweepRunning = false;

export async function runSchedulerTick(
  callbacks: SchedulerCallbacks,
  force = false,
): Promise<SchedulerRunSummary> {
  if (isTickRunning) {
    return {
      ranBilling: false,
      ranPurge: false,
      ranReservationReminders: false,
      skippedReason: 'already_running',
    };
  }
  isTickRunning = true;
  let ranBilling = false;
  let ranPurge = false;
  let ranReservationReminders = false;

  try {
    const settings = await callbacks.stateStore.getSchedulerState();
    if (!settings) {
      return {
        ranBilling: false,
        ranPurge: false,
        ranReservationReminders: false,
        skippedReason: 'no_settings',
      };
    }

    const now = new Date();
    const billingDue =
      force ||
      !settings.lastBillingRunAt ||
      now.getTime() - new Date(settings.lastBillingRunAt).getTime() >= MIN_DAILY_GAP_MS;

    if (settings.autoBillingEnabled && billingDue) {
      await callbacks.onBillingCycle('scheduler@siberica.system');
      await callbacks.stateStore.markBillingRunAt(settings.id, now);
      ranBilling = true;
    }

    const purgeDue =
      force ||
      !settings.lastPurgeRunAt ||
      now.getTime() - new Date(settings.lastPurgeRunAt).getTime() >= MIN_DAILY_GAP_MS;

    if (purgeDue) {
      await callbacks.onPurgeLogs(settings.auditRetentionDays || 90, 'scheduler@siberica.system');
      await callbacks.stateStore.markPurgeRunAt(settings.id, now);
      ranPurge = true;
    }

    if (callbacks.onReservationReminders) {
      await callbacks.onReservationReminders();
      ranReservationReminders = true;
    }

    return { ranBilling, ranPurge, ranReservationReminders };
  } catch (err) {
    console.error('[SIBERICA Scheduler] Error ejecutando tarea programada:', err);
    return { ranBilling, ranPurge, ranReservationReminders, skippedReason: 'error' };
  } finally {
    isTickRunning = false;
  }
}

export function startBackgroundScheduler(callbacks: SchedulerCallbacks): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
  }
  if (brainSweepTimer) {
    clearInterval(brainSweepTimer);
  }
  const bootTimer = setTimeout(() => {
    void runSchedulerTick(callbacks, false);
  }, 45_000);
  bootTimer.unref?.();

  schedulerTimer = setInterval(() => {
    void runSchedulerTick(callbacks, false);
  }, CHECK_INTERVAL_MS);
  schedulerTimer.unref?.();

  if (callbacks.onBrainSweep) {
    const runBrain = async () => {
      if (isBrainSweepRunning) return;
      isBrainSweepRunning = true;
      try {
        await callbacks.onBrainSweep?.();
      } catch (err) {
        console.error('[SIBERICA Brain] Error ejecutando sweep automático:', err);
      } finally {
        isBrainSweepRunning = false;
      }
    };
    const brainBoot = setTimeout(() => {
      void runBrain();
    }, 30_000);
    brainBoot.unref?.();

    brainSweepTimer = setInterval(() => {
      void runBrain();
    }, BRAIN_SWEEP_INTERVAL_MS);
    brainSweepTimer.unref?.();
  }
}
