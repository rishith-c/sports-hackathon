/**
 * Turns what the ears heard into what to do. A short command is known at once, without any AI. Everything else is a question or a
 * goal and goes to the coach. Nothing here sends, buys or posts anything: it only names one of the commands below, or asks the coach.
 */

export type Command = 'start' | 'stop' | 'pause' | 'again' | 'next' | 'back' | 'louder' | 'quieter' | 'repeat' | 'how' | 'far' | 'show' | 'slower';

/** What each command sounds like, and what the Mac wrote instead when it heard wrong. Only whole sentences count, never one word of many. */
const SAID: Record<Command, string[]> = {
  start: ['start', 'go', 'begin', 'lets go', 'start now', 'go now', 'start the lesson', 'start again'],
  stop: ['stop', 'stop it', 'stop now', 'stop stop'],
  pause: ['pause', 'wait', 'hold on', 'pause it'],
  again: ['again', 'one more', 'one more time', 'once more', 'try again', 'do it again', 'another one'],
  next: ['next', 'next one', 'next lesson', 'go on', 'continue', 'skip'],
  back: ['back', 'go back', 'previous'],
  louder: ['louder', 'speak up', 'turn it up', 'volume up'],
  quieter: ['quieter', 'turn it down', 'volume down', 'not so loud'],
  repeat: ['repeat', 'repeat that', 'say that again', 'say it again', 'what did you say'],
  how: ['how was that', 'how was it', 'how did i do', 'how was that one', 'how was my jump', 'was that good', 'uh was that', 'oh was that'],
  far: ['how far', 'how far was that', 'how far was it', 'how far did i jump', 'how high', 'how high was that', 'how high was it', 'how high did i jump'],
  show: ['show me', 'show me that', 'show it', 'show me again', 'show me the jump', 'replay'],
  slower: ['slower', 'slow', 'slow motion', 'slow it down', 'show me slower', 'slower please'],
};
const KNOWN = new Map(Object.entries(SAID).flatMap(([command, all]) => all.map((words) => [words, command as Command])));

/** Words around a command that change nothing. */
const POLITE = /^(?:(?:ok|okay|hey|hi|please|coach|now|alright|all right|and|so|um|uh|yes|yeah) )+|(?: (?:please|coach|now|thanks|thank you))+$/g;

const plain = (text: string) => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The command, when that is all that was said. */
export function commandIn(text: string): Command | null {
  const words = plain(text);
  return KNOWN.get(words) ?? KNOWN.get(words.replace(POLITE, '')) ?? null;
}

export interface Message { who: 'player' | 'coach'; text: string }

export interface CommandsOptions {
  /** A command. It is up to the page to know what "next" means right now. */
  do(command: Command): void;
  /** A question or a goal, whole. */
  ask(text: string): void;
  /** True while somebody is still talking, so that a sentence with a pause in it stays one sentence. */
  talking?(): boolean;
}

/** After a pause this long the sentence is over. */
const REST_MS = 700;

/** Give it everything from ears.onText. */
export class Commands {
  private begun = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private o: CommandsOptions) {}

  /** `over`: our own voice was speaking too. Its words must not start anything, so then only stop and pause count. */
  heard(text: string, final: boolean, over = false): void {
    if (over) {
      const command = final ? commandIn(text) : null;
      if (command === 'stop' || command === 'pause') this.o.do(command);
      return;
    }
    if (!final) { if (this.begun) this.rest(); return; }
    if (!plain(text)) return;
    // Right after the start of a sentence, a command is only the rest of that sentence.
    const command = this.begun ? null : commandIn(text);
    if (command) return this.o.do(command);
    this.begun = `${this.begun} ${text}`.trim();
    this.rest();
  }

  private rest() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.o.talking?.()) return this.rest();
      const text = this.begun;
      this.begun = '';
      if (worthAsking(text)) this.o.ask(text);
    }, REST_MS);
  }
}

/** "Yeah" and "mhm" are not for the coach. One word can be a goal only when it is about a movement, and those are longer. */
const worthAsking = (text: string) => { const words = plain(text).replace(POLITE, '').split(' '); return words.length > 1 || words[0].length > 4; };
