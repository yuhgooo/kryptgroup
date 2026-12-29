// A small JSON file that remembers things on this PC.
import fs from 'node:fs';
import path from 'node:path';

export function store(file, start = {}) {
  let data = { ...start };
  try {
    data = { ...start, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    // Keep a damaged file to look at, rather than writing over it.
    if (e.code !== 'ENOENT') try { fs.renameSync(file, `${file}.damaged`); } catch {}
  }
  return {
    get: (key) => (key === undefined ? data : data[key]),
    set(patch) {
      data = { ...data, ...patch };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.new`, JSON.stringify(data, null, 2));
      fs.renameSync(`${file}.new`, file);
      return data;
    },
  };
}
