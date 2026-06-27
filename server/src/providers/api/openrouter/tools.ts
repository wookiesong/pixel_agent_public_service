/**
 * Tool definitions (OpenAI function-calling format) and in-process executor
 * for the OpenRouter provider.
 */

import { exec as execCb } from 'child_process';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { promisify } from 'util';

import { findSimilar } from './similarity.js';
import type { ToolDefinition } from './types.js';

const execAsync = promisify(execCb);

// ── Tool definitions ─────────────────────────────────────────

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'Read',
      description: 'Read a file from the filesystem. Returns the file contents with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Absolute path to the file' },
          offset: { type: 'number', description: 'Line number to start reading from (0-based)' },
          limit: { type: 'number', description: 'Max number of lines to read' },
        },
        required: ['file_path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'Write',
      description:
        'Write content to a file. Creates the file if it does not exist, overwrites if it does.',
      parameters: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Absolute path to the file' },
          content: { type: 'string', description: 'Content to write' },
        },
        required: ['file_path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'Edit',
      description: 'Replace exact string in a file with new string.',
      parameters: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Absolute path to the file' },
          old_string: { type: 'string', description: 'Exact string to replace' },
          new_string: { type: 'string', description: 'Replacement string' },
          replace_all: { type: 'boolean', description: 'Replace all occurrences (default false)' },
        },
        required: ['file_path', 'old_string', 'new_string'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'Bash',
      description: 'Execute a shell command and return stdout/stderr.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to execute' },
          timeout: { type: 'number', description: 'Timeout in ms (default 120000)' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'Glob',
      description: 'Find files matching a glob pattern.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Glob pattern (e.g. "src/**/*.ts")' },
          path: { type: 'string', description: 'Directory to search in (default cwd)' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'Grep',
      description: 'Search for a regex pattern in files.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Regex pattern to search for' },
          path: { type: 'string', description: 'Directory to search in (default cwd)' },
          glob: { type: 'string', description: 'File glob to filter (e.g. "*.ts")' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'SearchSimilar',
      description:
        'Search for similar complaints using TF-IDF cosine similarity. Returns top-K most similar complaints from the database.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Complaint title to search for' },
          body: { type: 'string', description: 'Complaint body text to search for' },
          top_k: { type: 'number', description: 'Number of results to return (default 3)' },
        },
        required: ['title', 'body'],
      },
    },
  },
];

// ── Tool filtering ───────────────────────────────────────────

export function getToolDefinitions(names: string[]): ToolDefinition[] {
  return TOOL_DEFINITIONS.filter((t) => names.includes(t.function.name));
}

// ── Tool execution ───────────────────────────────────────────

const READ_LINE_LIMIT = 2000;

export async function executeTool(
  name: string,
  input: Record<string, unknown>,
  cwd: string,
): Promise<string> {
  try {
    switch (name) {
      case 'Read':
        return await execRead(input);
      case 'Write':
        return await execWrite(input);
      case 'Edit':
        return await execEdit(input);
      case 'Bash':
        return await execBash(input, cwd);
      case 'Glob':
        return await execGlob(input, cwd);
      case 'Grep':
        return await execGrep(input, cwd);
      case 'SearchSimilar':
        return await execSearchSimilar(input);
      default:
        return `Error: Unknown tool "${name}"`;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `Error executing ${name}: ${msg}`;
  }
}

// ── Individual executors ─────────────────────────────────────

async function execRead(input: Record<string, unknown>): Promise<string> {
  const filePath = input.file_path as string;
  const offset = (input.offset as number) ?? 0;
  const limit = (input.limit as number) ?? READ_LINE_LIMIT;

  const content = await fsp.readFile(filePath, 'utf-8');
  const lines = content.split('\n');
  const start = Math.max(0, offset);
  const end = Math.min(lines.length, start + limit);
  const sliced = lines.slice(start, end);
  return sliced.map((line, i) => `${start + i + 1}\t${line}`).join('\n');
}

async function execWrite(input: Record<string, unknown>): Promise<string> {
  const filePath = input.file_path as string;
  const content = input.content as string;
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content, 'utf-8');
  return `File written: ${filePath}`;
}

async function execEdit(input: Record<string, unknown>): Promise<string> {
  const filePath = input.file_path as string;
  const oldStr = input.old_string as string;
  const newStr = input.new_string as string;
  const replaceAll = (input.replace_all as boolean) ?? false;

  const content = await fsp.readFile(filePath, 'utf-8');
  if (!content.includes(oldStr)) {
    return `Error: old_string not found in ${filePath}`;
  }
  const updated = replaceAll ? content.split(oldStr).join(newStr) : content.replace(oldStr, newStr);
  await fsp.writeFile(filePath, updated, 'utf-8');
  return `File edited: ${filePath}`;
}

async function execBash(input: Record<string, unknown>, cwd: string): Promise<string> {
  const command = input.command as string;
  const timeout = (input.timeout as number) ?? 120_000;
  const { stdout, stderr } = await execAsync(command, { cwd, timeout, maxBuffer: 1024 * 1024 });
  let result = '';
  if (stdout) result += stdout;
  if (stderr) result += (result ? '\n--- stderr ---\n' : '') + stderr;
  return result || '(no output)';
}

async function execGlob(input: Record<string, unknown>, cwd: string): Promise<string> {
  const pattern = input.pattern as string;
  const dir = (input.path as string) ?? cwd;
  // Use find for glob matching
  const { stdout } = await execAsync(
    `find ${dir} -path '*/node_modules' -prune -o -name '${pattern.replace(/'/g, "'\\''")}' -print | head -200`,
    { cwd, timeout: 10_000 },
  );
  return stdout.trim() || '(no matches)';
}

async function execGrep(input: Record<string, unknown>, cwd: string): Promise<string> {
  const pattern = input.pattern as string;
  const dir = (input.path as string) ?? cwd;
  const glob = (input.glob as string) ?? '*';
  const { stdout } = await execAsync(
    `grep -rn --include='${glob}' '${pattern.replace(/'/g, "'\\''")}' ${dir} | head -200`,
    { cwd, timeout: 10_000 },
  );
  return stdout.trim() || '(no matches)';
}

async function execSearchSimilar(input: Record<string, unknown>): Promise<string> {
  const title = (input.title as string) ?? '';
  const body = (input.body as string) ?? '';
  const topK = (input.top_k as number) ?? 3;

  const xlsxPath =
    process.env.COMPLAINT_DATA_PATH ?? path.join(process.cwd(), '민원에이전트자료.xlsx');

  const results = await findSimilar(title, body, topK, xlsxPath);
  if (results.length === 0) return 'No similar complaints found.';

  return JSON.stringify(results, null, 2);
}
