import { useEffect, useState, type FormEvent } from 'react';
import { Globe, Plus, Power, Radar, ShieldCheck, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface WolRow {
  id: number;
  name: string;
  mac: string;
  broadcast: string;
}

interface NetworkPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

function calcCidr(input: string) {
  const [ipStr, prefixStr] = input.trim().split('/');
  const prefix = Number(prefixStr);
  const parts = (ipStr || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return null;
  }
  const ipInt = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const toIp = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const hosts = prefix >= 31 ? (prefix === 32 ? 1 : 2) : Math.max(0, 2 ** (32 - prefix) - 2);
  return {
    network: toIp(network),
    broadcast: toIp(broadcast),
    netmask: toIp(mask),
    firstHost: prefix >= 31 ? toIp(network) : toIp(network + 1),
    lastHost: prefix >= 31 ? toIp(broadcast) : toIp(broadcast - 1),
    hosts,
  };
}

export function NetworkPage({ lang, onToast }: NetworkPageProps) {
  const [host, setHost] = useState('cloudflare.com');
  const [diagOut, setDiagOut] = useState('');
  const [busy, setBusy] = useState(false);

  const [scanHost, setScanHost] = useState('127.0.0.1');
  const [scanPorts, setScanPorts] = useState('22,80,443,3000,5432,6379,8080');
  const [openPorts, setOpenPorts] = useState<Array<{ port: number; service: string }>>([]);

  const [cidrInput, setCidrInput] = useState('192.168.1.0/24');
  const [devices, setDevices] = useState<WolRow[]>([]);
  const [devName, setDevName] = useState('');
  const [devMac, setDevMac] = useState('');
  const [devBcast, setDevBcast] = useState('255.255.255.255');

  async function loadWol() {
    const d = await api<{ devices: WolRow[] }>('/api/wol');
    setDevices(d.devices || []);
  }

  useEffect(() => {
    void loadWol();
  }, []);

  async function runDiag(type: 'ping' | 'traceroute' | 'dns' | 'ssl') {
    setBusy(true);
    try {
      const res = await postJson<any>(`/api/net/${type}`, { host });
      if (type === 'ping' || type === 'traceroute') {
        setDiagOut(res.output || 'No output');
      } else {
        setDiagOut(JSON.stringify(res, null, 2));
      }
    } catch (err: unknown) {
      setDiagOut((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runPortScan(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await postJson<{ open: Array<{ port: number; service: string }> }>('/api/net/portscan', {
        host: scanHost,
        ports: scanPorts,
      });
      setOpenPorts(res.open || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function addWol(e: FormEvent) {
    e.preventDefault();
    if (!devName.trim() || !devMac.trim()) return;
    await postJson('/api/wol', { name: devName.trim(), mac: devMac.trim(), broadcast: devBcast.trim() });
    setDevName('');
    setDevMac('');
    await loadWol();
  }

  async function wakeDevice(mac: string, broadcast: string) {
    try {
      await postJson('/api/wol/send', { mac, broadcast });
      onToast(`Magic packet sent to ${mac}`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  const cidr = calcCidr(cidrInput);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Lab Jaringan' : 'Network Lab'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Ping, traceroute, DNS, TLS certificate inspection, TCP port scanning, CIDR planning, and Wake-on-LAN.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            Host Diagnostics & SSL Inspector
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="Hostname or IP..."
              className="flex-1 min-w-[180px] px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
            />
            {(['ping', 'traceroute', 'dns', 'ssl'] as const).map((op) => (
              <button
                key={op}
                type="button"
                disabled={busy}
                onClick={() => runDiag(op)}
                className="px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-zinc-100 uppercase cursor-pointer disabled:opacity-50"
              >
                {op}
              </button>
            ))}
          </div>
          <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-zinc-300 h-60 overflow-auto whitespace-pre-wrap">
            {diagOut || 'Run Ping, Traceroute, DNS lookup, or TLS/SSL inspection above.'}
          </pre>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Radar className="w-4 h-4 text-emerald-400" />
            TCP Port Scanner
          </h2>
          <form onSubmit={runPortScan} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              value={scanHost}
              onChange={(e) => setScanHost(e.target.value)}
              placeholder="Host"
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <input
              value={scanPorts}
              onChange={(e) => setScanPorts(e.target.value)}
              placeholder="22,80,443 or 8000-8020"
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Scan Ports
            </button>
          </form>
          <div className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] h-40 overflow-y-auto font-mono text-xs">
            {openPorts.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {openPorts.map((p) => (
                  <div key={p.port} className="p-2 rounded bg-[#161619] text-emerald-400">
                    :{p.port} <span className="text-zinc-400">{p.service}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-zinc-500">No open ports detected in the last scan.</div>
            )}
          </div>

          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Instant CIDR Subnet Calculator
              </span>
              <input
                value={cidrInput}
                onChange={(e) => setCidrInput(e.target.value)}
                className="w-44 px-2.5 py-1 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
            </div>
            {cidr ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-zinc-300">
                <div>Net: {cidr.network}</div>
                <div>Bcast: {cidr.broadcast}</div>
                <div>Mask: {cidr.netmask}</div>
                <div>First: {cidr.firstHost}</div>
                <div>Last: {cidr.lastHost}</div>
                <div className="text-emerald-400">Usable: {cidr.hosts.toLocaleString()}</div>
              </div>
            ) : (
              <div className="text-xs text-red-400 font-mono">Invalid CIDR notation (use e.g. 10.0.0.0/24)</div>
            )}
          </div>
        </div>
      </div>

      {/* Wake-on-LAN */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Wake-on-LAN Device Vault</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {devices.map((d) => (
            <div key={d.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium text-white truncate">{d.name}</div>
                <div className="text-xs font-mono text-zinc-500">
                  {d.mac} · {d.broadcast}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => wakeDevice(d.mac, d.broadcast)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-semibold cursor-pointer"
                >
                  <Power className="w-3 h-3" /> Wake
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await postJson('/api/wol/delete', { id: d.id });
                    await loadWol();
                  }}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
        <form onSubmit={addWol} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-white/[0.06]">
          <input
            value={devName}
            onChange={(e) => setDevName(e.target.value)}
            placeholder="Device name..."
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
          />
          <input
            value={devMac}
            onChange={(e) => setDevMac(e.target.value)}
            placeholder="AA:BB:CC:DD:EE:FF"
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          />
          <input
            value={devBcast}
            onChange={(e) => setDevBcast(e.target.value)}
            placeholder="255.255.255.255"
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Save Device
          </button>
        </form>
      </div>
    </div>
  );
}
