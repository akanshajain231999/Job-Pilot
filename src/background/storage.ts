import type { Profile, ApplicationData, Artifact } from '../shared/types';

async function get<T>(key: string): Promise<T | null> {
  const result = await chrome.storage.local.get(key);
  return (result[key] as T | undefined) ?? null;
}

async function set<T>(key: string, value: T): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export async function getProfile(): Promise<Profile | null> {
  const p = await get<Profile>('profile');
  if (!p) return null;
  return { ...p, personalWebsiteUrl: p.personalWebsiteUrl ?? null };
}
export const setProfile = (p: Profile) => set('profile', p);

export const getApplicationData = () => get<ApplicationData>('applicationData');
export const setApplicationData = (d: ApplicationData) => set('applicationData', d);

export const getApiKey = () => get<string>('apiKey');
export const setApiKey = (k: string) => set('apiKey', k);

export async function listArtifacts(): Promise<Artifact[]> {
  return (await get<Artifact[]>('artifacts')) ?? [];
}

export async function saveArtifact(a: Artifact): Promise<void> {
  const all = await listArtifacts();
  all.push(a);
  await set('artifacts', all);
}

export async function deleteArtifact(id: string): Promise<void> {
  const all = await listArtifacts();
  await set('artifacts', all.filter(a => a.id !== id));
}
