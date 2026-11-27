import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type { PcNode } from '../types';

const NODES_KEY = 'nexus_saved_nodes_v1';
const ACTIVE_NODE_KEY = 'nexus_active_node_v1';
const NATIVE_TOKEN_PREFIX = 'nexus_native_tok_';

// In-memory store for web browser sessions (never persists tokens in browser Web Storage)
const memoryNodeTokens = new Map<string, string>();
let memoryNodes: PcNode[] = [];
let memoryActiveNodeId = '';

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function normalizeNodeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('PC host address is required');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// or https:// addresses are supported');
  }
  if (!parsed.port && parsed.protocol === 'http:' && !parsed.hostname.endsWith('.ts.net')) {
    parsed.port = '3000';
  }
  return parsed.origin;
}

export async function loadSavedNodes(): Promise<PcNode[]> {
  if (isNative()) {
    try {
      const { value } = await Preferences.get({ key: NODES_KEY });
      const parsed = value ? (JSON.parse(value) as PcNode[]) : [];
      memoryNodes = Array.isArray(parsed) ? parsed : [];
      return memoryNodes;
    } catch {
      return memoryNodes;
    }
  }
  return memoryNodes;
}

export async function saveNodesList(nodes: PcNode[]): Promise<void> {
  memoryNodes = nodes;
  if (isNative()) {
    await Preferences.set({ key: NODES_KEY, value: JSON.stringify(nodes) });
  }
}

export async function getActiveNodeId(): Promise<string> {
  if (isNative()) {
    try {
      const { value } = await Preferences.get({ key: ACTIVE_NODE_KEY });
      memoryActiveNodeId = value || '';
    } catch {
      // keep memory value
    }
  }
  return memoryActiveNodeId;
}

export async function setActiveNodeId(id: string): Promise<void> {
  memoryActiveNodeId = id;
  if (isNative()) {
    await Preferences.set({ key: ACTIVE_NODE_KEY, value: id });
  }
}

export async function loadNodeToken(nodeId: string): Promise<string> {
  if (!nodeId) return '';
  if (isNative()) {
    try {
      const { value } = await Preferences.get({ key: `${NATIVE_TOKEN_PREFIX}${nodeId}` });
      if (value) {
        memoryNodeTokens.set(nodeId, value);
        return value;
      }
    } catch {
      // ignore
    }
  }
  return memoryNodeTokens.get(nodeId) || '';
}

export async function saveNodeToken(nodeId: string, token: string): Promise<void> {
  if (!nodeId) return;
  memoryNodeTokens.set(nodeId, token);
  if (isNative()) {
    await Preferences.set({ key: `${NATIVE_TOKEN_PREFIX}${nodeId}`, value: token });
  }
}

export async function clearNodeToken(nodeId: string): Promise<void> {
  if (!nodeId) return;
  memoryNodeTokens.delete(nodeId);
  if (isNative()) {
    await Preferences.remove({ key: `${NATIVE_TOKEN_PREFIX}${nodeId}` });
  }
}
