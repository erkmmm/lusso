export const EVENT_TYPES = [
  { value: 'install',       label: 'Install',       icon: '🔧', dot: 'bg-blue-500',    pill: 'bg-blue-100 text-blue-700',      border: 'border-blue-400'    },
  { value: 'consult',       label: 'Consult',       icon: '💬', dot: 'bg-purple-500',  pill: 'bg-purple-100 text-purple-700',  border: 'border-purple-400'  },
  { value: 'measure',       label: 'Measure',       icon: '📐', dot: 'bg-teal-500',    pill: 'bg-teal-100 text-teal-700',      border: 'border-teal-400'    },
  { value: 'check_measure', label: 'Check Measure', icon: '✅', dot: 'bg-indigo-500',  pill: 'bg-indigo-100 text-indigo-700',  border: 'border-indigo-400'  },
  { value: 'service',       label: 'Service',       icon: '⚙️', dot: 'bg-orange-500',  pill: 'bg-orange-100 text-orange-700',  border: 'border-orange-400'  },
  { value: 'other',         label: 'Other',         icon: '📅', dot: 'bg-slate-400',   pill: 'bg-slate-100 text-slate-600',    border: 'border-slate-300'   },
];

export const EVENT_TYPE_MAP = Object.fromEntries(EVENT_TYPES.map(t => [t.value, t]));
