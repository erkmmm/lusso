import {useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {readStartPage} from '../../lib/workflowOverview';
// ─── Appearance ───────────────────────────────────────────────────────────────
// Everything here is this-device-only: it all lands in localStorage via
// ThemeContext and never syncs.
// It used to share a section with push notifications under the name "General",
// which described neither half.
import { Sun, Palette, Sparkles } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import SettingsCard from './SettingsCard';
import { COLOR_OPTIONS, THEME_OPTIONS } from './appearanceOptions';

export default function Appearance() {
  const { theme, setTheme, colorTheme, setColorTheme, animBg, setAnimBg, bgStyle, setBgStyle } = useTheme();

  const {user}=useAuth();
  const [startPage,setStartPage]=useState(()=>readStartPage(user?.id));
  return (<>
    <SettingsCard id="starting-page" icon={Sun} title="Starting page" description="Where Lusso opens on this device for your account." scope="device" save={{kind:'instant'}} bodyClass="p-4">
      <label className="flex flex-wrap items-center gap-3 text-sm text-slate-700">Start the app on
        <select aria-label="App starting page" value={startPage} onChange={event=>{setStartPage(event.target.value);try{localStorage.setItem(`lusso.start-page:${user?.id}`,event.target.value);}catch{/* device preference only */}}} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="dashboard">Dashboard</option><option value="today">Today</option></select>
      </label>
    </SettingsCard>
    {/* Light / dark */}
    <SettingsCard
      id="light-dark"
      icon={Sun}
      title="Light & dark"
      description="Choose how Lusso looks on this device."
      scope="device"
      save={{ kind: 'instant' }}
      bodyClass="p-4"
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {THEME_OPTIONS.map(({ value, label, desc, icon: Icon, color }) => {
          const active = theme === value;
          return (
            <button key={value} onClick={() => setTheme(value)} aria-pressed={active}
              className={`flex flex-col items-center gap-2 p-4 min-h-[44px] rounded-xl border-2 text-center transition-all ${
                active ? 'border-amber-500 bg-amber-50/40' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${active ? 'bg-amber-100' : 'bg-slate-100'}`}>
                <Icon size={20} className={active ? 'text-amber-600' : color} />
              </div>
              <div>
                <p className={`text-sm font-semibold ${active ? 'text-amber-700' : 'text-slate-700'}`}>{label}</p>
                <p className="text-xs text-slate-400 mt-0.5 leading-tight">{desc}</p>
              </div>
              {active && <span className="text-[10px] font-semibold bg-amber-500 text-white px-2 py-0.5 rounded-full">Active</span>}
            </button>
          );
        })}
      </div>
    </SettingsCard>

    {/* Colour theme */}
    <SettingsCard
      id="colour-theme"
      icon={Palette}
      title="Colour theme"
      description="Changes the header gradient and accents across Lusso. All three palettes support light and dark."
      scope="device"
      save={{ kind: 'instant' }}
      bodyClass="p-4"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {COLOR_OPTIONS.map(({ value, label, desc }) => {
          const active = colorTheme === value;
          return (
            <button key={value} onClick={() => setColorTheme(value)} aria-pressed={active}
              className={`flex items-center gap-3 p-4 min-h-[44px] rounded-xl border-2 text-left transition-all ${
                active ? 'border-amber-500 bg-amber-50/40' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <span className="workspace-theme-swatch" data-header-palette={value} aria-hidden="true" />
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${active ? 'text-amber-700' : 'text-slate-700'}`}>{label}</p>
                <p className="text-xs text-slate-400 mt-0.5 leading-tight">{desc}</p>
              </div>
              {active && <span className="ml-auto text-[10px] font-semibold bg-amber-500 text-white px-2 py-0.5 rounded-full">Active</span>}
            </button>
          );
        })}
      </div>
    </SettingsCard>

    {/* Animated background */}
    <SettingsCard
      id="animated-background"
      icon={Sparkles}
      title="Animated background"
      description="A slow, subtle moving gradient behind every page, tinted to your colour theme. Off by default; respects reduced-motion."
      scope="device"
      save={{ kind: 'instant' }}
      bodyClass=""
      actions={
        <button
          role="switch"
          aria-checked={animBg}
          aria-label="Animated background"
          onClick={() => setAnimBg(!animBg)}
          className={`relative flex-shrink-0 w-11 h-6 rounded-full transition-colors before:absolute before:content-[''] before:-inset-x-2 before:-inset-y-2.5 ${animBg ? 'bg-amber-500' : 'bg-slate-300'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${animBg ? 'translate-x-5' : ''}`} />
        </button>
      }
    >
      {animBg && (
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 mb-2">Style</p>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: 'mesh',   label: 'Mesh gradient', desc: 'Soft drifting colour fields.' },
              { value: 'plasma', label: 'Plasma',        desc: 'Fluid, marbled swirl.' },
            ].map(({ value, label, desc }) => {
              const active = bgStyle === value;
              return (
                <button key={value} onClick={() => setBgStyle(value)}
                  className={`p-3 min-h-[44px] rounded-xl border-2 text-left transition-all ${
                    active ? 'border-amber-500 bg-amber-50/40' : 'border-slate-200 hover:border-slate-300'
                  }`}>
                  <p className={`text-sm font-semibold ${active ? 'text-amber-700' : 'text-slate-700'}`}>{label}</p>
                  <p className="text-xs text-slate-400 mt-0.5 leading-tight">{desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </SettingsCard>
  </>);
}
