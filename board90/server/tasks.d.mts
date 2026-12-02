export const DEFAULT_MODEL: string;
export const TRANSCRIBE_MODEL: string;
type Msg = { role: string; content: unknown };
export function openaiChat(key: string, model: string, messages: Msg[], json?: boolean): Promise<any>;
export function transcribeAudio(key: string, audio: string, fetchImpl?: typeof fetch): Promise<{ text: string }>;
export function runTask(req: { task: string; payload?: unknown }, chat: (messages: Msg[], json?: boolean) => Promise<any>): Promise<any>;
export function splitDoubtReply(raw: string): { answer: string; subject: string; chapterId: string; followUps: string[] };
export function repairLatex(s: unknown): string;
