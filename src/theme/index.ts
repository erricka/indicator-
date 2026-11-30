/**
 * Design tokens taken from the "Smart Attendance App Design" shot: a near-black
 * header fading to navy, a light sheet with white cards, indigo as the primary
 * accent and orange/red status badges.
 */
export const colors = {
  ink: '#0B0B10',
  inkRaised: '#1A1A22',
  navy: '#1B1E45',

  sheet: '#F2F2F6',
  card: '#FFFFFF',
  field: '#F5F5F8',
  border: '#E7E7EE',

  text: '#111116',
  textMuted: '#8A8A99',
  textSubtle: '#B4B4C0',
  textOnDark: '#FFFFFF',
  textOnDarkMuted: '#A6A7B8',

  primary: '#5A5FE0',
  primaryDeep: '#3238C6',
  primarySoft: '#E6E7FB',
  primaryHalo: 'rgba(90, 95, 224, 0.18)',

  orange: '#F26B1D',
  orangeSoft: '#FDEBDF',
  red: '#EC3A2E',
  redSoft: '#FDE4E2',
  green: '#14996A',
  greenSoft: '#DCF3EA',

  button: '#0B0B10',
  overlayButton: 'rgba(255, 255, 255, 0.08)',
  tabBar: 'rgba(24, 24, 32, 0.94)',
  tabIdle: 'rgba(255, 255, 255, 0.10)',

  mapLand: '#EDEDF0',
  mapRoad: '#FFFFFF',
  mapPark: '#CFEBC9',
  mapBlock: '#F1E7D5',
} as const;

export const radius = {
  sheet: 32,
  card: 22,
  inner: 16,
  pill: 999,
} as const;

export const font = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  extrabold: 'Manrope_800ExtraBold',
} as const;

export type FontWeight = keyof typeof font;

export const shadow = {
  card: {
    shadowColor: '#1B1E45',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  floating: {
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
} as const;

/** Height reserved at the bottom of scrollable screens for the floating tab bar. */
export const TAB_BAR_SPACE = 104;
