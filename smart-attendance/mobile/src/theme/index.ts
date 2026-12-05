/**
 * Design tokens from the “Employee Attendance Tracker” design: a soft blue-grey
 * canvas, white cards with hairline borders, a strong blue for the clock button,
 * orange for the next shift and red for breaks / warnings. Typeface: Poppins.
 */
export const colors = {
  canvas: '#F5F7FB',
  card: '#FFFFFF',
  field: '#F5F7FB',
  border: '#E5E9F2',
  borderStrong: '#D6DCE8',

  text: '#1A1F33',
  textMuted: '#767D93',
  textSubtle: '#A8AEBF',
  textOnDark: '#FFFFFF',

  primary: '#2463EB',
  primaryPressed: '#1C51C7',
  primarySoft: '#EAF1FF',
  primaryHalo: 'rgba(36, 99, 235, 0.10)',
  primaryFence: 'rgba(36, 99, 235, 0.14)',

  orange: '#F7931E',
  orangeSoft: '#FFF3E4',
  red: '#EF4444',
  redSoft: '#FEECEC',
  green: '#16A34A',
  greenSoft: '#E7F7EE',
  amber: '#D97706',
  amberSoft: '#FEF5E3',
  purple: '#7C3AED',
  purpleSoft: '#F1EBFF',

  ink: '#0F1324',
  overlay: 'rgba(15, 19, 36, 0.45)',

  mapLand: '#EEF1F6',
  mapRoad: '#FFFFFF',
  mapPark: '#DDEFE1',
  mapBlock: '#E7EAF1',
} as const;

export const radius = {
  sheet: 28,
  card: 16,
  inner: 12,
  pill: 999,
} as const;

export const font = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extrabold: 'Poppins_700Bold',
} as const;

/** Khmer text uses Kantumruy Pro: Poppins has no Khmer letters. */
export const fontKm = {
  regular: 'KantumruyPro_400Regular',
  medium: 'KantumruyPro_500Medium',
  semibold: 'KantumruyPro_600SemiBold',
  bold: 'KantumruyPro_700Bold',
  extrabold: 'KantumruyPro_700Bold',
} as const;

export type FontWeight = keyof typeof font;

export const shadow = {
  card: {
    shadowColor: '#1A1F33',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  raised: {
    shadowColor: '#1A1F33',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
} as const;

export const TAB_BAR_HEIGHT = 72;
