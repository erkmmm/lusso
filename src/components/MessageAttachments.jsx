import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

function Attachment({ file }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    if (!file.path || file.error) return;
    // Refresh on retry or expiry. Signed links never go into the message row.
    async function load() {
      const result = await supabase.storage.from('communication-attachments').createSignedUrl(file.path, 3600);
      if (active) { setUrl(result.data?.signedUrl || null); setError(result.error ? 'Photo could not be loaded.' : null); }
    }
    load().catch(() => { if (active) setError('Photo could not be loaded.'); });
    const timer = setInterval(() => load().catch(() => {}), 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [file.path, file.error, attempt]);
  const issue = file.error || error;
  const preview = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.content_type);
  return <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-800">
    {issue ? <div className="text-xs p-1"><p className="break-words">{file.filename}: {issue}</p>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="block underline mt-1">Open original file</a>}
      {!file.error && <button type="button" className="underline mt-1" onClick={() => { setError(null); setAttempt(n => n + 1); }}>Try again</button>}
    </div> : !url ? <p className="text-xs p-2">Loading {file.filename}…</p> :
      <a href={url} target="_blank" rel="noopener noreferrer" className="block" aria-label={`Open ${file.filename}`}>
        {preview && <img src={url} alt={file.filename} loading="lazy" className="max-h-64 w-full object-contain rounded-lg" onError={() => setError('Photo preview could not be loaded.')} />}
        <span className="block text-xs underline break-words mt-1">{preview ? 'Open photo' : 'Open file'} · {file.filename}</span>
      </a>}
  </div>;
}

export default function MessageAttachments({ attachments }) {
  if (!Array.isArray(attachments) || !attachments.length) return null;
  return <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label="Message attachments">
    {attachments.map((file, i) => <Attachment key={file.path || `${file.filename}-${i}`} file={file} />)}
  </div>;
}
