import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/**
 * Asks Astra for a short answer through one Codex that stays open, with this Mac's ChatGPT sign-in and never an API key.
 * That gives the first words in about two seconds, where starting Codex for each question takes over four.
 *
 * What a player says is not trusted, so Astra gets nothing to use: an empty folder, a sandbox that cannot write, and no tools.
 * Some of Codex's own cannot be taken away, such as asking other agents. The moment Astra reaches for one, everything stops.
 */

const MODEL = 'gpt-6.3-astra';
const OFF = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin', 'memories', 'chronicle', 'multi_agent', 'multi_agent_v2', 'image_generation', 'browser_use',
  'computer_use', 'in_app_browser', 'goals', 'hooks', 'skill_search', 'tool_suggest', 'view_image', 'sleep_tool', 'shell_snapshot', 'workspace_dependencies', 'code_mode_host'];
/** No web, and none of this Mac's own files, skills or notes in the question. */
const PLAIN = ['web_search="disabled"', 'notify=[]', 'project_doc_max_bytes=0', 'skills.include_instructions=false', 'skills.bundled.enabled=false', 'include_apps_instructions=false', 'include_environment_context=false'];
/** Everything Astra may do. Anything else is a tool. */
const TALKING = new Set(['userMessage', 'agentMessage', 'reasoning']);

type Json = Record<string, any>;
interface Turn { thread: string; id?: string; text: Map<string, string>; onText(text: string): void; end(e: Error | null, text?: string): void }

/** How long Astra thinks before she answers. */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export class Codex {
  private readonly child: ChildProcess;
  private readonly calls = new Map<number, { ok(r: Json): void; no(e: Error): void }>();
  private readonly turns = new Map<string, Turn>();
  private spare: Promise<string> | null = null;
  private n = 0;
  dead = false;

  private constructor(private readonly dir: string, private readonly instructions: string, off: string[], cmd: string, args: string[]) {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/API_KEY|ACCESS_TOKEN/.test(k)) delete env[k];
    const more = [...PLAIN, ...off.map((name) => `mcp_servers.${name}.enabled=false`)].flatMap((c) => ['-c', c]);
    this.child = spawn(cmd, [...args, 'app-server', ...more, ...OFF.flatMap((f) => ['--disable', f])], { cwd: dir, env, stdio: ['pipe', 'pipe', 'ignore'] });
    const over = () => {
      this.dead = true;
      for (const c of this.calls.values()) c.no(new Error('codex stopped'));
      for (const t of [...this.turns.values()]) t.end(new Error('codex stopped'));
      this.calls.clear();
    };
    this.child.on('error', over);
    this.child.stdin!.on('error', () => {});
    createInterface({ input: this.child.stdout! }).on('line', (l) => { try { this.hear(JSON.parse(l)); } catch { /* not a message */ } }).on('close', over);
  }

  /** Starts it, and gives it back only when it is signed in with ChatGPT and has no tools from outside. */
  static async open(instructions: string, cmd = 'codex', args: string[] = []): Promise<Codex> {
    const dir = mkdtempSync(join(tmpdir(), 'somatic-talk-'));
    process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
    const start = async (off: string[]) => {
      const c = new Codex(dir, instructions, off, cmd, args);
      await c.call('initialize', { clientInfo: { name: 'somatic', title: null, version: '1' }, capabilities: null });
      c.send({ method: 'initialized' });
      const { config } = await c.call('config/read', { includeLayers: false });
      return { c, servers: Object.entries((config?.mcp_servers ?? {}) as Record<string, { enabled?: boolean }>) };
    };
    // It reads the settings of the person who owns this Mac, and there can be programs in there that Astra could run.
    let { c, servers } = await start([]);
    try {
      if (servers.length) { c.stop(); ({ c, servers } = await start(servers.map(([name]) => name))); }
      if (servers.some(([, s]) => s.enabled !== false)) throw new Error('codex kept a tool');
      const { data } = await c.call('mcpServerStatus/list', {});
      if ((data as Json[]).some((s) => Object.keys(s.tools ?? {}).length)) throw new Error('codex kept a tool');
      const { account } = await c.call('account/read', { refreshToken: false });
      if (account?.type !== 'chatgpt') throw new Error('codex is not signed in with ChatGPT');
    } catch (e) { c.stop(); throw e; }
    c.next();
    return c;
  }

  stop() { this.dead = true; this.child.stdin!.end(); this.child.kill(); }

  /** Astra reached for a tool. The next question gets a new Codex. */
  private caught() {
    this.stop();
    for (const t of [...this.turns.values()]) t.end(new Error('astra used a tool'));
  }

  private send(o: Json) { this.child.stdin!.write(`${JSON.stringify(o)}\n`); }

  private call(method: string, params: Json): Promise<Json> {
    if (this.dead) return Promise.reject(new Error('codex stopped'));
    const id = ++this.n;
    return new Promise((ok, no) => {
      const timer = setTimeout(() => { this.calls.delete(id); no(new Error(`${method} took too long`)); }, 10_000);
      this.calls.set(id, { ok: (r) => { clearTimeout(timer); ok(r); }, no: (e) => { clearTimeout(timer); no(e); } });
      this.send({ id, method, params });
    });
  }

  private hear(m: Json) {
    if (m.method === undefined) {
      const c = this.calls.get(m.id);
      this.calls.delete(m.id);
      return m.error ? c?.no(new Error(String(m.error.message).slice(0, 200))) : c?.ok(m.result);
    }
    const p = m.params ?? {}, turn = this.turns.get(p.threadId);
    // Codex asks us something, such as a permission. The answer is always no.
    if (m.id !== undefined) return this.caught();
    // Checked for every conversation, because an agent that Astra started has one of its own.
    if ((m.method === 'item/started' || m.method === 'item/completed') && !TALKING.has(p.item.type)) return this.caught();
    if (!turn) return;
    if (m.method === 'turn/started') turn.id = p.turn.id;
    else if (m.method === 'item/agentMessage/delta') { const text = (turn.text.get(p.itemId) ?? '') + p.delta; turn.text.set(p.itemId, text); turn.onText(text); }
    else if (m.method === 'item/completed' && p.item.type === 'agentMessage') turn.text.set(p.item.id, p.item.text);
    else if (m.method === 'turn/completed') turn.end(p.turn.status === 'completed' ? null : new Error(`astra: ${String(p.turn.error?.message ?? p.turn.status).slice(0, 160)}`), [...turn.text.values()].at(-1));
  }

  /** A new conversation is always waiting, so that nobody waits for one and no player sees what another one said. */
  private next(): Promise<string> {
    const made = this.call('thread/start', { model: MODEL, cwd: this.dir, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, serviceTier: 'fast', baseInstructions: this.instructions, developerInstructions: '' }).then((r) => r.thread.id as string);
    made.catch(() => {});
    return this.spare = made;
  }

  /** One question, with the paths of pictures to look at. onText gets all of the answer so far. More effort takes longer. */
  async ask(text: string, schema: unknown, onText: (text: string) => void, signal: AbortSignal, pictures: string[] = [], effort: Effort = 'low'): Promise<string> {
    // Taken before anything else happens, so that two questions at once never get the same conversation.
    const mine = this.spare ?? this.next();
    this.next();
    const thread = await mine;
    signal.throwIfAborted();
    return new Promise<string>((resolve, reject) => {
      const stop = () => turn.end(signal.reason instanceof Error ? signal.reason : new Error('stopped'));
      const turn: Turn = { thread, text: new Map(), onText, end: (e, said) => {
        if (!this.turns.delete(thread)) return;
        signal.removeEventListener('abort', stop);
        if (e && turn.id && !this.dead) this.call('turn/interrupt', { threadId: thread, turnId: turn.id }).catch(() => {});
        if (e || !said) reject(e ?? new Error('astra said nothing')); else resolve(said);
      } };
      this.turns.set(thread, turn);
      signal.addEventListener('abort', stop, { once: true });
      this.call('turn/start', { threadId: thread, input: [{ type: 'text', text, text_elements: [] }, ...pictures.map((path) => ({ type: 'localImage', path, detail: 'original' }))], effort, serviceTier: 'fast', outputSchema: schema }).catch((e: Error) => turn.end(e));
    });
  }
}
