import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function resolveBridgeInvocation(): { command: string; args: string[] } {
  const exeName = process.platform === 'win32' ? 'python_bridge.exe' : 'python_bridge';
  const execDir = path.dirname(process.execPath);

  const binaryCandidates = [
    path.join(execDir, exeName),
    path.resolve(process.cwd(), exeName),
    path.resolve(process.cwd(), 'dist-bin', exeName),
  ];

  for (const candidate of binaryCandidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { command: candidate, args: [] };
    }
  }

  const scriptCandidates = [
    path.resolve(process.cwd(), 'python_bridge.py'),
    path.join(execDir, 'python_bridge.py'),
  ];
  const scriptPath = scriptCandidates.find((p) => fs.existsSync(p)) || scriptCandidates[0];
  const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
  return { command: pyCmd, args: [scriptPath] };
}

export function runPythonBridge<T = unknown>(
  op: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 120_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const { command, args } = resolveBridgeInvocation();
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Python bridge timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to start Python bridge (${command}): ${err.message}`));
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout.trim() || '{}') as { ok?: boolean; data?: T; error?: string };
        if (parsed.ok) {
          resolve(parsed.data as T);
        } else {
          reject(new Error(parsed.error || stderr.trim() || 'Python bridge operation failed'));
        }
      } catch {
        reject(new Error(stderr.trim() || stdout.trim() || 'Invalid response from Python bridge'));
      }
    });

    child.stdin.write(JSON.stringify({ op, payload }));
    child.stdin.end();
  });
}
