import { createInterface } from 'node:readline/promises';
import {
  PRIORITIES,
  splitRepeatingLater,
  type Priority,
  type Todo,
  type UpdateTodoInput,
} from '@wctodo/shared';
import { Command, InvalidArgumentError, Option } from 'commander';
import { createClient, type Client } from './client';
import { configPath, loadConfig, type CliConfig } from './config';
import {
  formatHeading,
  formatNextDue,
  formatTodoDetail,
  formatTodoLine,
  formatTodoTable,
} from './output';
import { parseRepeat } from './repeat';
import { parseWhen } from './when';

const program = new Command()
  .name('wctodo')
  .description('Manage your todos from the command line')
  .option('--url <url>', 'server URL (env WCTODO_URL)')
  .option('--cert <path>', 'client certificate for mTLS (env WCTODO_CERT)')
  .option('--key <path>', 'client private key for mTLS (env WCTODO_KEY)')
  .option('--ca <path>', 'CA bundle to verify the server (env WCTODO_CA)')
  .showHelpAfterError();

const config = (): CliConfig => loadConfig(program.opts<Partial<CliConfig>>());
const client = (): Client => createClient(config());

const parseId = (value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('Expected a todo id.');
  return n;
};
// --due/--before/--every/--repeat can mean "clear" (null), which commander can't carry through a custom
// option parser, so they're kept as strings and converted here.
const toHours = (value: string | undefined, flag: string) => {
  if (value === undefined) return undefined;
  if (value === 'default') return null;
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < 0) {
    throw new InvalidArgumentError(`${flag}: expected a number of hours, or "default".`);
  }
  return n;
};
const toDue = (value: string | undefined) => (value === undefined ? undefined : parseWhen(value));

const toRepeat = (value: string | undefined) =>
  value === undefined ? undefined : parseRepeat(value);

interface NotifyFlags {
  due?: string;
  before?: string;
  every?: string;
  repeat?: string;
}
const notifyInput = (opts: NotifyFlags) => ({
  dueAt: toDue(opts.due),
  notifyBeforeHours: toHours(opts.before, '--before'),
  notifyEveryHours: toHours(opts.every, '--every'),
  repeat: toRepeat(opts.repeat),
});

const parsePosition = (value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('Expected a position >= 1.');
  return n;
};

const priorityOption = () =>
  new Option('-p, --priority <priority>', 'priority').choices([...PRIORITIES]);
const dueHelp = 'due date: 2026-11-20, "2026-11-20 14:30", tomorrow, "fri 17:00", +3d, +4h, none';
const beforeHelp = 'start notifying this many hours before due ("default" for server default)';
const everyHelp = 'repeat notifications every N hours, 0 = off ("default" for server default)';
const repeatHelp =
  'repeat the todo: daily, weekly, monthly, sun, "mon,thu", weekdays, "every 2 weeks", ' +
  '"every 30 days after done", none';

const print = (json: boolean | undefined, data: unknown, text: () => string) =>
  console.log(json ? JSON.stringify(data, null, 2) : text());

program
  .command('list')
  .alias('ls')
  .description('list open todos in order, then repeating todos that are not due soon')
  .option('-c, --completed', 'list completed todos instead')
  .option('-a, --all', 'list open and completed todos')
  .option('--json', 'output JSON')
  .action(async (opts: { completed?: boolean; all?: boolean; json?: boolean }) => {
    const api = client();
    const status = opts.all ? 'all' : opts.completed ? 'completed' : 'open';
    const [list, settings] = await Promise.all([api.list(status), api.settings()]);
    const now = new Date();
    const { current, later } = splitRepeatingLater(list, now, settings.notifyBeforeHours);
    print(opts.json, [...current, ...later], () => {
      const table = formatTodoTable(current, settings, now);
      if (later.length === 0) return table;
      return `${table}\n\n${formatHeading('Repeating, not due soon')}\n${formatTodoTable(later, settings, now)}`;
    });
  });

program
  .command('add')
  .description('add a todo')
  .argument('<title...>', 'title')
  .option('-d, --detail <text>', 'detail')
  .option('--due <when>', dueHelp)
  .addOption(priorityOption())
  .option('--before <hours>', beforeHelp)
  .option('--every <hours>', everyHelp)
  .option('-r, --repeat <rule>', `${repeatHelp} (without --due, starts at the next 09:00)`)
  .option('--at <position>', 'insert at this position instead of the end', parsePosition)
  .option('--json', 'output JSON')
  .action(
    async (
      words: string[],
      opts: NotifyFlags & { detail?: string; priority?: Priority; at?: number; json?: boolean },
    ) => {
      const todo = await client().create({
        title: words.join(' '),
        detail: opts.detail,
        priority: opts.priority,
        position: opts.at,
        ...notifyInput(opts),
      });
      print(opts.json, todo, () => `Added ${formatTodoLine(todo)}`);
    },
  );

program
  .command('show')
  .description('show a todo')
  .argument('<id>', 'todo id', parseId)
  .option('--json', 'output JSON')
  .action(async (id: number, opts: { json?: boolean }) => {
    const api = client();
    const [todo, settings] = await Promise.all([api.get(id), api.settings()]);
    print(opts.json, todo, () => formatTodoDetail(todo, settings, new Date()));
  });

program
  .command('edit')
  .description('update a todo')
  .argument('<id>', 'todo id', parseId)
  .option('-t, --title <title>', 'new title')
  .option('-d, --detail <text>', 'new detail ("" to clear)')
  .option('--due <when>', dueHelp)
  .addOption(priorityOption())
  .option('--before <hours>', beforeHelp)
  .option('--every <hours>', everyHelp)
  .option('-r, --repeat <rule>', repeatHelp)
  .option('--json', 'output JSON')
  .action(
    async (
      id: number,
      opts: NotifyFlags & { title?: string; detail?: string; priority?: Priority; json?: boolean },
    ) => {
      const input: UpdateTodoInput = {
        title: opts.title,
        detail: opts.detail,
        priority: opts.priority,
        ...notifyInput(opts),
      };
      if (Object.values(input).every((v) => v === undefined)) {
        throw new Error('Nothing to change. See: wctodo edit --help');
      }
      const todo = await client().update(id, input);
      print(opts.json, todo, () => `Updated ${formatTodoLine(todo)}`);
    },
  );

program
  .command('done')
  .description('mark todos as completed')
  .argument('<ids...>', 'todo ids', (v, prev: number[] = []) => [...prev, parseId(v)])
  .action(async (ids: number[]) => {
    const api = client();
    for (const id of ids) {
      const todo = await api.complete(id);
      // Repeating todos stay open with their next due date.
      console.log(
        `Completed ${formatTodoLine(todo)}${todo.completedAt ? '' : formatNextDue(todo)}`,
      );
    }
  });

program
  .command('skip')
  .description('move repeating todos on to their next due date without completing them')
  .argument('<ids...>', 'todo ids', (v, prev: number[] = []) => [...prev, parseId(v)])
  .action(async (ids: number[]) => {
    const api = client();
    for (const id of ids) {
      const todo = await api.skip(id);
      console.log(`Skipped ${formatTodoLine(todo)}${formatNextDue(todo)}`);
    }
  });

program
  .command('reopen')
  .description('mark completed todos as open again (they go to the end of the list)')
  .argument('<ids...>', 'todo ids', (v, prev: number[] = []) => [...prev, parseId(v)])
  .action(async (ids: number[]) => {
    const api = client();
    for (const id of ids) console.log(`Reopened ${formatTodoLine(await api.reopen(id))}`);
  });

program
  .command('rm')
  .alias('delete')
  .description('delete todos permanently')
  .argument('<ids...>', 'todo ids', (v, prev: number[] = []) => [...prev, parseId(v)])
  .option('-y, --yes', 'do not ask for confirmation')
  .action(async (ids: number[], opts: { yes?: boolean }) => {
    const api = client();
    const todos: Todo[] = [];
    for (const id of ids) todos.push(await api.get(id));
    if (!opts.yes) {
      if (!process.stdin.isTTY)
        throw new Error('Refusing to delete without --yes (not a terminal)');
      todos.forEach((t) => console.log(`  ${formatTodoLine(t)}`));
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await rl.question(`Delete ${todos.length} todo(s)? [y/N] `);
      rl.close();
      if (!/^y(es)?$/i.test(answer.trim())) return console.log('Cancelled.');
    }
    for (const t of todos) {
      await api.remove(t.id);
      console.log(`Deleted #${t.id} ${t.title}`);
    }
  });

program
  .command('move')
  .alias('mv')
  .description('move an open todo to a position in the list')
  .argument('<id>', 'todo id', parseId)
  .argument('<position>', 'new position (1 = next up), or "top" / "bottom"')
  .action(async (id: number, where: string) => {
    const position =
      where === 'top' ? 1 : where === 'bottom' ? Number.MAX_SAFE_INTEGER : parsePosition(where);
    const todo = await client().move(id, position);
    console.log(`Moved ${formatTodoLine(todo)} to position ${todo.position}`);
  });

program
  .command('notify-test')
  .description('send a test notification through the server')
  .action(async () => {
    await client().testNotification();
    console.log('Test notification sent.');
  });

program
  .command('config')
  .description('show the effective CLI configuration')
  .action(() => {
    console.log(`config file: ${configPath()}`);
    const c = config();
    console.log(`url:  ${c.url}`);
    console.log(`mTLS: ${c.cert ? `cert=${c.cert} key=${c.key}` : 'off (no client certificate)'}`);
    console.log(`ca:   ${c.ca ?? 'system default'}`);
  });

try {
  await program.parseAsync();
} catch (err) {
  console.error(`error: ${(err as Error).message}`);
  process.exitCode = 1;
}
