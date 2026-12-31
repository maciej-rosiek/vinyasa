import type { CallToolResult } from '@modelcontextprotocol/server';
import { ProviderError } from '../../providers/port.ts';
import { ToolProblem } from './workbench.ts';

export async function answering(work: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await work()) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: problemOf(error) }] };
  }
}

export function problemOf(error: unknown): string {
  if (error instanceof ToolProblem || error instanceof ProviderError) {
    return error.message;
  }
  console.error(error);
  return 'Something went wrong on the server';
}
