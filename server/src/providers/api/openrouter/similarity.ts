/**
 * TF-IDF based complaint similarity search.
 * Ported from Python scikit-learn implementation in ai_agent/similarity.py.
 *
 * Uses a simple regex tokenizer for Korean/English without external morphological analyzers.
 * Builds TF-IDF index on first query, caches for subsequent calls.
 */

import * as fsp from 'fs/promises';
import * as path from 'path';

// ── Tokenizer ───────────────────────────────────────────────

const TOKEN_PATTERN = /[가-힣]{2,}|[A-Za-z]{2,}|[0-9]+/g;

function tokenize(text: string): string[] {
  if (!text) return [];
  return text.match(TOKEN_PATTERN) || [];
}

// ── TF-IDF ──────────────────────────────────────────────────

interface TfidfIndex {
  items: ComplaintItem[];
  vocabulary: Map<string, number>; // term → column index
  idf: Float64Array; // IDF per term
  tfidfMatrix: Float64Array[]; // row-major TF-IDF vectors
}

interface ComplaintItem {
  id: string;
  title: string;
  body: string;
}

let cachedIndex: TfidfIndex | null = null;
let cachedPath: string | null = null;

// ── xlsx loading ────────────────────────────────────────────

async function loadComplaints(xlsxPath: string): Promise<ComplaintItem[]> {
  // Dynamic import to avoid bundling xlsx when unused
  const XLSX = await import('xlsx');
  const data = await fsp.readFile(xlsxPath);
  const workbook = XLSX.read(data, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows: Record<string, string>[] = XLSX.utils.sheet_to_json(sheet);

  return rows.map((row) => {
    const keys = Object.keys(row);
    const idKey = keys.find((k) => k.includes('번호')) ?? keys[0];
    const titleKey = keys.find((k) => k.includes('제목')) ?? keys[1];
    const bodyKey = keys.find((k) => k.includes('본문')) ?? keys[2];
    return {
      id: String(row[idKey] ?? '').trim(),
      title: String(row[titleKey] ?? '').trim(),
      body: String(row[bodyKey] ?? '').trim(),
    };
  });
}

// ── TF-IDF index builder ────────────────────────────────────

function buildIndex(items: ComplaintItem[]): TfidfIndex {
  // 1. Tokenize corpus
  const tokenizedDocs = items.map((it) => tokenize(`${it.title} ${it.body}`));

  // 2. Build vocabulary
  const vocabMap = new Map<string, number>();
  const df = new Map<string, number>(); // document frequency
  for (const doc of tokenizedDocs) {
    const uniqueTerms = new Set(doc);
    for (const term of uniqueTerms) {
      if (!vocabMap.has(term)) {
        vocabMap.set(term, vocabMap.size);
      }
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const n = items.length;
  const vocabSize = vocabMap.size;

  // 3. Compute IDF: log(N / (df + 1)) + 1  (smoothed)
  const idf = new Float64Array(vocabSize);
  for (const [term, idx] of vocabMap) {
    const docFreq = df.get(term) ?? 0;
    idf[idx] = Math.log((n + 1) / (docFreq + 1)) + 1;
  }

  // 4. Compute TF-IDF per document (L2-normalized)
  const tfidfMatrix: Float64Array[] = [];
  for (const doc of tokenizedDocs) {
    // Term frequency
    const tf = new Float64Array(vocabSize);
    for (const term of doc) {
      const idx = vocabMap.get(term);
      if (idx !== undefined) tf[idx]++;
    }

    // TF-IDF
    const vec = new Float64Array(vocabSize);
    let norm = 0;
    for (let i = 0; i < vocabSize; i++) {
      vec[i] = tf[i] * idf[i];
      norm += vec[i] * vec[i];
    }
    // L2 normalize
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let i = 0; i < vocabSize; i++) vec[i] /= norm;
    }
    tfidfMatrix.push(vec);
  }

  return { items, vocabulary: vocabMap, idf, tfidfMatrix };
}

// ── Query ───────────────────────────────────────────────────

function queryVector(index: TfidfIndex, text: string): Float64Array {
  const tokens = tokenize(text);
  const vec = new Float64Array(index.vocabulary.size);
  for (const term of tokens) {
    const idx = index.vocabulary.get(term);
    if (idx !== undefined) vec[idx]++;
  }
  // IDF weighting + L2 normalize
  let norm = 0;
  for (let i = 0; i < vec.length; i++) {
    vec[i] *= index.idf[i];
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

function cosineSimilarity(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

// ── Public API ──────────────────────────────────────────────

export interface SimilarComplaint {
  id: string;
  title: string;
  body: string;
  score: number;
}

export async function findSimilar(
  title: string,
  body: string,
  topK: number = 3,
  xlsxPath?: string,
): Promise<SimilarComplaint[]> {
  const resolvedPath = xlsxPath ?? path.join(process.cwd(), '민원에이전트자료.xlsx');

  // Rebuild index if path changed
  if (!cachedIndex || cachedPath !== resolvedPath) {
    const items = await loadComplaints(resolvedPath);
    cachedIndex = buildIndex(items);
    cachedPath = resolvedPath;
  }

  const index = cachedIndex;
  if (index.items.length === 0) return [];

  const queryText = `${title || ''} ${body || ''}`.trim();
  if (!queryText) return [];

  const qvec = queryVector(index, queryText);

  // Compute similarities
  const scored: SimilarComplaint[] = index.items.map((item, i) => ({
    id: item.id,
    title: item.title,
    body: item.body,
    score: cosineSimilarity(qvec, index.tfidfMatrix[i]),
  }));

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}
