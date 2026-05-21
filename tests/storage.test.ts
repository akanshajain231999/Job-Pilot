import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as storage from '../src/background/storage';
import type { Profile, Artifact } from '../src/shared/types';

const mem = new Map<string, unknown>();

beforeEach(() => {
  mem.clear();
  (globalThis as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: vi.fn((keys: string | string[]) => {
          const k = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const key of k) if (mem.has(key)) out[key] = mem.get(key);
          return Promise.resolve(out);
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) mem.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn((key: string) => { mem.delete(key); return Promise.resolve(); }),
      },
    },
  };
});

describe('storage', () => {
  it('getProfile returns null when not set', async () => {
    expect(await storage.getProfile()).toBeNull();
  });

  it('setProfile then getProfile returns the saved profile', async () => {
    const p = { resumeMarkdown: 'x', personalWebsiteUrl: null, preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] }, contact: { name: 'a', email: 'b', phone: null, links: [] } } satisfies Profile;
    await storage.setProfile(p);
    expect(await storage.getProfile()).toEqual(p);
  });

  it('getApiKey returns null when not set', async () => {
    expect(await storage.getApiKey()).toBeNull();
  });

  it('saveArtifact appends and listArtifacts returns them', async () => {
    const a: Artifact = { kind: 'cover-letter', jobUrl: 'u', markdown: '#', createdAt: 't', id: '1' };
    await storage.saveArtifact(a);
    expect(await storage.listArtifacts()).toEqual([a]);
  });

  it('deleteArtifact removes by id', async () => {
    const a1: Artifact = { kind: 'cover-letter', jobUrl: 'u', markdown: '#', createdAt: 't', id: '1' };
    const a2: Artifact = { kind: 'tailored-resume', jobUrl: 'u', markdown: '#', createdAt: 't', id: '2' };
    await storage.saveArtifact(a1);
    await storage.saveArtifact(a2);
    await storage.deleteArtifact('1');
    const all = await storage.listArtifacts();
    expect(all.map(x => x.id)).toEqual(['2']);
  });
});
