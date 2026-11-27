export type PageId =
  | 'dash'
  | 'gaming'
  | 'diag'
  | 'infra'
  | 'net'
  | 'db'
  | 'qa'
  | 'dev'
  | 'term'
  | 'ai'
  | 'ml'
  | 'auto'
  | 'files'
  | 'notes'
  | 'conv'
  | 'clips'
  | 'sec'
  | 'help';

export type Lang = 'id' | 'en';

export interface DiskInfo {
  mount: string;
  fstype: string;
  total: number;
  used: number;
  free: number;
  percent: number;
}

export interface GpuInfo {
  index: string;
  name: string;
  util: number;
  vram_used_mb: number;
  vram_total_mb: number;
  temp_c: number;
  driver: string;
}

export interface GameModeState {
  active: boolean;
  started_at: string | null;
  paused_containers: string[];
  max_gpu_temp: number;
  peak_ram_pct: number;
}

export interface SystemStats {
  hostname: string;
  os: string;
  arch: string;
  node: string;
  cpu_count: number;
  cpu_percent: number;
  mem_total: number;
  mem_used: number;
  mem_percent: number;
  uptime_sec: number;
  battery: { percent: number; plugged: boolean } | null;
  net: { rx_bps: number; tx_bps: number; rx_total: number; tx_total: number };
  disks: DiskInfo[];
  gpus: GpuInfo[];
  lan_ip: string;
  game_mode: GameModeState;
  capabilities: Record<string, boolean>;
}

export interface BriefingData {
  todo_count: number;
  doing_count: number;
  failed_jobs: number;
  unread_notifs: number;
  low_disks: string[];
  uptime_sec: number;
  game_mode_active: boolean;
}

export interface TransferItem {
  id: number | null;
  name: string;
  path: string;
  size: number;
  ext: string;
  source: string;
  created_at: string;
}

export interface ClipItem {
  id: number;
  label: string;
  content: string;
  created_at: string;
}

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  mtime: string;
  ext: string;
}

export interface FileListResponse {
  cwd: string;
  parent: string | null;
  roots: string[];
  home: string;
  downloads: string;
  drop_dir: string;
  items: FileEntry[];
}

export interface NotificationItem {
  id: number;
  ts: string;
  level: string;
  title: string;
  message: string;
  read: number;
}

export interface PreviewTarget {
  path: string;
  name: string;
  ext: string;
}

export interface PcNode {
  id: string;
  name: string;
  baseUrl: string;
  lastConnectedAt?: string;
}

