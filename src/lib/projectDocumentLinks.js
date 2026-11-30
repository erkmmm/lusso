// Link records live in staff project notes, not in the customer quote.
export const PROJECT_DOCUMENT_NOTE = 'Project document links';

export function parseProjectDocumentLinks(text) {
  return String(text || '').split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^(?:(.*?)\s*\|\s*)?(https:\/\/\S+)$/i);
    if (!match) return [];
    try {
      const url = new URL(match[2]);
      if (url.protocol !== 'https:' || url.username || url.password) return [];
      return [{ name: match[1] || url.hostname, url: url.href }];
    } catch { return []; }
  });
}

export const isProjectDocumentNote = note => Boolean(note?.jobId && !note.quoteId && !note.deletedAt &&
  String(note.description || '').split(/\r?\n/,1)[0] === PROJECT_DOCUMENT_NOTE);

export function projectDocumentLinks(notes, jobId) {
  const links = new Map();
  for (const note of notes) {
    if (note.jobId !== jobId || !isProjectDocumentNote(note)) continue;
    const body = String(note.description || '').split(/\r?\n/).slice(1);
    for (const link of parseProjectDocumentLinks(body.join('\n'))) {
      if (!links.has(link.url)) links.set(link.url, link);
    }
  }
  return [...links.values()];
}
