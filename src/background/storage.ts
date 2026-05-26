import type { MasterProfile, DesignSpec, StoredProfile } from '../shared/types';

async function get<T>(key: string): Promise<T | null> {
  const r = await chrome.storage.local.get(key);
  return (r[key] as T | undefined) ?? null;
}
async function set<T>(key: string, value: T): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export const getApiKey = () => get<string>('apiKey');
export const setApiKey = (k: string) => set('apiKey', k);

export async function getProfile(): Promise<StoredProfile> {
  const masterProfile = await get<MasterProfile>('masterProfile');
  const designSpec = await get<DesignSpec>('designSpec');
  if (!masterProfile || !designSpec) return null;
  return { masterProfile, designSpec };
}
export async function saveProfile(masterProfile: MasterProfile, designSpec: DesignSpec): Promise<void> {
  await set('masterProfile', masterProfile);
  await set('designSpec', designSpec);
}

export const getDebug = async () => (await get<boolean>('debugMode')) ?? false;
export const setDebugMode = (on: boolean) => set('debugMode', on);
