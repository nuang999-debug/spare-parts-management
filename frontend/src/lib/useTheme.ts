import { useEffect, useState } from "react";

/** Each id has a matching `:root[data-theme="<id>"]` block in themes.css; the first is the default. */
export const THEMES = [
  { id: "navy", label: "กรมท่า", labelEn: "Navy" },
  { id: "royal", label: "น้ำเงินรอยัล", labelEn: "Royal blue" },
  { id: "sky", label: "ฟ้าสดใส", labelEn: "Bright sky" },
  { id: "teal", label: "เขียวหัวเป็ด", labelEn: "Teal" },
  { id: "mint", label: "มินต์", labelEn: "Mint" },
  { id: "slate", label: "เทาสเลต (มืด)", labelEn: "Slate (dark)" },
  { id: "neon", label: "ไซแอนมิดไนต์ (มืด)", labelEn: "Midnight cyan (dark)" },
  { id: "ember", label: "ส้มมิดไนต์ (มืด)", labelEn: "Midnight orange (dark)" },
] as const;

export type Theme = (typeof THEMES)[number]["id"];

const DEFAULT_THEME: Theme = THEMES[0].id;

const STORAGE_KEY = "spareparts_theme";

function isTheme(v: string | null): v is Theme {
  return THEMES.some((t) => t.id === v);
}

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isTheme(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // storage blocked (private window etc.): the theme still applies for this visit
    }
  }, [theme]);

  return [theme, setTheme];
}
