import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SessionInfoSchema, type SessionInfo } from '@pinpoint/shared';
import { z } from 'zod';

const RegistrySchema = z.object({ sessions: z.array(SessionInfoSchema) });

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * ~/.pinpoint/sessions.json: one entry per running channel server. Writes are atomic
 * (temp file + rename); dead PIDs are pruned on every read.
 */
export class SessionRegistry {
  readonly file: string;

  constructor(
    home: string,
    private readonly alive: (pid: number) => boolean = isAlive,
  ) {
    this.file = path.join(home, 'sessions.json');
  }

  private read(): SessionInfo[] {
    try {
      const parsed = RegistrySchema.safeParse(JSON.parse(readFileSync(this.file, 'utf8')));
      return parsed.success ? parsed.data.sessions : [];
    } catch {
      return [];
    }
  }

  private write(sessions: SessionInfo[]): void {
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ sessions }, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  list(): SessionInfo[] {
    const all = this.read();
    const live = all.filter((s) => this.alive(s.pid));
    if (live.length !== all.length) {
      try {
        this.write(live);
      } catch {
        // read-only home is fine for listing
      }
    }
    return live;
  }

  register(info: SessionInfo): void {
    const others = this.list().filter((s) => s.pid !== info.pid && s.port !== info.port);
    this.write([...others, info]);
  }

  unregister(pid: number): void {
    try {
      this.write(this.read().filter((s) => s.pid !== pid));
    } catch {
      // best effort on exit
    }
  }
}
