export const DEFAULT_MODEL: string;
type Msg = { role: string; content: unknown };
export function openaiChat(key: string, model: string, messages: Msg[], json?: boolean): Promise<any>;
export function runTask(req: { task: string; payload?: unknown }, chat: (messages: Msg[], json?: boolean) => Promise<any>): Promise<any>;
