import crypto from 'node:crypto';
import { FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type, type Content } from '@google/genai';
import {
  appendQRSessionMessages,
  assertTenantFeature,
  consumeTenantAiImporterQuota,
  consumeTenantAiQuota,
  getAdminAnalyticsSnapshot,
  getEffectiveAiSettingsForTenant,
  getSaasSettings,
  getTenantMenuContext,
  getTenantRagChunks,
  pruneTenantRagChunks,
  assertSafeLocalAiBaseUrl,
  resolveSafeLocalAiRequestTarget,
  recordTenantAiTokenUsage,
  upsertRagChunks,
  type OrderItemInput,
} from '../src/db/repository.ts';
import { createPool } from '../src/db/index.ts';
import { runWithTenantRls } from '../src/db/rls.ts';
import { CACHE_KEYS, cacheGetJson, cacheSetJson } from './redisCache.ts';
import type { ProposedCartItemJson, ChatMessageJson } from '../src/db/schema.ts';
import type {
  AdminAiInsights,
  AdminAnalyticsSnapshot,
  AiConnectionTestResult,
  ImportedMenuDraft,
  RagRetrievalMeta,
  SaasSettingsRecord,
} from '../src/types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isTransientUnavailable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
}

function supportsThinkingLevel(modelName: string): boolean {
  const m = modelName.toLowerCase();
  return m.startsWith('gemini-4-') || m.startsWith('gemini-3');
}

function stripThinkingTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function extractFirstJsonObject(raw: string): string {
  const trimmed = stripThinkingTags(raw);
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const s = String(err || '').toLowerCase();
    return s.includes('timeout') || s.includes('aborted');
  }
  const e = err as { name?: string; message?: string; code?: string };
  const name = String(e.name || '').toLowerCase();
  const msg = String(e.message || '').toLowerCase();
  return (
    name === 'timeouterror' ||
    name === 'aborterror' ||
    msg.includes('aborted due to timeout') ||
    msg.includes('timed out')
  );
}

function formatLocalFetchError(
  providerLabel: string,
  baseUrl: string,
  phase: string,
  timeoutMs: number,
  err: unknown,
  embeddingHint = false,
): Error {
  const detail = err instanceof Error ? err.message : String(err);
  if (isTimeoutError(err)) {
    const secs = Math.round(timeoutMs / 1000);
    const extraHint = embeddingHint
      ? ' También podés elegir "Búsqueda inteligente rápida (integrada)" en el motor local para acelerar las respuestas.'
      : '';
    return new Error(
      `${providerLabel} (${baseUrl}) superó el tiempo límite de ${secs}s mientras ${phase}. Aumentá el tiempo máximo de respuesta en Config. SaaS (ej. 180000 ms).${extraHint}`,
    );
  }
  return new Error(
    `No se pudo conectar con ${providerLabel} en ${baseUrl}. Verificá que el servicio esté activo (${detail}).`,
  );
}

function getEffectiveModels(settings: SaasSettingsRecord): {
  mode: 'online' | 'local';
  chatModel: string;
  embeddingModel: string;
} {
  if (settings.aiMode === 'local') {
    return {
      mode: 'local',
      chatModel: settings.localChatModel || 'qwen3.5:9b',
      embeddingModel: settings.localEmbeddingModel || settings.localChatModel || 'qwen3.5:9b',
    };
  }
  return {
    mode: 'online',
    chatModel: settings.onlineChatModel || 'gemini-4-hydrogen',
    embeddingModel: settings.onlineEmbeddingModel || 'gemini-embedding-2',
  };
}

interface TokenUsageSummary {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

function estimateTokensFromText(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return Math.max(1, Math.ceil(clean.length / 4));
}

function extractGeminiTokenUsage(
  response: unknown,
  promptFallback: string,
  outputFallback: string,
): TokenUsageSummary {
  const meta =
    response && typeof response === 'object'
      ? (response as {
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        }).usageMetadata
      : undefined;
  const promptTokens =
    meta && typeof meta.promptTokenCount === 'number' && meta.promptTokenCount >= 0
      ? Math.round(meta.promptTokenCount)
      : estimateTokensFromText(promptFallback);
  const completionTokens =
    meta && typeof meta.candidatesTokenCount === 'number' && meta.candidatesTokenCount >= 0
      ? Math.round(meta.candidatesTokenCount)
      : estimateTokensFromText(outputFallback);
  const totalTokens =
    meta && typeof meta.totalTokenCount === 'number' && meta.totalTokenCount > 0
      ? Math.max(promptTokens + completionTokens, Math.round(meta.totalTokenCount))
      : promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

// --- EMBEDDINGS ENGINE (ONLINE GEMINI + LOCAL OLLAMA / OPENAI-COMPATIBLE) ---
async function embedTextsOnline(
  ai: GoogleGenAI,
  embeddingModel: string,
  texts: string[],
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const results: number[][] = [];
  const batchSize = 24;

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const delays = [500, 1200];
    let batchVectors: number[][] | null = null;
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        // IMPORTANT: @google/genai merges string[] into a single Content for multimodal models like
        // gemini-embedding-2 unless wrapped as explicit Content[] objects.
        const resp = await ai.models.embedContent({
          model: embeddingModel,
          contents: slice.map((text) => ({ role: 'user', parts: [{ text }] })),
        });
        const vectors = (resp.embeddings || []).map((emb) => emb.values || []);
        if (vectors.length === slice.length && vectors.every((v) => v.length > 0)) {
          batchVectors = vectors;
          break;
        }

        // Safe fallback: embed item-by-item in bounded micro-batches so vectors never collapse
        const singleVectors: number[][] = [];
        for (let j = 0; j < slice.length; j += 4) {
          const group = slice.slice(j, j + 4);
          const groupEmbeddings = await Promise.all(
            group.map(async (text) => {
              const singleResp = await ai.models.embedContent({
                model: embeddingModel,
                contents: text,
              });
              const vec = singleResp.embeddings?.[0]?.values || [];
              if (vec.length === 0) {
                throw new Error(
                  `El motor de indexación inteligente "${embeddingModel}" devolvió un resultado vacío.`,
                );
              }
              return vec;
            }),
          );
          singleVectors.push(...groupEmbeddings);
        }
        batchVectors = singleVectors;
        break;
      } catch (err) {
        lastError = err;
        if (!isTransientUnavailable(err)) throw err;
        if (attempt < delays.length) await sleep(delays[attempt]);
      }
    }

    if (!batchVectors) {
      throw lastError instanceof Error
        ? lastError
        : new Error(`No se pudo generar el índice inteligente con ${embeddingModel}.`);
    }
    results.push(...batchVectors);
  }

  return results;
}

function isEmbeddingsUnsupportedResponse(status: number, errBody: string): boolean {
  const lower = errBody.toLowerCase();
  return (
    status === 501 ||
    lower.includes('does not support embeddings') ||
    lower.includes('--embeddings') ||
    lower.includes('embeddings are not supported')
  );
}

// Deterministic 384-dim L2-normalized token + character-trigram feature hashing vector
// used automatically when a local inference server (e.g. llama-server without --embeddings) returns 501.
function computeLocalHashedRagVector(text: string, dims = 384): number[] {
  const vec = new Array<number>(dims).fill(0);
  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

  if (!normalized) {
    vec[0] = 1;
    return vec;
  }

  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);
  const addFeature = (feat: string, weight: number) => {
    let h = 2166136261;
    for (let i = 0; i < feat.length; i++) {
      h ^= feat.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const tok of tokens) {
    addFeature(`w:${tok}`, 2.0);
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i++) {
        addFeature(`c:${tok.slice(i, i + 3)}`, 0.7);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  const mag = Math.sqrt(norm);
  if (mag > 0) {
    for (let i = 0; i < dims; i++) vec[i] /= mag;
  } else {
    vec[0] = 1;
  }
  return vec;
}

interface EmbedBatchOutcome {
  vectors: number[][];
  effectiveEmbeddingModel: string;
  warning?: string;
}

async function embedTextsLocal(
  settings: SaasSettingsRecord,
  texts: string[],
): Promise<EmbedBatchOutcome> {
  if (texts.length === 0) {
    return {
      vectors: [],
      effectiveEmbeddingModel: settings.localEmbeddingModel || settings.localChatModel || 'qwen3.5:9b',
    };
  }
  const model = (settings.localEmbeddingModel || settings.localChatModel || 'qwen3.5:9b').trim();

  // Fast built-in zero-network RAG vectorizer when explicitly selected
  if (model.toLowerCase() === 'lexical-rag-384') {
    return {
      vectors: texts.map((t) => computeLocalHashedRagVector(t, 384)),
      effectiveEmbeddingModel: 'lexical-rag-384',
    };
  }

  const target = await resolveSafeLocalAiRequestTarget(settings.localBaseUrl);
  const baseUrl = target.validatedBaseUrl;
  const fetchBaseUrl = target.fetchBaseUrl;
  const hostHeader = target.hostHeader;
  const timeoutMs = Math.max(5000, settings.localRequestTimeoutMs || 180000);
  const results: number[][] = [];
  const usesChatModelForEmbed = model === settings.localChatModel;

  const lexicalFallback = (reason: string): EmbedBatchOutcome => ({
    vectors: texts.map((t) => computeLocalHashedRagVector(t, 384)),
    effectiveEmbeddingModel: 'lexical-rag-384',
    warning: reason,
  });

  if (settings.localProvider === 'openai_compatible') {
    let resp: Response;
    try {
      resp = await fetch(`${fetchBaseUrl}/v1/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: hostHeader },
        body: JSON.stringify({ model, input: texts }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw formatLocalFetchError(
        'el servidor local',
        baseUrl,
        `preparaba el índice inteligente con "${model}"`,
        timeoutMs,
        err,
        usesChatModelForEmbed,
      );
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      if (isEmbeddingsUnsupportedResponse(resp.status, errBody)) {
        return lexicalFallback(
          `El servidor local no tiene la indexación inteligente activa (código ${resp.status}). SIBERICA activó automáticamente el índice integrado y usará "${settings.localChatModel}" para responder.`,
        );
      }
      throw new Error(
        `Error del servidor IA local (${resp.status}): ${errBody.slice(0, 200)}`,
      );
    }
    const data = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
    const vecs = (data.data || []).map((d) => d.embedding || []);
    if (vecs.length !== texts.length || vecs.some((v) => v.length === 0)) {
      throw new Error(`El servidor local devolvió resultados incompletos para "${model}".`);
    }
    return { vectors: vecs, effectiveEmbeddingModel: model };
  }

  // Local provider: use smaller micro-batches (6) so 9B generative models don't stall a single request
  const batchSize = 6;
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    let resp: Response;
    try {
      resp = await fetch(`${fetchBaseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: hostHeader },
        body: JSON.stringify({ model, input: slice, keep_alive: '10m' }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw formatLocalFetchError(
        'el servidor IA local',
        baseUrl,
        `preparaba el índice inteligente con "${model}"`,
        timeoutMs,
        err,
        usesChatModelForEmbed,
      );
    }

    if (resp.status === 404) {
      // Legacy local index fallback
      for (const text of slice) {
        let legacyRes: Response;
        try {
          legacyRes = await fetch(`${fetchBaseUrl}/api/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Host: hostHeader },
            body: JSON.stringify({ model, prompt: text, keep_alive: '10m' }),
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (err) {
          throw formatLocalFetchError(
            'el servidor IA local',
            baseUrl,
            `preparaba el índice inteligente con "${model}"`,
            timeoutMs,
            err,
            usesChatModelForEmbed,
          );
        }
        if (!legacyRes.ok) {
          const txt = await legacyRes.text().catch(() => '');
          if (isEmbeddingsUnsupportedResponse(legacyRes.status, txt) || legacyRes.status === 404) {
            return lexicalFallback(
              `El servidor local (${baseUrl}) no expone indexación externa. SIBERICA activó automáticamente el índice integrado junto al motor "${settings.localChatModel}".`,
            );
          }
          throw new Error(`Error del servidor IA local (${legacyRes.status}) con "${model}": ${txt.slice(0, 180)}`);
        }
        const legacyJson = (await legacyRes.json()) as { embedding?: number[] };
        if (!Array.isArray(legacyJson.embedding) || legacyJson.embedding.length === 0) {
          throw new Error(`El servidor IA local devolvió un índice vacío para el modelo "${model}".`);
        }
        results.push(legacyJson.embedding);
      }
      continue;
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      if (isEmbeddingsUnsupportedResponse(resp.status, errBody)) {
        return lexicalFallback(
          `El servidor local (${baseUrl}) devolvió ${resp.status}. SIBERICA activó automáticamente el índice integrado y usará "${settings.localChatModel}" para responder.`,
        );
      }
      if (errBody.toLowerCase().includes('not found')) {
        throw new Error(
          `El modelo de indexación "${model}" no está instalado en el servidor local. Descargalo antes de usarlo.`,
        );
      }
      throw new Error(`Error en el servidor IA local (${resp.status}): ${errBody.slice(0, 200)}`);
    }

    const data = (await resp.json()) as { embeddings?: number[][] };
    const vecs = Array.isArray(data.embeddings) ? data.embeddings : [];
    if (vecs.length !== slice.length || vecs.some((v) => !Array.isArray(v) || v.length === 0)) {
      throw new Error(`El servidor IA local devolvió datos incompletos para el modelo "${model}".`);
    }
    results.push(...vecs);
  }

  return { vectors: results, effectiveEmbeddingModel: model };
}

async function embedTextsOnlineWithFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  texts: string[],
): Promise<{ vectors: number[][]; modelUsed: string; warning?: string }> {
  const candidates = Array.from(
    new Set([primaryModel, 'gemini-embedding-001'].map((m) => m.trim()).filter(Boolean)),
  );
  let lastErr: unknown;
  for (let idx = 0; idx < candidates.length; idx++) {
    const candidate = candidates[idx];
    try {
      const vectors = await embedTextsOnline(ai, candidate, texts);
      return {
        vectors,
        modelUsed: candidate,
        warning:
          idx > 0
            ? `El motor de indexación "${primaryModel}" falló; se usó automáticamente "${candidate}".`
            : undefined,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`No se pudo generar el índice inteligente con "${primaryModel}".`);
}

export async function embedTextsWithActiveMode(
  settings: SaasSettingsRecord,
  texts: string[],
  options?: { allowLexicalFallback?: boolean },
): Promise<EmbedBatchOutcome> {
  const allowFallback = options?.allowLexicalFallback !== false;

  if (settings.aiMode === 'local') {
    try {
      return await embedTextsLocal(settings, texts);
    } catch (err) {
      if (!allowFallback) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      return {
        vectors: texts.map((t) => computeLocalHashedRagVector(t, 384)),
        effectiveEmbeddingModel: 'lexical-rag-384',
        warning: `Indexación externa no disponible (${reason}). Se activó el índice local integrado.`,
      };
    }
  }

  const hasApiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const requestedModel = settings.onlineEmbeddingModel || 'gemini-embedding-2';

  if (!hasApiKey) {
    if (!allowFallback) {
      throw new Error('Credencial de IA en la nube no configurada en el servidor.');
    }
    return {
      vectors: texts.map((t) => computeLocalHashedRagVector(t, 384)),
      effectiveEmbeddingModel: 'lexical-rag-384',
      warning:
        'Motor IA en la nube sin credencial activa; usando índice local integrado.',
    };
  }

  try {
    const ai = getGeminiClient();
    const online = await embedTextsOnlineWithFallback(ai, requestedModel, texts);
    return {
      vectors: online.vectors,
      effectiveEmbeddingModel: online.modelUsed,
      warning: online.warning,
    };
  } catch (err) {
    if (!allowFallback) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    return {
      vectors: texts.map((t) => computeLocalHashedRagVector(t, 384)),
      effectiveEmbeddingModel: 'lexical-rag-384',
      warning: `El motor de indexación en la nube (${requestedModel}) falló (${reason}). Se usó el índice local integrado.`,
    };
  }
}

interface RagCandidateChunk {
  entityType: string;
  entityId: string;
  contentText: string;
}

export async function syncAndRetrieveRagChunks(
  settings: SaasSettingsRecord,
  tenantId: number,
  entityTypesToSync: string[],
  candidates: RagCandidateChunk[],
  queryText: string,
  topK: number,
): Promise<{
  retrievedTexts: string[];
  meta: RagRetrievalMeta;
}> {
  if (candidates.length === 0) {
    return {
      retrievedTexts: [],
      meta: {
        embeddingModel: `${settings.aiMode}:${getEffectiveModels(settings).embeddingModel}`,
        retrievedChunks: 0,
        totalIndexedChunks: 0,
        newlyEmbeddedChunks: 0,
        contextTokenEstimate: 0,
      },
    };
  }

  const { embeddingModel } = getEffectiveModels(settings);
  const existingRows = await runWithTenantRls(createPool(), tenantId, () =>
    getTenantRagChunks(tenantId, entityTypesToSync),
  );
  const existingByKey = new Map<string, { contentHash: string; embedding: number[] }>();
  for (const row of existingRows) {
    existingByKey.set(`${row.entityType}:${row.entityId}`, {
      contentHash: row.contentHash,
      embedding: Array.isArray(row.embeddingJson) ? row.embeddingJson : [],
    });
  }

  // Include active aiMode + embeddingModel in the hash so switching between Online & Local models refreshes vectors cleanly
  const withHashes = candidates.map((c) => ({
    ...c,
    contentHash: sha256(`${settings.aiMode}::${embeddingModel}::${c.contentText}`),
  }));

  const staleOrMissing = withHashes.filter((c) => {
    const prev = existingByKey.get(`${c.entityType}:${c.entityId}`);
    return !prev || prev.contentHash !== c.contentHash || prev.embedding.length === 0;
  });

  const vectorByKey = new Map<string, number[]>();
  for (const c of withHashes) {
    const prev = existingByKey.get(`${c.entityType}:${c.entityId}`);
    if (prev && prev.contentHash === c.contentHash && prev.embedding.length > 0) {
      vectorByKey.set(`${c.entityType}:${c.entityId}`, prev.embedding);
    }
  }

  let effectiveEmbedTag = embeddingModel;
  let queryVector: number[] = [];
  const normalizedQuery = queryText.trim().toLowerCase().replace(/\s+/g, ' ');
  const qCacheKey = CACHE_KEYS.ragQueryEmbedding(settings.aiMode, embeddingModel, normalizedQuery);
  const cachedQueryEmb = normalizedQuery
    ? await cacheGetJson<{ vector: number[]; modelTag: string }>(qCacheKey)
    : null;

  if (staleOrMissing.length > 0) {
    const useCachedQuery = Boolean(
      cachedQueryEmb && Array.isArray(cachedQueryEmb.vector) && cachedQueryEmb.vector.length > 0,
    );
    const textsToEmbed = useCachedQuery
      ? staleOrMissing.map((c) => c.contentText)
      : [...staleOrMissing.map((c) => c.contentText), queryText];
    const embedOutcome = await embedTextsWithActiveMode(settings, textsToEmbed, {
      allowLexicalFallback: true,
    });
    effectiveEmbedTag = embedOutcome.effectiveEmbeddingModel;
    const chunkDim = embedOutcome.vectors[0]?.length || 0;

    if (
      useCachedQuery &&
      cachedQueryEmb &&
      cachedQueryEmb.modelTag === effectiveEmbedTag &&
      (chunkDim === 0 || cachedQueryEmb.vector.length === chunkDim)
    ) {
      queryVector = cachedQueryEmb.vector;
    } else if (!useCachedQuery) {
      queryVector = embedOutcome.vectors[embedOutcome.vectors.length - 1] || [];
      if (normalizedQuery && queryVector.length > 0) {
        await cacheSetJson(
          qCacheKey,
          { vector: queryVector, modelTag: effectiveEmbedTag },
          3600,
        );
      }
    } else {
      // Cached model tag differed from active effective model; compute fresh query vector
      const qOutcome = await embedTextsWithActiveMode(settings, [queryText], {
        allowLexicalFallback: true,
      });
      queryVector = qOutcome.vectors[0] || [];
      effectiveEmbedTag = qOutcome.effectiveEmbeddingModel;
      if (normalizedQuery && queryVector.length > 0) {
        await cacheSetJson(
          qCacheKey,
          { vector: queryVector, modelTag: effectiveEmbedTag },
          3600,
        );
      }
    }

    const persistedModelTag =
      effectiveEmbedTag === 'lexical-rag-384' ? 'lexical-rag-384' : embeddingModel;

    const toUpsert = staleOrMissing.map((c, idx) => {
      const vec = embedOutcome.vectors[idx] || [];
      vectorByKey.set(`${c.entityType}:${c.entityId}`, vec);
      return {
        entityType: c.entityType,
        entityId: c.entityId,
        contentText: c.contentText,
        contentHash: sha256(`${persistedModelTag}::${c.contentText}`),
        embeddingJson: vec,
      };
    });

    let embedUsagePayload: Parameters<typeof recordTenantAiTokenUsage>[0] | null = null;
    if (effectiveEmbedTag !== 'lexical-rag-384' && textsToEmbed.length > 0) {
      const embedPromptTokens = textsToEmbed.reduce(
        (acc, t) => acc + estimateTokensFromText(t),
        0,
      );
      embedUsagePayload = {
        tenantId,
        feature: 'rag_embedding',
        mode: settings.aiMode,
        model: effectiveEmbedTag,
        promptTokens: embedPromptTokens,
        completionTokens: 0,
        totalTokens: embedPromptTokens,
      };
    }

    // Ensure every non-stale chunk matches queryVector dimensionality so cosineSimilarity is always valid
    for (const c of withHashes) {
      const vec = vectorByKey.get(`${c.entityType}:${c.entityId}`);
      if (!vec || vec.length !== queryVector.length) {
        if (effectiveEmbedTag === 'lexical-rag-384') {
          vectorByKey.set(
            `${c.entityType}:${c.entityId}`,
            computeLocalHashedRagVector(c.contentText, queryVector.length || 384),
          );
        } else {
          // Re-align query and chunk in 384-dim space if stored chunk dims differ from active online vector
          queryVector = computeLocalHashedRagVector(queryText, 384);
          for (const item of withHashes) {
            vectorByKey.set(
              `${item.entityType}:${item.entityId}`,
              computeLocalHashedRagVector(item.contentText, 384),
            );
          }
          effectiveEmbedTag = 'lexical-rag-384';
          break;
        }
      }
    }

    await runWithTenantRls(createPool(), tenantId, async () => {
      await upsertRagChunks(tenantId, toUpsert);
      if (embedUsagePayload) {
        await recordTenantAiTokenUsage(embedUsagePayload);
      }
    });
  } else {
    let usedCache = false;
    if (
      cachedQueryEmb &&
      Array.isArray(cachedQueryEmb.vector) &&
      cachedQueryEmb.vector.length > 0
    ) {
      const cacheDimsMatch = !withHashes.some((c) => {
        const vec = vectorByKey.get(`${c.entityType}:${c.entityId}`);
        return !vec || vec.length !== cachedQueryEmb.vector.length;
      });
      if (cacheDimsMatch) {
        queryVector = cachedQueryEmb.vector;
        effectiveEmbedTag = cachedQueryEmb.modelTag || embeddingModel;
        usedCache = true;
      }
    }

    if (!usedCache) {
      const embedOutcome = await embedTextsWithActiveMode(settings, [queryText], {
        allowLexicalFallback: true,
      });
      effectiveEmbedTag = embedOutcome.effectiveEmbeddingModel;
      queryVector = embedOutcome.vectors[0] || [];
      if (normalizedQuery && queryVector.length > 0) {
        await cacheSetJson(
          qCacheKey,
          { vector: queryVector, modelTag: effectiveEmbedTag },
          3600,
        );
      }
    }

    const hasDimMismatch = withHashes.some((c) => {
      const vec = vectorByKey.get(`${c.entityType}:${c.entityId}`);
      return !vec || vec.length !== queryVector.length;
    });

    if (hasDimMismatch) {
      queryVector = computeLocalHashedRagVector(queryText, 384);
      for (const c of withHashes) {
        vectorByKey.set(
          `${c.entityType}:${c.entityId}`,
          computeLocalHashedRagVector(c.contentText, 384),
        );
      }
      effectiveEmbedTag = 'lexical-rag-384';
    }
  }

  await runWithTenantRls(createPool(), tenantId, async () => {
    for (const et of entityTypesToSync) {
      const validIds = withHashes.filter((c) => c.entityType === et).map((c) => c.entityId);
      await pruneTenantRagChunks(tenantId, et, validIds);
    }
  });

  const scored = withHashes
    .map((c) => {
      const vec = vectorByKey.get(`${c.entityType}:${c.entityId}`) || [];
      return {
        contentText: c.contentText,
        score: cosineSimilarity(queryVector, vec),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, topK));

  const retrievedTexts = scored.map((s) => s.contentText);
  const totalChars = retrievedTexts.reduce((acc, t) => acc + t.length, 0);

  return {
    retrievedTexts,
    meta: {
      embeddingModel: `${settings.aiMode}:${effectiveEmbedTag}`,
      retrievedChunks: retrievedTexts.length,
      totalIndexedChunks: withHashes.length,
      newlyEmbeddedChunks: staleOrMissing.length,
      contextTokenEstimate: Math.max(1, Math.round(totalChars / 4)),
    },
  };
}

// --- LOCAL CHAT COMPLETION HELPER (OLLAMA / OPENAI-COMPATIBLE) ---
interface LocalChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  tool_calls?: Array<{
    id?: string;
    function: { name: string; arguments: Record<string, unknown> | string };
  }>;
}

interface LocalToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

async function callOpenAiCompatibleChat(
  baseUrl: string,
  model: string,
  timeoutMs: number,
  messages: LocalChatMessage[],
  options?: { jsonFormat?: boolean; tools?: LocalToolDefinition[] },
  fetchTarget?: { fetchBaseUrl: string; hostHeader: string },
): Promise<{
  content: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
  usage: TokenUsageSummary;
}> {
  const effectiveFetchBase = fetchTarget?.fetchBaseUrl || baseUrl;
  const hostHeaders: Record<string, string> = fetchTarget?.hostHeader
    ? { Host: fetchTarget.hostHeader }
    : {};
  const sendV1 = async (useTools: boolean, useJsonFormat: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({
        role: m.role === 'tool' ? 'user' : m.role,
        content: m.content,
      })),
      stream: false,
    };
    if (useJsonFormat) body.response_format = { type: 'json_object' };
    if (useTools && options?.tools?.length) body.tools = options.tools;

    let resp: Response;
    try {
      resp = await fetch(`${effectiveFetchBase}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hostHeaders },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw formatLocalFetchError(
        'el servidor local',
        baseUrl,
        `procesaba la respuesta con "${model}"`,
        timeoutMs,
        err,
      );
    }
    return resp;
  };

  let useTools = Boolean(options?.tools?.length);
  let useJson = Boolean(options?.jsonFormat);
  let resp = await sendV1(useTools, useJson);

  if (!resp.ok && (useTools || useJson)) {
    // Retry without tools / response_format for lightweight local servers (e.g. llama-server without --jinja)
    useTools = false;
    useJson = false;
    resp = await sendV1(false, false);
  }

  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Error del servidor IA local (${resp.status}): ${txt.slice(0, 200)}`);
  }

  const json = (await resp.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
        tool_calls?: Array<{
          function?: { name?: string; arguments?: Record<string, unknown> | string };
        }>;
      };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const parsedTools = (json.choices?.[0]?.message?.tool_calls || [])
    .filter((tc) => tc.function?.name)
    .map((tc) => {
      let args: Record<string, unknown> = {};
      const rawArgs = tc.function?.arguments;
      if (typeof rawArgs === 'string') {
        try {
          args = JSON.parse(rawArgs) as Record<string, unknown>;
        } catch {
          args = {};
        }
      } else if (rawArgs && typeof rawArgs === 'object') {
        args = rawArgs;
      }
      return { name: String(tc.function?.name), args };
    });

  const cleanContent = stripThinkingTags(String(json.choices?.[0]?.message?.content || ''));
  const promptFallback = messages.map((m) => m.content).join('\n');
  const promptTokens =
    typeof json.usage?.prompt_tokens === 'number' && json.usage.prompt_tokens >= 0
      ? Math.round(json.usage.prompt_tokens)
      : estimateTokensFromText(promptFallback);
  const completionTokens =
    typeof json.usage?.completion_tokens === 'number' && json.usage.completion_tokens >= 0
      ? Math.round(json.usage.completion_tokens)
      : estimateTokensFromText(cleanContent);
  const totalTokens =
    typeof json.usage?.total_tokens === 'number' && json.usage.total_tokens > 0
      ? Math.max(promptTokens + completionTokens, Math.round(json.usage.total_tokens))
      : promptTokens + completionTokens;

  return {
    content: cleanContent,
    toolCalls: parsedTools,
    usage: { promptTokens, completionTokens, totalTokens },
  };
}

async function callLocalChat(
  settings: SaasSettingsRecord,
  messages: LocalChatMessage[],
  options?: { jsonFormat?: boolean; tools?: LocalToolDefinition[] },
): Promise<{
  content: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
  usage: TokenUsageSummary;
}> {
  const target = await resolveSafeLocalAiRequestTarget(settings.localBaseUrl);
  const baseUrl = target.validatedBaseUrl;
  const fetchBaseUrl = target.fetchBaseUrl;
  const hostHeader = target.hostHeader;
  const model = settings.localChatModel || 'qwen3.5:9b';
  const timeoutMs = Math.max(5000, settings.localRequestTimeoutMs || 180000);

  if (settings.localProvider === 'openai_compatible') {
    return callOpenAiCompatibleChat(baseUrl, model, timeoutMs, messages, options, target);
  }

  // Local chat server (with automatic fallback to OpenAI-compatible path)
  const doOllamaRequest = async (withTools: boolean, includeThinkFalse: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      keep_alive: '10m',
      options: {
        temperature: options?.jsonFormat ? 0.2 : 0.4,
      },
    };
    if (includeThinkFalse) body.think = false;
    if (options?.jsonFormat) body.format = 'json';
    if (withTools && options?.tools?.length) body.tools = options.tools;

    let resp: Response;
    try {
      resp = await fetch(`${fetchBaseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: hostHeader },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw formatLocalFetchError(
        'el servidor IA local',
        baseUrl,
        `generaba la respuesta con "${model}"`,
        timeoutMs,
        err,
      );
    }
    return resp;
  };

  let withTools = Boolean(options?.tools?.length);
  let withThinkFalse = true;
  let resp = await doOllamaRequest(withTools, withThinkFalse);

  if (resp.status === 404 || resp.status === 405 || resp.status === 501) {
    return callOpenAiCompatibleChat(baseUrl, model, timeoutMs, messages, options, target);
  }

  if (!resp.ok) {
    const firstErr = await resp.text().catch(() => '');
    const lowerErr = firstErr.toLowerCase();

    if (lowerErr.includes('not found')) {
      throw new Error(
        `El modelo "${model}" no está disponible en el servidor IA local. Descargalo o seleccionalo en Config. SaaS.`,
      );
    }

    // Retry gracefully if local server rejects `think: false` or `tools`
    if (resp.status === 400 && (lowerErr.includes('think') || lowerErr.includes('unknown field'))) {
      withThinkFalse = false;
      resp = await doOllamaRequest(withTools, false);
    }

    if (!resp.ok && withTools) {
      const retryErr = resp.bodyUsed ? '' : await resp.text().catch(() => '');
      const checkText = retryErr || firstErr;
      if (checkText.toLowerCase().includes('does not support tools')) {
        withTools = false;
        resp = await doOllamaRequest(false, withThinkFalse);
      } else if (!resp.ok && retryErr) {
        throw new Error(`Error del servidor IA local (${resp.status}): ${retryErr.slice(0, 200)}`);
      }
    }

    if (!resp.ok) {
      const finalErr = resp.bodyUsed ? firstErr : await resp.text().catch(() => firstErr);
      throw new Error(`Error del servidor IA local (${resp.status}): ${finalErr.slice(0, 200)}`);
    }
  }

  const data = (await resp.json()) as {
    message?: {
      content?: string;
      tool_calls?: Array<{
        function?: { name?: string; arguments?: Record<string, unknown> | string };
      }>;
    };
    prompt_eval_count?: number;
    eval_count?: number;
  };

  const parsedTools = (data.message?.tool_calls || [])
    .filter((tc) => tc.function?.name)
    .map((tc) => {
      let args: Record<string, unknown> = {};
      const rawArgs = tc.function?.arguments;
      if (typeof rawArgs === 'string') {
        try {
          args = JSON.parse(rawArgs) as Record<string, unknown>;
        } catch {
          args = {};
        }
      } else if (rawArgs && typeof rawArgs === 'object') {
        args = rawArgs;
      }
      return {
        name: String(tc.function?.name),
        args,
      };
    });

  const cleanContent = stripThinkingTags(String(data.message?.content || ''));
  const promptTokens =
    typeof data.prompt_eval_count === 'number' && data.prompt_eval_count >= 0
      ? Math.round(data.prompt_eval_count)
      : estimateTokensFromText(messages.map((m) => m.content).join('\n'));
  const completionTokens =
    typeof data.eval_count === 'number' && data.eval_count >= 0
      ? Math.round(data.eval_count)
      : estimateTokensFromText(cleanContent);

  return {
    content: cleanContent,
    toolCalls: parsedTools,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    },
  };
}

// --- GEMINI ONLINE CHAT HELPERS ---
const searchMenuTool: FunctionDeclaration = {
  name: 'search_menu',
  description:
    'Busca platos disponibles únicamente en el restaurante de la sesión actual desde el catálogo activo.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING },
      excludeAllergen: { type: Type.STRING },
    },
  },
};

const getDishDetailsTool: FunctionDeclaration = {
  name: 'get_dish_details',
  description:
    'Obtiene ingredientes, alérgenos registrados, variantes y precio exacto del servidor para un productId numérico.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      productId: { type: Type.INTEGER },
    },
    required: ['productId'],
  },
};

const proposeCartItemsTool: FunctionDeclaration = {
  name: 'propose_cart_items',
  description:
    'Propone ítems validados para que el comensal los agregue a su carrito si así lo decide. NO confirma ni envía el pedido.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            productId: { type: Type.INTEGER },
            quantity: { type: Type.INTEGER },
            variantId: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['productId', 'quantity'],
        },
      },
    },
    required: ['items'],
  },
};

const localMenuTools: LocalToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_menu',
      description: 'Busca platos disponibles en la carta del restaurante.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          excludeAllergen: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_dish_details',
      description: 'Obtiene ingredientes, alérgenos y precio exacto de un plato por productId.',
      parameters: {
        type: 'object',
        properties: { productId: { type: 'integer' } },
        required: ['productId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_cart_items',
      description: 'Propone ítems para agregar al carrito del comensal.',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                productId: { type: 'integer' },
                quantity: { type: 'integer' },
                variantId: { type: 'string' },
                notes: { type: 'string' },
              },
              required: ['productId', 'quantity'],
            },
          },
        },
        required: ['items'],
      },
    },
  },
];

async function generateWithOnlineConfig(
  settings: SaasSettingsRecord,
  contents: Content[],
  systemInstruction: string,
  extraConfig?: {
    tools?: { functionDeclarations: FunctionDeclaration[] }[];
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
  },
) {
  const ai = getGeminiClient();
  const primaryModel = settings.onlineChatModel || 'gemini-4-hydrogen';
  const fallbackModel = settings.onlineFallbackModel || 'gemini-3.1-flash-lite';
  const delays = [600, 1400];
  let lastError: unknown;

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await ai.models.generateContent({
        model: primaryModel,
        contents,
        config: {
          systemInstruction,
          ...(supportsThinkingLevel(primaryModel)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          ...(extraConfig || {}),
        },
      });
    } catch (err) {
      lastError = err;
      if (!isTransientUnavailable(err)) throw err;
      if (attempt < delays.length) await sleep(delays[attempt]);
    }
  }

  if (fallbackModel && fallbackModel !== primaryModel) {
    try {
      return await ai.models.generateContent({
        model: fallbackModel,
        contents,
        config: {
          systemInstruction,
          ...(supportsThinkingLevel(fallbackModel)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          ...(extraConfig || {}),
        },
      });
    } catch {
      throw lastError;
    }
  }

  throw lastError;
}

// Execute shared diner menu tool locally
function executeDinerMenuTool(
  callName: string,
  args: Record<string, unknown>,
  products: NonNullable<Awaited<ReturnType<typeof getTenantMenuContext>>>['products'],
  collectedProposals: ProposedCartItemJson[],
): Record<string, unknown> {
  if (callName === 'search_menu') {
    const q = String(args.query || '').toLowerCase().trim();
    const excl = String(args.excludeAllergen || '').toLowerCase().trim();
    const matches = products
      .filter((p) => {
        if (excl && p.allergensJson.some((a) => a.toLowerCase().includes(excl))) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.ingredientsJson.some((i) => i.toLowerCase().includes(q))
        );
      })
      .slice(0, 12)
      .map((p) => ({
        productId: p.id,
        name: p.name,
        pricePesos: Math.round(p.priceCents / 100),
        allergens: p.allergensJson,
      }));
    return { products: matches };
  }

  if (callName === 'get_dish_details') {
    const productId = Number(args.productId);
    const prod = products.find((p) => p.id === productId);
    return prod
      ? {
          productId: prod.id,
          name: prod.name,
          description: prod.description,
          pricePesos: Math.round(prod.priceCents / 100),
          ingredients: prod.ingredientsJson,
          allergens: prod.allergensJson,
        }
      : { error: 'Producto no encontrado o no disponible.' };
  }

  if (callName === 'propose_cart_items') {
    const rawItems = Array.isArray(args.items) ? (args.items as OrderItemInput[]) : [];
    const validated: ProposedCartItemJson[] = [];
    for (const item of rawItems) {
      const prod = products.find((p) => p.id === Number(item.productId));
      if (!prod) continue;
      const qty = Math.max(1, Math.min(10, Math.floor(Number(item.quantity) || 1)));
      let unitPriceCents = prod.priceCents;
      let variantId: string | undefined;
      let variantName: string | undefined;
      if (prod.variantsJson.length > 0) {
        const v = prod.variantsJson.find((vr) => vr.id === item.variantId) || prod.variantsJson[0];
        variantId = v.id;
        variantName = v.name;
        unitPriceCents += v.priceDeltaCents;
      }
      const proposal: ProposedCartItemJson = {
        productId: prod.id,
        productName: prod.name,
        variantId,
        variantName,
        quantity: qty,
        unitPriceCents,
        lineTotalCents: unitPriceCents * qty,
        notes: typeof item.notes === 'string' ? item.notes.slice(0, 120) : undefined,
      };
      validated.push(proposal);
      collectedProposals.push(proposal);
    }
    return { proposed: validated };
  }

  return { error: 'Herramienta desconocida.' };
}

// --- DINER ASSISTANT (/qr) ---
export async function runDinerAssistant(
  session: {
    id: string;
    tenantId: number;
    tableCode: string;
    messagesJson: ChatMessageJson[];
  },
  userMessage: string,
): Promise<{
  reply: string;
  proposedItems: ProposedCartItemJson[];
  ragMeta: RagRetrievalMeta;
}> {
  const trimmedInput = userMessage.trim().slice(0, 600);
  if (!trimmedInput) throw new Error('Escribí una consulta para el asistente.');

  const { settings, ctx } = await runWithTenantRls(createPool(), session.tenantId, async () => {
    const effSettings = await getEffectiveAiSettingsForTenant(session.tenantId);
    if (!effSettings.aiEnabled) {
      throw new Error('El asistente IA está deshabilitado para este restaurante o globalmente por el Owner SaaS.');
    }
    if (effSettings.maintenanceMode) {
      throw new Error(effSettings.maintenanceMessage);
    }

    await assertTenantFeature(session.tenantId, 'aiAssistant', 'Mozo IA de Mesa');
    await consumeTenantAiQuota(session.tenantId);

    const menuCtx = await getTenantMenuContext(session.tenantId);
    if (!menuCtx) {
      throw new Error('El restaurante no está activo para consultas de IA.');
    }
    return { settings: effSettings, ctx: menuCtx };
  });

  const { tenant, categories, products } = ctx;

  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const menuCandidates: RagCandidateChunk[] = products.map((p) => {
    const cat = categoryMap.get(p.categoryId) || 'Carta';
    const pricePesos = Math.round(p.priceCents / 100);
    const allergensText =
      p.allergensJson.length > 0 ? p.allergensJson.join(', ') : 'Sin alérgenos declarados';
    const ingredientsText =
      p.ingredientsJson.length > 0 ? ` | Ing: ${p.ingredientsJson.join(', ')}` : '';
    const descText = p.description ? ` | ${p.description.slice(0, 120)}` : '';
    const promotedTag = p.isAiPromoted ? ' [DESTACADO DEL CHEF · SUGERENCIA PRIORITARIA]' : '';
    return {
      entityType: 'menu_product',
      entityId: String(p.id),
      contentText: `[ID:${p.id}] (${cat}) ${p.name}${promotedTag} — $${pricePesos} ARS | ${p.prepMinutes}min | Alérgenos: ${allergensText}${ingredientsText}${descText}`,
    };
  });

  const { embeddingModel } = getEffectiveModels(settings);
  let retrievedBlock = 'La carta todavía no tiene platos disponibles cargados.';
  let ragMeta: RagRetrievalMeta = {
    embeddingModel: `${settings.aiMode}:${embeddingModel}`,
    retrievedChunks: 0,
    totalIndexedChunks: 0,
    newlyEmbeddedChunks: 0,
    contextTokenEstimate: 12,
  };

  if (menuCandidates.length > 0) {
    const rag = await syncAndRetrieveRagChunks(
      settings,
      session.tenantId,
      ['menu_product'],
      menuCandidates,
      trimmedInput,
      settings.ragTopKQr || 6,
    );
    ragMeta = rag.meta;
    retrievedBlock = rag.retrievedTexts.map((t) => `- ${t}`).join('\n');
  }

  const systemInstruction = `Sos el asistente de mesa de "${tenant.name}" (Mesa ${session.tableCode}). Tono: ${tenant.aiTone}.
REGLAS:
1. Solo hablá de platos reales de "${tenant.name}". Nunca inventes platos, precios ni ingredientes.
2. Si preguntan por algo que no figura en el listado de platos abajo, usá la herramienta search_menu o get_dish_details antes de responder.
3. Si el comensal pide recomendaciones generales o maridajes, priorizá sugerir los platos marcados como [DESTACADO DEL CHEF · SUGERENCIA PRIORITARIA] si encajan con su consulta y no violan sus alérgenos.
4. Si preguntan por alérgenos, citá únicamente los registrados y aclará que no se garantiza ausencia de contaminación cruzada.
5. Usá propose_cart_items para sugerir platos agregables al carrito (no confirmás pedidos).
6. Respondé en español rioplatense claro, breve (máximo 2–3 oraciones útiles) y sin inventar disponibilidad fuera de carta.

PLATOS RELEVANTES DE LA CARTA (${ragMeta.retrievedChunks}/${ragMeta.totalIndexedChunks}):
${retrievedBlock}`;

  const collectedProposals: ProposedCartItemJson[] = [];
  const { chatModel } = getEffectiveModels(settings);
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalTokensSum = 0;
  const accumulateTokens = (u: TokenUsageSummary) => {
    totalPromptTokens += u.promptTokens;
    totalCompletionTokens += u.completionTokens;
    totalTokensSum += u.totalTokens;
  };
  const flushDinerTokens = async () => {
    await recordTenantAiTokenUsage({
      tenantId: session.tenantId,
      feature: 'diner_assistant',
      mode: settings.aiMode,
      model: chatModel,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      totalTokens: totalTokensSum,
    });
  };

  if (settings.aiMode === 'local') {
    const localMessages: LocalChatMessage[] = [
      { role: 'system', content: systemInstruction },
      ...(session.messagesJson || []).slice(-6).map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.text.slice(0, 400),
      })),
      { role: 'user', content: trimmedInput },
    ];

    for (let round = 0; round < 3; round++) {
      const res = await callLocalChat(settings, localMessages, { tools: localMenuTools });
      accumulateTokens(res.usage);
      if (res.toolCalls.length === 0) {
        const replyText =
          res.content || 'Estoy acá para ayudarte a consultar ingredientes, alérgenos o armar tu pedido.';
        await runWithTenantRls(createPool(), session.tenantId, async () => {
          await appendQRSessionMessages(session.id, trimmedInput, replyText, collectedProposals);
          await flushDinerTokens();
        });
        return { reply: replyText, proposedItems: collectedProposals, ragMeta };
      }

      localMessages.push({
        role: 'assistant',
        content: res.content || '',
        tool_calls: res.toolCalls.map((tc) => ({
          function: { name: tc.name, arguments: tc.args },
        })),
      });

      for (const tc of res.toolCalls) {
        const toolResult = executeDinerMenuTool(tc.name, tc.args, products, collectedProposals);
        localMessages.push({
          role: 'tool',
          content: JSON.stringify(toolResult),
        });
      }
    }

    const fallbackReply = 'Te preparé estas opciones según la carta actual.';
    await runWithTenantRls(createPool(), session.tenantId, async () => {
      await appendQRSessionMessages(session.id, trimmedInput, fallbackReply, collectedProposals);
      await flushDinerTokens();
    });
    return { reply: fallbackReply, proposedItems: collectedProposals, ragMeta };
  }

  // Online Gemini Mode
  const historyContents: Content[] = (session.messagesJson || []).slice(-6).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text.slice(0, 400) }],
  }));

  const contents: Content[] = [
    ...historyContents,
    { role: 'user', parts: [{ text: trimmedInput }] },
  ];

  const tools = [
    { functionDeclarations: [searchMenuTool, getDishDetailsTool, proposeCartItemsTool] },
  ];

  for (let round = 0; round < 3; round++) {
    let response;
    try {
      response = await generateWithOnlineConfig(settings, contents, systemInstruction, { tools });
    } catch (err) {
      if (isTransientUnavailable(err)) {
        throw new Error(
          'El servicio de IA está con alta demanda temporal (503). Intentá de nuevo en unos segundos o elegí directamente desde la carta.',
        );
      }
      throw err;
    }

    const modelContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;
    accumulateTokens(
      extractGeminiTokenUsage(response, `${systemInstruction}\n${trimmedInput}`, response.text || ''),
    );

    if (!functionCalls || functionCalls.length === 0) {
      const replyText =
        response.text?.trim() ||
        'Estoy acá para ayudarte a consultar ingredientes, alérgenos o armar tu pedido.';
      await runWithTenantRls(createPool(), session.tenantId, async () => {
        await appendQRSessionMessages(session.id, trimmedInput, replyText, collectedProposals);
        await flushDinerTokens();
      });
      return { reply: replyText, proposedItems: collectedProposals, ragMeta };
    }

    if (modelContent) contents.push(modelContent);

    const toolResponseParts = functionCalls.map((call) => {
      const args = (call.args || {}) as Record<string, unknown>;
      const toolOutput = executeDinerMenuTool(call.name || '', args, products, collectedProposals);
      return {
        functionResponse: {
          id: call.id,
          name: call.name,
          response: toolOutput,
        },
      };
    });

    contents.push({ role: 'user', parts: toolResponseParts });
  }

  const fallbackReply = 'Te preparé estas opciones según la carta actual.';
  await runWithTenantRls(createPool(), session.tenantId, async () => {
    await appendQRSessionMessages(session.id, trimmedInput, fallbackReply, collectedProposals);
    await flushDinerTokens();
  });
  return { reply: fallbackReply, proposedItems: collectedProposals, ragMeta };
}

// --- ADMIN RAG CANDIDATES BUILDER ---
function buildAdminRagCandidates(
  stats: AdminAnalyticsSnapshot,
  menuCtx: Awaited<ReturnType<typeof getTenantMenuContext>>,
): { headlineKpi: string; candidates: RagCandidateChunk[] } {
  const ars = (cents: number) => `$${Math.round(cents / 100)} ARS`;

  const headlineKpi = `RESUMEN EN VIVO (${stats.tenantName} · ${stats.city}): Ventas Hoy ${ars(stats.todayRevenueCents)} (${stats.todayOrders} ped.) | Acumulado ${ars(stats.totalRevenueCents)} (${stats.totalOrders} ped., ${stats.cancelledOrRejectedOrders} cancelados) | Ticket Promedio ${ars(stats.averageTicketCents)} | Ocupación ${stats.occupancyRatePct}% (${stats.occupiedTables} ocup., ${stats.reservedTables} res., ${stats.availableTables} libres) | Caja ${stats.openRegisterStatus === 'open' ? 'ABIERTA' : 'CERRADA'}`;

  const candidates: RagCandidateChunk[] = [
    {
      entityType: 'admin_analytics',
      entityId: 'kpi_operacion_salon',
      contentText: `[OPERACIÓN SALÓN Y COCINA] Mesas totales: ${stats.totalTables} (${stats.occupiedTables} ocupadas, ${stats.attentionTables} requieren mozo, ${stats.reservedTables} reservadas, ${stats.availableTables} libres). Cocina activa: ${stats.activeKitchenOrders} comandas. Avisos pendientes: ${stats.pendingTableRequests}. Reservas confirmadas próximas: ${stats.confirmedReservationsCount} (${stats.confirmedReservationsGuests} comensales).`,
    },
    {
      entityType: 'admin_analytics',
      entityId: 'kpi_caja_facturacion',
      contentText: `[CAJA Y FACTURACIÓN] Estado caja: ${stats.openRegisterStatus === 'open' ? 'ABIERTA' : 'CERRADA'}. Facturación turno/hoy: ${ars(stats.openRegisterSalesCents)}. Pedidos sin cobrar aún: ${stats.unpaidOrdersCount}. Carta activa: ${stats.totalProducts} platos (${stats.pausedProductsCount} pausados).`,
    },
    {
      entityType: 'admin_analytics',
      entityId: 'top_dishes',
      contentText: `[PLATOS ESTRELLA MÁS VENDIDOS] ${
        stats.topDishes.length > 0
          ? stats.topDishes
              .map(
                (d) =>
                  `${d.name} (${d.categoryName}): ${d.unitsSold} uds, ${ars(d.revenueCents)}, precio ${ars(d.priceCents)}`,
              )
              .join(' | ')
          : 'Sin ventas registradas aún.'
      }`,
    },
    {
      entityType: 'admin_analytics',
      entityId: 'low_rotation_dishes',
      contentText: `[PLATOS CON MENOR ROTACIÓN] ${
        stats.lowRotationDishes.length > 0
          ? stats.lowRotationDishes
              .map(
                (d) =>
                  `${d.name} (${d.categoryName}): ${d.unitsSold} uds, precio ${ars(d.priceCents)}`,
              )
              .join(' | ')
          : 'Sin platos de baja rotación disponibles.'
      }`,
    },
    {
      entityType: 'admin_analytics',
      entityId: 'category_demand',
      contentText: `[DEMANDA POR CATEGORÍA] ${
        stats.categoryDemand.length > 0
          ? stats.categoryDemand
              .map((c) => `${c.name}: ${c.unitsSold} uds (${ars(c.revenueCents)})`)
              .join(' | ')
          : 'Sin demanda por categoría registrada.'
      }`,
    },
    {
      entityType: 'admin_analytics',
      entityId: 'payments_and_peaks',
      contentText: `[MEDIOS DE PAGO Y HORARIOS PICO] Medios: ${
        stats.paymentBreakdown.length > 0
          ? stats.paymentBreakdown
              .map((p) => `${p.method} ${ars(p.totalCents)} (${p.count} pagos)`)
              .join(' | ')
          : 'Sin facturas emitidas'
      }. Horarios pico: ${
        stats.peakHours.length > 0
          ? stats.peakHours.map((h) => `${h.hourLabel} (${h.ordersCount})`).join(', ')
          : 'Sin franja horaria aún'
      }.`,
    },
  ];

  if (menuCtx && menuCtx.products.length > 0) {
    const catName = (id: number) =>
      menuCtx.categories.find((c) => c.id === id)?.name || 'Carta';
    for (const p of menuCtx.products) {
      candidates.push({
        entityType: 'admin_analytics',
        entityId: `dish_${p.id}`,
        contentText: `[PLATO CARTA] ${p.name} (${catName(p.categoryId)}) — ${ars(p.priceCents)} · ${p.prepMinutes} min · Ing: ${p.ingredientsJson.join(', ') || 's/d'}`,
      });
    }
  }

  return { headlineKpi, candidates };
}

// --- ADMIN AI INSIGHTS ---
export async function generateAdminInsights(tenantId: number): Promise<{
  stats: AdminAnalyticsSnapshot;
  insights: AdminAiInsights;
  ragMeta: RagRetrievalMeta;
  generatedAt: string;
}> {
  const { settings, stats, menuCtx } = await runWithTenantRls(createPool(), tenantId, async () => {
    const effSettings = await getEffectiveAiSettingsForTenant(tenantId);
    if (!effSettings.aiEnabled) {
      throw new Error('La IA está deshabilitada para este restaurante o globalmente por el Owner SaaS.');
    }

    await consumeTenantAiQuota(tenantId);

    const analyticsStats = await getAdminAnalyticsSnapshot(tenantId);
    const mCtx = await getTenantMenuContext(tenantId);
    return { settings: effSettings, stats: analyticsStats, menuCtx: mCtx };
  });

  const { headlineKpi, candidates } = buildAdminRagCandidates(stats, menuCtx);
  const rag = await syncAndRetrieveRagChunks(
    settings,
    tenantId,
    ['admin_analytics'],
    candidates,
    'diagnóstico ejecutivo rentabilidad platos estrella baja rotación horarios pico caja salón reservas',
    settings.ragTopKAdmin || 7,
  );

  const systemInstruction = `Sos el Director Gastronómico y Consultor de Rentabilidad IA de ${settings.brandName} para "${stats.tenantName}".
Analizá únicamente los datos reales del restaurante provistos abajo y devolvé recomendaciones prácticas en español rioplatense.
- Si hay pocos pedidos o platos, indicalo y recomendá acciones concretas.
- No inventes cifras que no estén en el contexto. Citá platos reales si existen.`;

  const userContextText = `${headlineKpi}\n\nDATOS RELEVANTES DEL RESTAURANTE (${rag.meta.retrievedChunks}/${rag.meta.totalIndexedChunks}):\n${rag.retrievedTexts.join('\n')}`;

  let rawText = '';
  const { chatModel } = getEffectiveModels(settings);
  let usage: TokenUsageSummary = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  if (settings.aiMode === 'local') {
    const jsonInstruction = `${systemInstruction}
Sé directo y conciso (máximo 2-3 alertas, 2-3 recomendaciones de platos y 2-3 consejos de gestión; frases breves de 1-2 oraciones).

DEVOLVÉ ÚNICAMENTE UN OBJETO JSON VÁLIDO (sin markdown ni texto extra) con esta estructura exacta:
{
  "executiveSummary": "string",
  "alerts": [{"severity": "high|medium|low", "title": "string", "detail": "string"}],
  "dishRecommendations": [{"dishName": "string", "category": "string", "reason": "string", "suggestedAction": "string"}],
  "managementTips": [{"area": "string", "impact": "string", "title": "string", "description": "string"}]
}`;

    const localResp = await callLocalChat(
      settings,
      [
        { role: 'system', content: jsonInstruction },
        { role: 'user', content: userContextText },
      ],
      { jsonFormat: true },
    );
    usage = localResp.usage;
    rawText = extractFirstJsonObject(localResp.content);
  } else {
    const insightsSchema = {
      type: Type.OBJECT,
      properties: {
        executiveSummary: { type: Type.STRING },
        alerts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['severity', 'title', 'detail'],
          },
        },
        dishRecommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              dishName: { type: Type.STRING },
              category: { type: Type.STRING },
              reason: { type: Type.STRING },
              suggestedAction: { type: Type.STRING },
            },
            required: ['dishName', 'category', 'reason', 'suggestedAction'],
          },
        },
        managementTips: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              area: { type: Type.STRING },
              impact: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
            },
            required: ['area', 'impact', 'title', 'description'],
          },
        },
      },
      required: ['executiveSummary', 'alerts', 'dishRecommendations', 'managementTips'],
    };

    try {
      const response = await generateWithOnlineConfig(
        settings,
        [{ role: 'user', parts: [{ text: userContextText }] }],
        systemInstruction,
        {
          responseMimeType: 'application/json',
          responseSchema: insightsSchema,
        },
      );
      rawText = response.text?.trim() || '';
      usage = extractGeminiTokenUsage(response, `${systemInstruction}\n${userContextText}`, rawText);
    } catch (err) {
      if (isTransientUnavailable(err)) {
        throw new Error(
          'El motor de IA está temporalmente saturado (503). Intentá generar el diagnóstico nuevamente en unos segundos.',
        );
      }
      throw err;
    }
  }

  await runWithTenantRls(createPool(), tenantId, () =>
    recordTenantAiTokenUsage({
      tenantId,
      feature: 'admin_insights',
      mode: settings.aiMode,
      model: chatModel,
      ...usage,
    }),
  );

  if (!rawText) {
    throw new Error('La IA devolvió una respuesta vacía al analizar el restaurante.');
  }

  let parsed: AdminAiInsights;
  try {
    parsed = JSON.parse(rawText) as AdminAiInsights;
  } catch {
    throw new Error('No se pudo interpretar el formato estructurado del análisis IA.');
  }

  return {
    stats,
    insights: {
      executiveSummary: String(parsed.executiveSummary || ''),
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      dishRecommendations: Array.isArray(parsed.dishRecommendations)
        ? parsed.dishRecommendations
        : [],
      managementTips: Array.isArray(parsed.managementTips) ? parsed.managementTips : [],
    },
    ragMeta: rag.meta,
    generatedAt: new Date().toISOString(),
  };
}

// --- ADMIN COPILOT CHAT ---
export async function runAdminCopilotChat(
  tenantId: number,
  message: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }> = [],
): Promise<{ reply: string; ragMeta: RagRetrievalMeta }> {
  const trimmed = message.trim().slice(0, 800);
  if (!trimmed) {
    throw new Error('Escribí una pregunta para el consultor IA.');
  }

  const { settings, stats, menuCtx } = await runWithTenantRls(createPool(), tenantId, async () => {
    const effSettings = await getEffectiveAiSettingsForTenant(tenantId);
    if (!effSettings.aiEnabled) {
      throw new Error('La IA está deshabilitada para este restaurante o globalmente por el Owner SaaS.');
    }

    await consumeTenantAiQuota(tenantId);

    const analyticsStats = await getAdminAnalyticsSnapshot(tenantId);
    const mCtx = await getTenantMenuContext(tenantId);
    return { settings: effSettings, stats: analyticsStats, menuCtx: mCtx };
  });

  const { headlineKpi, candidates } = buildAdminRagCandidates(stats, menuCtx);
  const rag = await syncAndRetrieveRagChunks(
    settings,
    tenantId,
    ['admin_analytics'],
    candidates,
    trimmed,
    settings.ragTopKAdmin || 6,
  );

  const systemInstruction = `Sos el Copiloto de Gestión Gastronómica de ${settings.brandName} para "${stats.tenantName}".
Respondé en español rioplatense, breve y accionable, usando únicamente los datos reales del restaurante. No inventes cifras.

${headlineKpi}

DATOS DEL RESTAURANTE (${rag.meta.retrievedChunks}/${rag.meta.totalIndexedChunks} bloques relevantes):
${rag.retrievedTexts.join('\n')}`;

  const cleanHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0);

  let reply = '';
  const { chatModel } = getEffectiveModels(settings);
  let usage: TokenUsageSummary = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  if (settings.aiMode === 'local') {
    const localMessages: LocalChatMessage[] = [
      { role: 'system', content: systemInstruction },
      ...cleanHistory.map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.text.slice(0, 500),
      })),
      { role: 'user', content: trimmed },
    ];
    const res = await callLocalChat(settings, localMessages);
    reply = res.content;
    usage = res.usage;
  } else {
    const historyContents: Content[] = cleanHistory.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text.slice(0, 500) }],
    }));
    const contents: Content[] = [
      ...historyContents,
      { role: 'user', parts: [{ text: trimmed }] },
    ];
    try {
      const response = await generateWithOnlineConfig(settings, contents, systemInstruction);
      reply = response.text?.trim() || '';
      usage = extractGeminiTokenUsage(response, `${systemInstruction}\n${trimmed}`, reply);
    } catch (err) {
      if (isTransientUnavailable(err)) {
        throw new Error(
          'El servicio de IA está con alta demanda temporal (503). Intentá nuevamente en unos segundos.',
        );
      }
      throw err;
    }
  }

  await runWithTenantRls(createPool(), tenantId, () =>
    recordTenantAiTokenUsage({
      tenantId,
      feature: 'admin_copilot',
      mode: settings.aiMode,
      model: chatModel,
      ...usage,
    }),
  );

  if (!reply) {
    throw new Error('El consultor IA no devolvió respuesta.');
  }

  return { reply, ragMeta: rag.meta };
}

// --- OWNER DIAGNOSTICS: LIST OLLAMA MODELS & TEST ACTIVE AI CONNECTION ---
export async function listLocalOllamaModels(rawBaseUrl: string): Promise<string[]> {
  const target = await resolveSafeLocalAiRequestTarget(rawBaseUrl);
  const baseUrl = target.validatedBaseUrl;
  let resp: Response;
  try {
    resp = await fetch(`${target.fetchBaseUrl}/api/tags`, {
      method: 'GET',
      headers: { Host: target.hostHeader },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
  } catch (err) {
    throw new Error(
      `No se pudo conectar con el servidor IA local en ${baseUrl}. Verificá que el servicio esté activo (${err instanceof Error ? err.message : String(err)}).`,
    );
  }

  if (resp.ok) {
    const data = (await resp.json()) as { models?: Array<{ name?: string }> };
    return (data.models || [])
      .map((m) => String(m.name || '').trim())
      .filter(Boolean);
  }

  // Fallback to OpenAI-compatible /v1/models
  const v1Resp = await fetch(`${target.fetchBaseUrl}/v1/models`, {
    method: 'GET',
    headers: { Host: target.hostHeader },
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!v1Resp.ok) {
    throw new Error(`El servidor IA local respondió con error ${resp.status} al listar modelos.`);
  }
  const v1Data = (await v1Resp.json()) as { data?: Array<{ id?: string }> };
  return (v1Data.data || [])
    .map((m) => String(m.id || '').trim())
    .filter(Boolean);
}

export async function testAiConnection(
  overrides?: Partial<SaasSettingsRecord>,
): Promise<AiConnectionTestResult> {
  const saved = await getSaasSettings();
  const effective: SaasSettingsRecord = {
    ...saved,
    ...(overrides || {}),
    localBaseUrl: overrides?.localBaseUrl
      ? await assertSafeLocalAiBaseUrl(overrides.localBaseUrl)
      : saved.localBaseUrl,
  };
  const { mode, chatModel, embeddingModel } = getEffectiveModels(effective);
  const startedAt = Date.now();

  const embedOutcome = await embedTextsWithActiveMode(
    effective,
    [
      'Prueba de búsqueda inteligente SIBERICA',
      'Segundo bloque de prueba para verificar índice inteligente',
    ],
    { allowLexicalFallback: true },
  );
  const dims = embedOutcome.vectors[0]?.length || 0;
  if (embedOutcome.vectors.length !== 2 || dims === 0 || (embedOutcome.vectors[1]?.length || 0) === 0) {
    throw new Error(`La prueba del índice inteligente (${embeddingModel}) no devolvió resultados válidos.`);
  }

  let chatReply = '';
  if (mode === 'local') {
    const r = await callLocalChat(effective, [
      { role: 'system', content: 'Respondé únicamente con: CONEXION_OK' },
      { role: 'user', content: 'Confirmar conexión' },
    ]);
    chatReply = r.content.slice(0, 120);
  } else {
    const r = await generateWithOnlineConfig(
      effective,
      [{ role: 'user', parts: [{ text: 'Confirmar conexión respondiendo brevemente.' }] }],
      'Respondé brevemente con: CONEXION_OK',
    );
    chatReply = (r.text || '').trim().slice(0, 120);
  }

  return {
    ok: true,
    mode,
    chatModel,
    embeddingModel: embedOutcome.effectiveEmbeddingModel,
    embeddingDimensions: dims,
    chatReplyPreview: chatReply || 'OK',
    latencyMs: Date.now() - startedAt,
    warning: embedOutcome.warning,
  };
}

// --- AI MENU IMPORTER (FOTO / PDF / CSV -> PREVIEW EDITABLE) ---
const ALLOWED_MENU_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/csv',
  'text/plain',
]);

export async function importMenuFromUpload(
  tenantId: number,
  input: {
    kind: 'image' | 'pdf' | 'csv_text';
    mimeType?: string;
    base64Data?: string;
    rawText?: string;
  },
): Promise<{
  draft: ImportedMenuDraft;
  aiMode: 'online' | 'local';
}> {
  const settings = await runWithTenantRls(createPool(), tenantId, async () => {
    await assertTenantFeature(tenantId, 'aiMenuImporter', 'Importador de Carta con IA');
    const effSettings = await getEffectiveAiSettingsForTenant(tenantId);
    if (!effSettings.aiEnabled) {
      throw new Error('La IA está deshabilitada para este restaurante o globalmente por el Owner SaaS.');
    }
    return effSettings;
  });

  const kind = input.kind;
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  const rawText = String(input.rawText || '').trim();
  const rawBase64 = String(input.base64Data || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');

  if (kind === 'csv_text') {
    if (!rawText || rawText.length < 5) {
      throw new Error('Pegá el texto de tu carta o subí una planilla o archivo de texto con platos y precios.');
    }
    if (rawText.length > 60_000) {
      throw new Error('El texto o planilla excede el máximo de 60.000 caracteres.');
    }
  } else {
    if (!ALLOWED_MENU_UPLOAD_MIMES.has(mimeType)) {
      throw new Error('Formato no soportado. Subí una foto JPG/PNG/WebP, un PDF o una planilla.');
    }
    if (!rawBase64) {
      throw new Error('El archivo subido está vacío.');
    }
    if (rawBase64.length > 8_500_000) {
      throw new Error('El archivo supera el máximo permitido de ~6 MB.');
    }
  }

  await runWithTenantRls(createPool(), tenantId, () =>
    consumeTenantAiImporterQuota(tenantId),
  );

  const systemInstruction = `Sos un especialista en digitalización de cartas gastronómicas argentinas.
Extraé TODAS las categorías y platos visibles del documento o planilla provista.
Reglas estrictas:
1. Cada plato debe tener name, pricePesos (número entero positivo en pesos argentinos; si el documento dice "$12.500", devolvé 12500), description breve, station ("bar" para bebidas/cafetería/tragos/vinos/cervezas, "kitchen" para comidas/entradas/postres), prepMinutes (estimado realista 5..45), ingredients (lista corta de ingredientes principales) y allergens (ej. ["Gluten", "Lácteos", "Frutos secos"] cuando aplique).
2. No inventes platos que no figuren en la fuente.
3. Si algún precio no se lee claro, usá 0 y agregá una advertencia en warnings.`;

  let rawJsonText = '';
  const { chatModel } = getEffectiveModels(settings);
  let usage: TokenUsageSummary = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  if (settings.aiMode === 'local') {
    if (kind === 'pdf') {
      throw new Error(
        'Para importar archivos PDF escaneados con IA multimodal activá el Modo Nube en la configuración del dueño, o exportá tu carta como planilla/texto o imagen.',
      );
    }
    const localJsonPrompt = `${systemInstruction}

DEVOLVÉ ÚNICAMENTE UN OBJETO JSON VÁLIDO con esta estructura exacta:
{
  "detectedCurrency": "ARS",
  "warnings": ["string"],
  "categories": [
    {
      "name": "string",
      "items": [
        {
          "name": "string",
          "description": "string",
          "pricePesos": 12500,
          "station": "kitchen|bar",
          "prepMinutes": 15,
          "ingredients": ["string"],
          "allergens": ["string"]
        }
      ]
    }
  ]
}`;

    const userMsg: LocalChatMessage =
      kind === 'image'
        ? {
            role: 'user',
            content: 'Extraé todas las categorías, platos, descripciones, ingredientes y precios de esta carta.',
            images: [rawBase64],
          }
        : {
            role: 'user',
            content: `Digitalizá esta carta o planilla CSV:\n\n${rawText.slice(0, 24_000)}`,
          };

    const res = await callLocalChat(
      settings,
      [{ role: 'system', content: localJsonPrompt }, userMsg],
      { jsonFormat: true },
    );
    usage = res.usage;
    rawJsonText = extractFirstJsonObject(res.content);
  } else {
    const importerSchema = {
      type: Type.OBJECT,
      properties: {
        detectedCurrency: { type: Type.STRING },
        warnings: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        categories: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    pricePesos: { type: Type.NUMBER },
                    station: { type: Type.STRING, enum: ['kitchen', 'bar'] },
                    prepMinutes: { type: Type.INTEGER },
                    ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
                    allergens: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['name', 'pricePesos', 'station'],
                },
              },
            },
            required: ['name', 'items'],
          },
        },
      },
      required: ['detectedCurrency', 'warnings', 'categories'],
    };

    const parts =
      kind === 'csv_text'
        ? [{ text: `Digitalizá esta carta o planilla en categorías y platos:\n\n${rawText.slice(0, 45_000)}` }]
        : [
            { inlineData: { mimeType, data: rawBase64 } },
            {
              text: 'Extraé todas las categorías, platos, precios en pesos, estaciones (kitchen/bar), ingredientes y alérgenos de este archivo.',
            },
          ];

    try {
      const response = await generateWithOnlineConfig(
        settings,
        [{ role: 'user', parts }],
        systemInstruction,
        {
          responseMimeType: 'application/json',
          responseSchema: importerSchema,
        },
      );
      rawJsonText = response.text?.trim() || '';
      usage = extractGeminiTokenUsage(
        response,
        `${systemInstruction}\n${kind === 'csv_text' ? rawText.slice(0, 45_000) : '[multimodal_menu]'}`,
        rawJsonText,
      );
    } catch (err) {
      if (isTransientUnavailable(err)) {
        throw new Error(
          'El motor de IA está con alta demanda temporal (503). Intentá importar la carta en unos segundos.',
        );
      }
      throw err;
    }
  }

  await runWithTenantRls(createPool(), tenantId, () =>
    recordTenantAiTokenUsage({
      tenantId,
      feature: 'menu_importer',
      mode: settings.aiMode,
      model: chatModel,
      ...usage,
    }),
  );

  if (!rawJsonText) {
    throw new Error('La IA no devolvió datos al procesar la carta.');
  }

  let parsed: Partial<ImportedMenuDraft>;
  try {
    parsed = JSON.parse(rawJsonText) as Partial<ImportedMenuDraft>;
  } catch {
    throw new Error('No se pudo interpretar el formato estructurado de la carta importada.');
  }

  const rawCategories = Array.isArray(parsed.categories) ? parsed.categories : [];
  const cleanCategories = rawCategories
    .map((cat) => {
      const catName = String(cat?.name || '').trim().slice(0, 80);
      const rawItems = Array.isArray(cat?.items) ? cat.items : [];
      const items = rawItems
        .map((it) => {
          const name = String(it?.name || '').trim().slice(0, 120);
          if (!name) return null;
          const pricePesos = Math.max(0, Math.round(Number(it?.pricePesos) || 0));
          return {
            name,
            description: String(it?.description || '').trim().slice(0, 280),
            pricePesos,
            station: it?.station === 'bar' ? ('bar' as const) : ('kitchen' as const),
            prepMinutes: Math.max(1, Math.min(180, Math.round(Number(it?.prepMinutes) || 15))),
            ingredients: Array.isArray(it?.ingredients)
              ? it.ingredients.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
              : [],
            allergens: Array.isArray(it?.allergens)
              ? it.allergens.map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
              : [],
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (!catName || items.length === 0) return null;
      return { name: catName, items };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (cleanCategories.length === 0) {
    throw new Error(
      'No se detectaron platos válidos en el archivo. Verificá que la imagen o planilla sea legible.',
    );
  }

  return {
    draft: {
      sourceKind: kind,
      detectedCurrency: String(parsed.detectedCurrency || 'ARS'),
      warnings: Array.isArray(parsed.warnings)
        ? parsed.warnings.map((w) => String(w)).filter(Boolean)
        : [],
      categories: cleanCategories,
    },
    aiMode: settings.aiMode,
  };
}
