/**
 * Design Tokens — DompetBareng (Claymorphism, palette sampled from the otter mascot)
 *
 * Surfaces are soft clay: a warm cream canvas, raised cards with an inner top
 * highlight and inner bottom shade, and pressed-in wells for inputs. Shadows use the
 * CSS `boxShadow` on web/iOS and native elevation on Android (see ClayShadowsAndroid);
 * a token never carries both, so Android never draws a second shadow.
 */
export const Colors = {
  // Brand — sampled from the otter artwork
  primary: '#9F502C', // karamel (mascot #A9552F nudged darker for AA): buttons & active states
  primaryDark: '#6B2A1A', // chestnut outline: strong text & icons on light surfaces
  primaryLight: '#E2A06B', // otter fur: highlights & focus rings
  primaryMuted: '#EFC6A4',
  primarySoft: '#FBE0CB', // peach tint: icon blobs & selected fills
  primaryGradientStart: '#C26A3C',
  primaryGradientEnd: '#9F502C',

  // Surfaces
  background: '#FCEEE0', // krem perut canvas
  surface: '#FFF9F3', // raised clay surface
  card: '#FFF9F3',
  cardAlt: '#F7E4D2', // pressed-in wells: inputs, segment tracks
  surfaceInset: '#F7E4D2',

  // Text
  textDark: '#3F1D12',
  textSecondary: '#7A5544',
  textMuted: '#7E5F4D',
  textLight: '#FFFFFF',
  textOnPrimary: '#FFFFFF',

  // Money: text-safe (AA) on canvas, surfaces and their own soft tint; bright fills come from the mascot props
  income: '#2A7641',
  incomeSoft: '#E3F3E1',
  incomeBright: '#6CC274', // money bag
  expense: '#B34233',
  expenseSoft: '#FCE4DF',
  expenseBright: '#F4A9A0', // blushing cheeks
  savings: '#E8A20C', // gold coin (fills & icons)
  savingsSoft: '#FFF0C9',
  savingsText: '#8C5D00',
  savings2: '#5B8DBF',
  savings2Soft: '#E6EFF8',

  // Accents
  accentBlue: '#426B94',
  accentBlueSoft: '#E6EFF8',
  accentTeal: '#27736B',
  accentTealSoft: '#E1F3F0',
  accentPurple: '#6E4FA3',
  accentPurpleSoft: '#EDE3F7',
  accentOrange: '#D9772B',
  accentOrangeSoft: '#FFEBD8',

  // Lines & loading
  border: '#F0DCC8',
  borderDark: '#DDBFA3',
  borderLight: '#F8EBDD',
  skeletonBase: '#F3DFCB',
  skeletonHighlight: '#FDF4EA',

  // Desktop sidebar (chestnut clay)
  sidebarBg: '#4A2214',
  sidebarDark: '#36180D',
  sidebarBorder: 'rgba(255,255,255,0.08)',
  sidebarActive: '#9F502C',
  warning: '#D9772B',
  warningText: '#A3480C',
  warningSoft: '#FFEBD8',

  // Backward compatibility aliases
  forestGreen: '#9F502C',
  forestGreenDark: '#3F1D12',
  mintGreen: '#2A7641',
  mintSoft: '#E3F3E1',
  coralExpense: '#B34233',
  coralSoft: '#FCE4DF',
  cardCanvas: '#F7E4D2',
  goldWarning: '#E8A20C',
  goldSoft: '#FFF0C9',
};

export const Motion = {
  duration: {
    instant: 100,
    fast: 150,
    normal: 220,
    slow: 320,
    emphasis: 450,
  },
  stagger: {
    short: 35,
    normal: 55,
  },
  scale: {
    pressed: 0.97,
    selected: 1.025,
  },
  spring: {
    snappy: { damping: 18, stiffness: 280 },
    responsive: { damping: 15, stiffness: 220 },
    gentle: { damping: 20, stiffness: 140 },
    bounce: { damping: 10, stiffness: 200 },
  },
};

/** Clay shadow recipes: outer drop shadow + inner top highlight + inner bottom shade. */
const CLAY = {
  raised:
    '0px 10px 24px rgba(122, 63, 32, 0.14), 0px 2px 5px rgba(122, 63, 32, 0.07), inset 0px -5px 10px rgba(214, 150, 105, 0.2), inset 0px 4px 8px rgba(255, 255, 255, 0.95)',
  raisedSm:
    '0px 6px 14px rgba(122, 63, 32, 0.12), inset 0px -3px 6px rgba(214, 150, 105, 0.18), inset 0px 3px 5px rgba(255, 255, 255, 0.95)',
  inset: 'inset 3px 4px 8px rgba(160, 96, 60, 0.16), inset -3px -3px 7px rgba(255, 255, 255, 0.9)',
  button:
    '0px 8px 16px rgba(140, 62, 28, 0.3), inset 0px -4px 0px rgba(92, 38, 16, 0.25), inset 0px 3px 6px rgba(255, 214, 180, 0.5)',
  buttonAny:
    '0px 8px 16px rgba(63, 29, 18, 0.24), inset 0px -4px 0px rgba(0, 0, 0, 0.16), inset 0px 3px 6px rgba(255, 255, 255, 0.35)',
  buttonDanger:
    '0px 8px 16px rgba(160, 50, 35, 0.3), inset 0px -4px 0px rgba(110, 30, 20, 0.28), inset 0px 3px 6px rgba(255, 210, 200, 0.45)',
  hero:
    '0px 16px 30px rgba(140, 62, 28, 0.3), inset 0px -8px 16px rgba(92, 38, 16, 0.28), inset 0px 6px 12px rgba(255, 214, 180, 0.45)',
  dock:
    '0px 14px 30px rgba(110, 55, 25, 0.22), inset 0px -4px 8px rgba(214, 150, 105, 0.18), inset 0px 4px 8px rgba(255, 255, 255, 0.95)',
  sheet: '0px -10px 30px rgba(110, 55, 25, 0.2), inset 0px 4px 8px rgba(255, 255, 255, 0.95)',
};

type ShadowName =
  | 'card' | 'cardSm' | 'clayCard' | 'inset' | 'clayButton' | 'clayAny' | 'clayDanger'
  | 'hero' | 'float' | 'clayFloat' | 'header' | 'blob' | 'none';
// Narrow on purpose: TextInput styles only accept the string form of boxShadow.
export type ShadowToken = { boxShadow?: string; elevation?: number; shadowColor?: string };

/** Web & iOS: full CSS clay (multi-layer outer shadow + inset highlight and shade). */
export const ClayShadowsCss: Record<ShadowName, ShadowToken> = {
  /** Raised clay card. */
  card: { boxShadow: CLAY.raised },
  /** Smaller raised clay (chips, pills, mini cards, icon buttons). */
  cardSm: { boxShadow: CLAY.raisedSm },
  clayCard: { boxShadow: CLAY.raised },
  /** Pressed-in well for inputs, search fields and segment tracks. */
  inset: { boxShadow: CLAY.inset },
  /** Puffy primary (karamel) button. */
  clayButton: { boxShadow: CLAY.button },
  /** Puffy button for any saturated fill (income green, expense coral, chestnut). */
  clayAny: { boxShadow: CLAY.buttonAny },
  /** Puffy coral (destructive / expense) button. */
  clayDanger: { boxShadow: CLAY.buttonDanger },
  /** Karamel hero card. */
  hero: { boxShadow: CLAY.hero },
  /** Primary call-to-action buttons. */
  float: { boxShadow: CLAY.button },
  /** Bottom sheets. */
  clayFloat: { boxShadow: CLAY.sheet },
  /** Floating dock / detail cards. */
  header: { boxShadow: CLAY.dock },
  /** Inner highlight for pastel icon blobs sitting on a clay card. */
  blob: { boxShadow: 'inset 0px -3px 5px rgba(0, 0, 0, 0.06), inset 0px 3px 4px rgba(255, 255, 255, 0.8)' },
  none: { boxShadow: 'none' },
};

const WARM_SHADOW = '#7A3F20';
const KARAMEL_SHADOW = '#8C3E1C';

/**
 * Android: React Native draws every boxShadow layer as its own BlurMaskFilter pass behind
 * an anti-aliased clipPath/clipOutPath, and HWUI replays those passes on every frame of a
 * scroll or animation. A screenful of clay rows (4 layers per card + 2 per icon blob)
 * pushes Android below 60fps, so Android uses native elevation instead: HWUI tessellates
 * it once per outline and caches it, and shadowColor (API 28+) keeps it warm. Inset layers
 * are dropped; wells read through the surfaceInset colour alone.
 */
export const ClayShadowsAndroid: Record<ShadowName, ShadowToken> = {
  card: { elevation: 3, shadowColor: WARM_SHADOW },
  cardSm: { elevation: 2, shadowColor: WARM_SHADOW },
  clayCard: { elevation: 3, shadowColor: WARM_SHADOW },
  inset: {},
  clayButton: { elevation: 4, shadowColor: KARAMEL_SHADOW },
  clayAny: { elevation: 4, shadowColor: '#3F1D12' },
  clayDanger: { elevation: 4, shadowColor: '#A0322A' },
  hero: { elevation: 8, shadowColor: KARAMEL_SHADOW },
  float: { elevation: 4, shadowColor: KARAMEL_SHADOW },
  clayFloat: { elevation: 16, shadowColor: WARM_SHADOW },
  header: { elevation: 10, shadowColor: WARM_SHADOW },
  blob: {},
  none: { elevation: 0 },
};

// babel-preset-expo inlines process.env.EXPO_OS ('android' | 'ios' | 'web') at bundle time,
// so the unused set is dropped and no react-native import is needed here.
export const Shadows = process.env.EXPO_OS === 'android' ? ClayShadowsAndroid : ClayShadowsCss;

export const Radius = {
  xs: 8,
  sm: 12,
  md: 18,
  lg: 24,
  xl: 32,
  full: 9999,
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

/**
 * Spread into the outer style of a popup or full-page form. It stays full width on a phone and
 * stops at the cap, centred, on a wide window (web, tablet), where stretching across the whole
 * screen made text and fields hard to read. Every cap is wider than a portrait phone, so phones
 * look the same.
 */
export const CompactWidth = {
  /** Calendar sheets. A day cell is a seventh of the sheet wide and almost as tall, so a wider sheet pushes weeks out of view. */
  calendar: { width: '100%', maxWidth: 460, alignSelf: 'center' },
  /** Every other bottom sheet and dialog. */
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  /** Full-page forms, such as Tambah transaksi and Target baru. */
  form: { width: '100%', maxWidth: 560, alignSelf: 'center' },
} as const;
