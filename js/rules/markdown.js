// Turns an exported rules file (Markdown) into sections with their tables and text.
// Nothing here knows about the game: it only reads headings, tables and paragraphs.

export function unescapeMd(s) {
  return s.replace(/\\([\[\]*_`#|\\()-])/g, '$1').trim();
}

export function stripBold(s) {
  return s.replace(/\*\*/g, '');
}

function splitRow(line) {
  // "| a | b |" -> ["a", "b"], respecting escaped pipes
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '\\' && inner[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '|') { cells.push(cur); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur);
  return cells.map(c => unescapeMd(c));
}

/**
 * Returns a flat list of blocks: {type:'heading', level, text, path}
 * | {type:'table', headers, rows, path} | {type:'text', text, path}.
 * `path` is the list of heading texts above the block, outermost first.
 */
export function parseMarkdown(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  const path = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      path.length = level - 1;
      path[level - 1] = unescapeMd(h[2]);
      blocks.push({ type: 'heading', level, text: unescapeMd(h[2]), path: path.slice(0, level - 1) });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const tableLines = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) tableLines.push(lines[i++]);
      const headers = splitRow(tableLines[0]);
      const rows = tableLines.slice(2).map(splitRow);
      blocks.push({ type: 'table', headers, rows, path: path.filter(Boolean).slice() });
      continue;
    }
    if (line.trim()) {
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*\|/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i])) para.push(lines[i++]);
      blocks.push({ type: 'text', text: para.join('\n'), path: path.filter(Boolean).slice() });
      continue;
    }
    i++;
  }
  return blocks;
}

/** Table rows as objects keyed by header text. */
export function rowsAsObjects(table) {
  return table.rows.map(r => {
    const o = {};
    table.headers.forEach((h, k) => { o[h] = (r[k] ?? '').trim(); });
    return o;
  });
}

/** The tables whose path (headings above) includes every given heading fragment. */
export function tablesUnder(blocks, ...fragments) {
  return blocks.filter(b => b.type === 'table' &&
    fragments.every(f => b.path.some(p => p.toLowerCase().startsWith(f.toLowerCase()))));
}

/** Text paragraphs directly under a heading (by heading text prefix). */
export function textUnder(blocks, fragment) {
  return blocks.filter(b => b.type === 'text' && b.path.length &&
    b.path[b.path.length - 1].toLowerCase().startsWith(fragment.toLowerCase())).map(b => b.text);
}
