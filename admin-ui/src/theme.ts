import type { ThemeConfig } from 'antd';

/**
 * Visual identity of the panel (redesign 2026-11-18): a calm, neutral workspace —
 * white surfaces on a slate canvas, hairline borders instead of heavy shadows,
 * Inter for text and figures, and one indigo accent for actions and the current
 * place. The brand mark carries the identity; colour never carries data except
 * on chart marks (VIZ) and status badges (STATUS, always with icon + label).
 * The same values are CSS variables in styles.css.
 */

export const BRAND = {
  primary: '#4f46e5',
  primaryHover: '#4338ca',
  primarySoft: '#eef2ff',
  accent: '#f59e0b',
  page: '#f6f7f9',
  surface: '#ffffff',
  ink: '#0f172a',
  inkSecondary: '#475569',
  inkMuted: '#64748b',
  border: '#e2e8f0',
  hairline: '#edf0f4',
} as const;

/**
 * Chart colours: slots 1–3 of the dataviz reference palette, validated on the
 * white card surface (adjacent CVD ΔE ≥ 9.2, normal-vision ΔE ≥ 27.6). Aqua is
 * below 3:1 on white, so every chart using it ships a legend, a direct label and
 * a table view (relief rule).
 */
export const VIZ = {
  digits: '#2a78d6',
  kubera: '#eb6834',
  winnings: '#1baf7a',
  grid: '#eef1f5',
  axis: '#cbd5e1',
} as const;

/** Reserved status colours (never used for a series); always shown with an icon and a label. */
export const STATUS = {
  good: '#0ca30c',
  warning: '#fab219',
  serious: '#ec835a',
  critical: '#d03b3b',
  neutral: '#64748b',
} as const;

const FONT =
  '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif';

export const theme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.primary,
    colorInfo: BRAND.primary,
    colorLink: BRAND.primary,
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    colorBgLayout: BRAND.page,
    colorText: BRAND.ink,
    colorTextSecondary: BRAND.inkSecondary,
    colorTextTertiary: BRAND.inkMuted,
    colorTextDescription: BRAND.inkMuted,
    colorBorder: BRAND.border,
    colorBorderSecondary: BRAND.hairline,
    colorFillSecondary: '#f1f5f9',
    colorFillTertiary: '#f8fafc',
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 6,
    fontFamily: FONT,
    fontSize: 14,
    controlHeight: 36,
    lineWidthFocus: 3,
    boxShadow: '0 12px 32px -12px rgba(15, 23, 42, 0.18), 0 2px 6px -2px rgba(15, 23, 42, 0.06)',
    boxShadowSecondary: '0 12px 32px -12px rgba(15, 23, 42, 0.18), 0 2px 6px -2px rgba(15, 23, 42, 0.06)',
  },
  components: {
    Layout: { bodyBg: BRAND.page, headerBg: BRAND.surface, siderBg: BRAND.surface },
    Button: {
      fontWeight: 500,
      primaryShadow: 'none',
      defaultShadow: 'none',
      dangerShadow: 'none',
      defaultBorderColor: BRAND.border,
    },
    Card: { headerFontSize: 14, headerHeight: 52, paddingLG: 20 },
    Table: {
      headerBg: '#f8fafc',
      headerColor: BRAND.inkMuted,
      headerSplitColor: 'transparent',
      rowHoverBg: '#f8fafc',
      borderColor: BRAND.hairline,
      // owner 2026-12-08: lower rows so more of each table fits on screen
      cellPaddingBlock: 10,
      cellPaddingBlockMD: 8,
      cellPaddingBlockSM: 6,
    },
    Segmented: { itemSelectedBg: BRAND.surface, trackBg: '#f1f5f9', itemColor: BRAND.inkSecondary },
    Tabs: { itemColor: BRAND.inkSecondary, inkBarColor: BRAND.primary, titleFontSize: 14 },
    Tag: { defaultBg: '#f1f5f9', defaultColor: BRAND.inkSecondary },
    Menu: { itemBorderRadius: 6, itemHeight: 36 },
    Drawer: { paddingLG: 24 },
    Modal: { titleFontSize: 16 },
    Descriptions: { labelBg: '#f8fafc', titleMarginBottom: 12 },
    Input: { activeShadow: '0 0 0 3px rgba(79, 70, 229, 0.12)' },
    Select: { optionSelectedBg: BRAND.primarySoft },
    Alert: { withDescriptionPadding: '14px 16px' },
  },
};
