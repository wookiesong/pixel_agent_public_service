/**
 * Loads complaint samples from xlsx for the webview sample selector.
 * Cached after first load.
 */

import * as fsp from 'fs/promises';
import * as path from 'path';
import * as XLSX from 'xlsx';

export interface ComplaintSample {
  id: string;
  title: string;
  body: string;
}

let cachedSamples: ComplaintSample[] | null = null;

export async function getComplaintSamples(xlsxPath?: string): Promise<ComplaintSample[]> {
  if (cachedSamples) return cachedSamples;

  // Search multiple paths for the xlsx file
  const candidates = [
    xlsxPath,
    process.env.COMPLAINT_DATA_PATH,
    path.join(process.cwd(), '민원에이전트자료.xlsx'),
    path.join(process.cwd(), '..', 'ai_agent', '민원에이전트자료.xlsx'),
    path.join(process.env.HOME ?? '', 'test_ai', 'ai_agent', '민원에이전트자료.xlsx'),
  ].filter(Boolean) as string[];

  let resolvedPath = '';
  for (const p of candidates) {
    try {
      await fsp.access(p);
      resolvedPath = p;
      break;
    } catch {
      // not found, try next
    }
  }
  if (!resolvedPath) {
    console.warn(`[ComplaintData] No xlsx file found in: ${candidates.join(', ')}`);
    return [];
  }

  try {
    const data = await fsp.readFile(resolvedPath);
    const workbook = XLSX.read(data, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows: Record<string, string>[] = XLSX.utils.sheet_to_json(sheet);

    cachedSamples = rows.map((row) => {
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

    console.log(`[ComplaintData] Loaded ${cachedSamples.length} samples from ${resolvedPath}`);
    return cachedSamples;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[ComplaintData] Failed to load samples: ${msg}`);
    return [];
  }
}
