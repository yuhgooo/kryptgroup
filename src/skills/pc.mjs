// How the computer is doing.
import fs from 'node:fs/promises';
import os from 'node:os';

const gb = (b) => `${Math.round(b / 2 ** 30)} gigabytes`;
const ticks = () => os.cpus().reduce((t, { times }) => ({
  idle: t.idle + times.idle, all: t.all + Object.values(times).reduce((a, b) => a + b, 0),
}), { idle: 0, all: 0 });

export default {
  name: 'pc_status',
  description: 'How busy this computer is right now: processor, memory, free disk space and how long it has been on.',
  match: (text) => (/^(?:how(?:'s| is) (?:my |the )?(?:pc|computer|laptop)(?: doing)?|(?:pc|computer) status)\??$/i.test(text) ? {} : null),
  async run() {
    const a = ticks();
    await new Promise((r) => setTimeout(r, 400));
    const b = ticks();
    const cpu = Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.all - a.all)));
    const mem = Math.round(100 * (1 - os.freemem() / os.totalmem()));
    const disk = await fs.statfs(os.homedir());
    const hours = Math.round(os.uptime() / 3600);
    return `Processor at ${cpu} percent, memory at ${mem} percent of ${gb(os.totalmem())}, and ${gb(disk.bavail * disk.bsize)} free on the disk. It's been on for ${hours < 48 ? `${hours} hour${hours === 1 ? '' : 's'}` : `${Math.round(hours / 24)} days`}.`;
  },
};
