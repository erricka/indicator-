/**
 * Design tokens sampled from the KHCOLO Atten UI design (Attendance_App_UI_1.pdf):
 * a flat near-black header, a light sheet with white cards, royal blue as the
 * primary colour, burnt orange for "On time" / links and red for warnings.
 */
export const colors = {
  ink: '#0E0F13',
  inkRaised: '#1C1D22',

  sheet: '#F3F3F5',
  card: '#FFFFFF',
  field: '#F6F6F8',
  border: '#E8E8EE',

  text: '#101114',
  textMuted: '#6F717B',
  textSubtle: '#A3A6B0',
  textOnDark: '#FFFFFF',
  textOnDarkMuted: '#A7A9B3',

  primary: '#2B45F4',
  primaryPressed: '#1F36D6',
  primarySoft: '#EEF0FF',
  primaryHalo: 'rgba(43, 69, 244, 0.16)',
  primaryFence: 'rgba(43, 69, 244, 0.14)',

  accent: '#BE4211',
  accentSoft: '#FBE9E1',
  notify: '#FD6F13',
  red: '#DC2525',
  redSoft: '#FDE4E4',
  green: '#15803D',
  greenSoft: '#D1F8DF',
  amber: '#B45309',
  amberSoft: '#FEF3C7',

  button: '#0E0F13',
  headerButton: '#1C1D22',
  tabBar: '#15161B',
  tabIdle: '#2A2A32',

  mapLand: '#EFF0F4',
  mapRoad: '#FFFFFF',
  mapPark: '#D4EDD8',
  mapBlock: '#F3E3C2',
} as const;

export const radius = {
  sheet: 32,
  card: 24,
  inner: 18,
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
    shadowColor: '#0E0F13',
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  floating: {
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
} as const;

/** Height reserved at the bottom of scrollable screens for the floating tab bar. */
export const TAB_BAR_SPACE = 112;
