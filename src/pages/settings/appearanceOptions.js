// ─── Appearance option lists ──────────────────────────────────────────────────
// The theme and colour choices, in their own module so Appearance.jsx only
// exports a component (fast refresh stops working on a mixed file).
import { Sun, Moon, Monitor, Clock } from 'lucide-react';

export const COLOR_OPTIONS = [
  { value: 'lusso', label: 'Lusso', desc: 'Warm bronze and ink.' },
  { value: 'green', label: 'Green', desc: 'Forest green and cream.' },
  { value: 'twitter', label: 'Twitter', desc: 'Blue and cool neutrals.' },
];

export const THEME_OPTIONS = [
  {
    value: 'light',
    label: 'Light',
    desc: 'Always use light mode.',
    icon: Sun,
    color: 'text-amber-500',
  },
  {
    value: 'dark',
    label: 'Dark',
    desc: 'Always use dark mode.',
    icon: Moon,
    color: 'text-slate-400',
  },
  {
    value: 'system',
    label: 'System',
    desc: "Follows your device's appearance setting.",
    icon: Monitor,
    color: 'text-blue-500',
  },
  {
    value: 'schedule',
    label: 'Schedule',
    desc: 'Dark from 7 pm to 7 am, light the rest of the day.',
    icon: Clock,
    color: 'text-teal-500',
  },
];
