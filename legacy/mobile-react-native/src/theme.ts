// Design tokens. One place for colour, spacing and type so every screen
// looks like it belongs to the same app.

export const colors = {
  primary: '#0B6E4F',
  primaryDark: '#08533B',
  primarySoft: '#E3F2EC',
  ink: '#0F1B2D',
  inkSoft: '#3D4A5C',
  muted: '#7A8699',
  border: '#E3E7ED',
  surface: '#FFFFFF',
  background: '#F4F6F8',
  danger: '#D93636',
  dangerSoft: '#FDECEC',
  warning: '#D97706',
  warningSoft: '#FEF3E2',
  success: '#16A34A',
  successSoft: '#E8F7EE',
  info: '#2F5BEA',
  infoSoft: '#E9EEFE',
  // payment method accents
  cash: '#16A34A',
  momo: '#2F5BEA',
  credit: '#D97706',
  white: '#FFFFFF',
  overlay: 'rgba(15, 27, 45, 0.55)',
};

// Poppins font files, loaded in App.tsx.
export const fonts = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extrabold: 'Poppins_800ExtraBold',
} as const;

export function fontFor(weight?: string | number): string {
  switch (String(weight ?? '400')) {
    case '500':
    case 'medium':
      return fonts.medium;
    case '600':
    case 'semibold':
      return fonts.semibold;
    case '700':
    case 'bold':
      return fonts.bold;
    case '800':
    case '900':
    case 'heavy':
    case 'black':
      return fonts.extrabold;
    default:
      return fonts.regular;
  }
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
};

export const type = {
  display: { fontSize: 30, fontWeight: '800' as const, color: colors.ink, letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '700' as const, color: colors.ink, letterSpacing: -0.3 },
  heading: { fontSize: 17, fontWeight: '700' as const, color: colors.ink },
  body: { fontSize: 15, fontWeight: '400' as const, color: colors.ink },
  bodyStrong: { fontSize: 15, fontWeight: '600' as const, color: colors.ink },
  caption: { fontSize: 13, fontWeight: '500' as const, color: colors.muted },
  label: { fontSize: 12, fontWeight: '700' as const, color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' as const },
};

export const shadow = {
  card: {
    shadowColor: '#0F1B2D',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  raised: {
    shadowColor: '#0F1B2D',
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
};

export const paymentMeta = {
  // Labels come from the translations: t(`payment.${method}`)
  cash: { color: colors.cash, soft: colors.successSoft, icon: 'cash-outline' },
  momo: { color: colors.momo, soft: colors.infoSoft, icon: 'phone-portrait-outline' },
  credit: { color: colors.credit, soft: colors.warningSoft, icon: 'time-outline' },
} as const;
