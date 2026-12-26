/** Private, in-memory drafts for one authenticated student in this browser tab.
 * A navigation between the assistant overview and conversation must not discard
 * an unsent question. No drafts, photo or conversation IDs go to browser storage. */
export type AssistantDraft = { text: string; other: string };
export type AssistantResume = {
  threadId: string;
  drafts: Map<string, AssistantDraft>;
  photo: File | null;
  photoKey: string | null;
};
let current: { owner: string; value: AssistantResume } | null = null;
export function readAssistantResume(owner: string): AssistantResume | undefined {
  if (current?.owner !== owner) return undefined;
  return { ...current.value, drafts: new Map(current.value.drafts) };
}
export function storeAssistantResume(owner: string, value: AssistantResume) {
  current = { owner, value: { ...value, drafts: new Map(value.drafts) } };
}
export function retainAssistantResume(owner: string | null) {
  if (current?.owner !== owner) current = null;
}
