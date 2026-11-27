import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { normalizeColorTheme } from '../lib/appearanceThemes';

const ThemeContext = createContext({});

const STORAGE_KEY = 'lusso_theme';
const COLOR_KEY = 'lusso_color_theme';
const ANIM_BG_KEY = 'lusso_anim_bg';
const ANIM_BG_STYLE_KEY = 'lusso_anim_bg_style'; // 'mesh' | 'plasma'

const LEGACY_AND_CURRENT_CLASSES = ['lusso', 'taupe', 'green', 'apex', 'cyberpunk', 'matrix', 'mono', 'neon-magenta', 'twitter', 'glass', 'glass-light'];

function initialColorTheme() {
  return normalizeColorTheme(localStorage.getItem(COLOR_KEY));
}

function applyColorClass(colorTheme) {
  const root = document.documentElement;
  root.classList.remove(...LEGACY_AND_CURRENT_CLASSES.map(c => `theme-${c}`));
  root.classList.add(`theme-${colorTheme}`);
}

// Schedule: dark 7 pm → 7 am
const DARK_FROM = 19;
const DARK_TO   = 7;

function scheduleIsDark() {
  const h = new Date().getHours();
  return h >= DARK_FROM || h < DARK_TO;
}

function systemIsDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolve(theme) {
  if (theme === 'dark')     return 'dark';
  if (theme === 'light')    return 'light';
  if (theme === 'system')   return systemIsDark()   ? 'dark' : 'light';
  if (theme === 'schedule') return scheduleIsDark() ? 'dark' : 'light';
  return 'light';
}

function applyClass(theme) {
  document.documentElement.classList.toggle('dark', resolve(theme) === 'dark');
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(
    () => localStorage.getItem(STORAGE_KEY) || 'light'
  );

  const [colorTheme, setColorThemeState] = useState(initialColorTheme);

  const [animBg, setAnimBgState] = useState(
    () => localStorage.getItem(ANIM_BG_KEY) === '1'
  );

  const [bgStyle, setBgStyleState] = useState(
    () => localStorage.getItem(ANIM_BG_STYLE_KEY) || 'mesh'
  );

  const setBgStyle = useCallback((s) => {
    setBgStyleState(s);
    localStorage.setItem(ANIM_BG_STYLE_KEY, s);
  }, []);

  const setTheme = useCallback((t) => {
    setThemeState(t);
    localStorage.setItem(STORAGE_KEY, t);
  }, []);

  const setColorTheme = useCallback((choice) => {
    setColorThemeState(normalizeColorTheme(choice));
  }, []);

  const setAnimBg = useCallback((on) => {
    setAnimBgState(on);
    localStorage.setItem(ANIM_BG_KEY, on ? '1' : '0');
    document.documentElement.classList.toggle('anim-bg', on);
  }, []);

  useEffect(() => { applyClass(theme); }, [theme]);

  useEffect(() => {
    applyColorClass(colorTheme);
    try { localStorage.setItem(COLOR_KEY, colorTheme); } catch { /* stays active until reload */ }
  }, [colorTheme]);

  // Apply the animated-background flag class on mount + change
  useEffect(() => { document.documentElement.classList.toggle('anim-bg', animBg); }, [animBg]);

  // System: react to OS preference changes in real time
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyClass('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  // Schedule: re-check every minute
  useEffect(() => {
    if (theme !== 'schedule') return;
    const id = setInterval(() => applyClass('schedule'), 60_000);
    return () => clearInterval(id);
  }, [theme]);

  // Re-apply when tab becomes visible again (catches OS changes while backgrounded)
  useEffect(() => {
    if (theme !== 'system' && theme !== 'schedule') return;
    const handler = () => { if (!document.hidden) applyClass(theme); };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{
      theme, setTheme, resolved: resolve(theme),
      colorTheme, setColorTheme, animBg, setAnimBg, bgStyle, setBgStyle,
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
