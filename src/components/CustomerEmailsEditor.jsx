import { Plus, X } from 'lucide-react';

export default function CustomerEmailsEditor({ value, onChange, primaryRef }) {
  // Preserve empty rows while editing; validation and deduplication run on save.
  const additional = value.secondaryEmail ? value.secondaryEmail.split(/[,;\n]/).map(email => email.trim()) : [];
  const changeAdditional = rows => onChange({ secondaryEmail: rows.length ? rows.join('\n') || ' ' : '' });
  const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400';
  return <div className="space-y-2">
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-600">Primary email</span>
      <input ref={primaryRef} type="email" autoComplete="email" value={value.email || ''}
        onChange={event => onChange({ email: event.target.value })} className={input} placeholder="customer@example.com" />
    </label>
    {additional.map((email, index) => <div key={index} className="flex items-end gap-2">
      <label className="block flex-1 space-y-1">
        <span className="text-xs font-medium text-slate-600">Additional email {index + 1}</span>
        <input type="email" value={email} className={input} placeholder="another@example.com"
          onChange={event => changeAdditional(additional.map((item, i) => i === index ? event.target.value : item))} />
      </label>
      <button type="button" aria-label={`Remove additional email ${index + 1}`} onClick={() => changeAdditional(additional.filter((_, i) => i !== index))}
        className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><X size={18} /></button>
    </div>)}
    <button type="button" onClick={() => changeAdditional([...additional, ' '])}
      className="flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline"><Plus size={14} /> Add email</button>
    <p className="text-xs text-slate-500">Additional addresses are copied on quotes, resends and quote follow-ups.</p>
  </div>;
}
