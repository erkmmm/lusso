import WorkspaceList, { ListAvatar } from '../components/WorkspaceList';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import {
  HardHat, Plus, Search, X, Save,
  Trash2, CheckSquare, Square,
} from 'lucide-react';
import { getInstallers, saveInstaller, deleteInstaller, bulkDeleteInstallers, getInstallRequestsByInstaller, INSTALLER_SERVICES, searchMatchAnywhere } from '../store/data';
import Card from '../components/Card';
import EmptyState from '../components/EmptyState';

function Toast({ message, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 3000); return () => clearTimeout(t); }, [onDone]);
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-sm font-medium px-5 py-3 rounded-xl shadow-xl flex items-center gap-2">
      <CheckSquare size={15} className="text-green-400" /> {message}
    </div>
  );
}

function DeleteModal({ count, onConfirm, onCancel }) {
  const isBulk = count > 1;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
            <Trash2 size={18} className="text-red-500" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">
              {isBulk ? `Delete ${count} installers?` : 'Delete this installer?'}
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              {isBulk
                ? `Are you sure you want to delete ${count} installers? This action cannot be undone.`
                : 'Are you sure you want to delete this installer? This action cannot be undone.'}
            </p>
          </div>
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={onCancel}
            className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl transition-colors">
            Cancel
          </button>
          <button onClick={onConfirm}
            className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors">
            {isBulk ? `Delete ${count} Installers` : 'Delete Installer'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Installers() {
  useDataRefresh();
  const navigate  = useNavigate();
  const [search, setSearch]         = useState('');
  const [filter, setFilter]         = useState('active');
  const [showNew, setShowNew]       = useState(false);
  const [installers, setInstallers] = useState(getInstallers);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected]     = useState(new Set());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast]           = useState(null);

  const [newForm, setNewForm] = useState({
    name: '', businessName: '', email: '', phone: '',
    serviceAreas: '', servicesOffered: [], availabilityNotes: '',
    internalNotes: '', isActive: true,
  });

  const refresh = () => setInstallers(getInstallers());

  const filtered = useMemo(() => {
    let list = installers;
    if (filter === 'active')   list = list.filter(i => i.isActive);
    if (filter === 'inactive') list = list.filter(i => !i.isActive);
    if (search) {
      list = list.filter(i => searchMatchAnywhere(
        [i.name, i.businessName, i.email, i.phone, i.serviceAreas], search));
    }
    return list;
  }, [installers, search, filter]);

  const exitSelectMode = () => { setSelectMode(false); setSelected(new Set()); };
  const toggleSelect = (id, e) => {
    e.stopPropagation();
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };
  const allSelected = filtered.length > 0 && filtered.every(i => selected.has(i.id));
  const toggleAll   = () => setSelected(allSelected ? new Set() : new Set(filtered.map(i => i.id)));
  const targetIds   = deleteTarget === 'bulk' ? [...selected] : deleteTarget ? [deleteTarget] : [];
  const handleConfirmDelete = () => {
    const count = targetIds.length;
    bulkDeleteInstallers(targetIds);
    refresh();
    setSelected(new Set()); setDeleteTarget(null); setSelectMode(false);
    setToast(count === 1 ? 'Installer deleted.' : `${count} installers deleted.`);
  };

  const toggleService = (svc) => {
    setNewForm(f => ({
      ...f,
      servicesOffered: f.servicesOffered.includes(svc)
        ? f.servicesOffered.filter(s => s !== svc)
        : [...f.servicesOffered, svc],
    }));
  };

  const handleSave = () => {
    if (!newForm.name.trim() || !newForm.email.trim()) return;
    saveInstaller({ ...newForm, id: uuidv4() });
    setShowNew(false);
    setNewForm({ name:'',businessName:'',email:'',phone:'',serviceAreas:'',servicesOffered:[],availabilityNotes:'',internalNotes:'',isActive:true });
    refresh();
  };

  return (
    <WorkspaceList title="Installers" icon={HardHat} subtitle={filtered.length + (filtered.length === 1 ? ' installer' : ' installers')} width="max-w-5xl"
      actions={<>
          {installers.length > 0 && (
            selectMode ? (
              <>
                <button onClick={toggleAll}
                  className="mail-header-button">
                  {allSelected ? <CheckSquare size={14} aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}
                  {allSelected ? 'Deselect all' : 'Select all'}
                </button>
                <button onClick={exitSelectMode}
                  className="mail-header-button">
                  Cancel
                </button>
              </>
            ) : (
              <button onClick={() => setSelectMode(true)}
                className="mail-header-button">
                Select
              </button>
            )
          )}
          {!selectMode && (
            <button onClick={() => setShowNew(true)}
              className="mail-header-button">
              <Plus size={16} /> Add installer
            </button>
          )}

      </>}>
      {/* Search + filter */}
      <div className="workspace-list-search">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            data-list-search aria-label="Search installers" placeholder="Search by name, business, area…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          {search && <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X size={14} /></button>}
        </div>
        <div className="workspace-list-rail" role="group" aria-label="Installer status">
          {[['all','All'],['active','Active'],['inactive','Inactive']].map(([val,label]) => (
            <button key={val} type="button" onClick={() => setFilter(val)} aria-pressed={filter === val}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk action bar */}
      {selectMode && selected.size > 0 && (
        <div className="flex items-center gap-3 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg">
          <span className="text-sm font-medium flex-1">
            {selected.size} installer{selected.size !== 1 ? 's' : ''} selected
          </span>
          <button onClick={() => setDeleteTarget('bulk')}
            className="flex items-center gap-1.5 bg-red-500 hover:bg-red-400 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
            <Trash2 size={13} /> Delete Selected
          </button>
          <button onClick={() => setSelected(new Set())}
            className="text-slate-400 hover:text-white text-xs px-2 py-1.5 rounded-lg transition-colors">
            Clear
          </button>
        </div>
      )}

      {/* New installer form */}
      {showNew && (
        <Card>
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2"><Plus size={14} /> New Installer</h2>
            <button onClick={() => setShowNew(false)} className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
          </div>
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ['name','Full Name *','text'],
                ['businessName','Business Name','text'],
                ['email','Email Address *','email'],
                ['phone','Phone Number','text'],
                ['serviceAreas','Service Areas','text'],
              ].map(([key, label, type]) => (
                <div key={key}>
                  <label className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
                  <input type={type} value={newForm[key]} onChange={e => setNewForm(f => ({...f, [key]: e.target.value}))}
                    className="w-full border border-slate-200 rounded-lg text-sm px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400" />
                </div>
              ))}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
                <div className="flex gap-2">
                  {[['true','Active'],['false','Inactive']].map(([val, label]) => (
                    <button key={val} onClick={() => setNewForm(f => ({...f, isActive: val === 'true'}))}
                      className={`flex-1 text-sm py-2.5 rounded-lg border transition-colors ${String(newForm.isActive) === val ? 'bg-amber-500 text-white border-amber-500' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-2">Services Offered</label>
              <div className="flex flex-wrap gap-2">
                {INSTALLER_SERVICES.map(svc => (
                  <button key={svc} onClick={() => toggleService(svc)}
                    className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${newForm.servicesOffered.includes(svc) ? 'bg-amber-500 text-white border-amber-500' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                    {svc}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Availability Notes</label>
                <textarea value={newForm.availabilityNotes} onChange={e => setNewForm(f => ({...f, availabilityNotes: e.target.value}))}
                  rows={2} className="w-full border border-slate-200 rounded-lg text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Internal Notes</label>
                <textarea value={newForm.internalNotes} onChange={e => setNewForm(f => ({...f, internalNotes: e.target.value}))}
                  rows={2} className="w-full border border-slate-200 rounded-lg text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none" />
              </div>
            </div>

            <div className="flex gap-2">
              <button onClick={handleSave}
                className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors">
                <Save size={13} /> Save Installer
              </button>
              <button onClick={() => setShowNew(false)}
                className="text-sm text-slate-500 border border-slate-200 px-4 py-2 rounded-lg hover:bg-slate-50">
                Cancel
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Installer grid */}
      {filtered.length === 0 ? (
        <Card><EmptyState icon={HardHat} title="No installers found" description="Add your first installer to get started." /></Card>
      ) : (
        <div className="workspace-list-stack">
          {filtered.map(installer => {
            const jobs     = getInstallRequestsByInstaller(installer.id);
            const accepted = jobs.filter(j => j.status === 'Accepted').length;
            const pending  = jobs.filter(j => j.status === 'Sent').length;
            const isSelected = selected.has(installer.id);
            return (
              <div key={installer.id} className="workspace-list-row" data-selected={selectMode && isSelected}>
                {selectMode && <button type="button" className="workspace-list-select" onClick={e => toggleSelect(installer.id, e)}
                    aria-label={`Select ${installer.name || 'installer'}`} aria-pressed={isSelected}>
                    {isSelected ? <CheckSquare size={17} aria-hidden="true" /> : <Square size={17} aria-hidden="true" />}
                  </button>}
                <button type="button" className="workspace-list-row-main" aria-pressed={selectMode ? isSelected : undefined}
                  onClick={e => selectMode ? toggleSelect(installer.id, e) : navigate(`/installers/${installer.id}`)}>
                  <ListAvatar><HardHat size={16} /></ListAvatar>
                  <span className="min-w-0 flex-1">
                    <span className="workspace-list-title">{installer.name}</span>
                    {[installer.businessName, installer.serviceAreas].some(Boolean) && <span className="workspace-list-meta">
                      {[installer.businessName, installer.serviceAreas].filter(Boolean).join(' · ')}
                    </span>}
                    {[installer.phone, installer.email].some(Boolean) && <span className="workspace-list-meta">
                      {[installer.phone, installer.email].filter(Boolean).join(' · ')}
                    </span>}
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      <span className={installer.isActive ? 'text-emerald-700' : 'text-slate-500'}>{installer.isActive ? 'Active' : 'Inactive'}</span>
                      <span>{jobs.length} jobs · {accepted} accepted{pending > 0 ? ` · ${pending} pending` : ''}</span>
                    </span>
                    {installer.servicesOffered?.length > 0 && <span className="workspace-list-meta mt-1">
                      {installer.servicesOffered.slice(0, 3).join(' · ')}{installer.servicesOffered.length > 3 ? ` · +${installer.servicesOffered.length - 3} more` : ''}
                    </span>}
                  </span>
                </button>
                {selectMode && <div className="workspace-list-side">
                  <button type="button" onClick={() => setDeleteTarget(installer.id)} aria-label={`Delete ${installer.name}`} className="text-red-600">
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>}
              </div>
            );
          })}
        </div>
      )}

      {deleteTarget && (
        <DeleteModal count={targetIds.length} onConfirm={handleConfirmDelete} onCancel={() => setDeleteTarget(null)} />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </WorkspaceList>
  );
}
