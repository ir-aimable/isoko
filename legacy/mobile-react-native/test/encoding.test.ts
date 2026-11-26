// Guards against text that would show up garbled on screen, e.g. "Â·" instead of "·".
// This happens when a UTF-8 file is re-saved by a tool that assumed Windows-1252.
import fs from 'fs';
import path from 'path';

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(ts|tsx|json)$/.test(e.name) ? [p] : [];
  });
}

const root = path.join(__dirname, '..');
const files = [...sourceFiles(path.join(root, 'src')), path.join(root, 'App.tsx'), path.join(root, 'app.json')];

test.each(files.map((f) => [path.relative(root, f)]))('%s is clean UTF-8 without a BOM', (rel) => {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  expect(text.charCodeAt(0)).not.toBe(0xfeff);
  expect(text).not.toMatch(/�/);
  expect(text).not.toMatch(/[ÃÂâ][\u0080-¿Œ-™]/);
});
