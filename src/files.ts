/** Archivos del proyecto que encajan con lo escrito tras «@», los mejores primero. */
export function findFiles(all: string[], q: string, max = 30): string[] {
  const s = q.toLowerCase().replace(/\\/g, '/');
  const score = (f: string) => {
    const p = f.toLowerCase(), base = p.slice(p.lastIndexOf('/') + 1);
    return base.startsWith(s) ? 0 : base.includes(s) ? 1 : p.includes(s) ? 2 : 9;
  };
  return all.map(f => [score(f), f] as const).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1])).slice(0, max).map(x => x[1]);
}
export const mention = (file: string) => (/\s/.test(file) ? `@"${file}"` : `@${file}`);

export interface Open { file: string; from?: number; to?: number; text?: string }
/** Lo que el editor tiene abierto o seleccionado, con las mismas etiquetas que usa Claude Code. */
export function ideNote(o: Open): string {
  const end = 'This may or may not be related to the current task.';
  return o.text ? `<ide_selection>The user selected the lines ${o.from} to ${o.to} from ${o.file}:\n${o.text}\n\n${end}</ide_selection>`
    : `<ide_opened_file>The user opened the file ${o.file} in the IDE. ${end}</ide_opened_file>`;
}
