import { evaluate } from './bfws.mjs';
import fs from 'node:fs';
const tab = Number(process.argv[2]);
const js = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : fs.readFileSync(0, 'utf8');
try {
  const r = await evaluate(tab, js);
  console.log(JSON.stringify(r && r.value !== undefined ? r.value : r, null, 1));
} catch (e) {
  console.error(String(e && e.stack || e));
  process.exit(1);
}
