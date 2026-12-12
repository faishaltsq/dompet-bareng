import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Image, Platform,
} from 'react-native';
import { showAlert } from '@/lib/appAlert';
import { useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { StatusBar } from 'expo-status-bar';
import { Colors, Shadows, Radius } from '@/constants/theme';
import { triggerDownloadApk } from '@/lib/downloadApp';

export default function LoginScreen() {
  const { signInWithGoogle, signInDevGuest } = useAuth();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setLoading(true);
    const timeout = setTimeout(() => setLoading(false), 15_000);
    try {
      await signInWithGoogle();
    } catch (e: any) {
      showAlert(t('alertLoginFailed'), e?.message || t('alertFailed'));
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  };

  const handleDevLogin = async () => {
    setLoading(true);
    // Tidak await — onAuthStateChange otomatis redirect setelah login sukses
    // Timeout safety 10 detik supaya spinner tidak stuck selamanya
    const timeout = setTimeout(() => setLoading(false), 10_000);
    try {
      await signInDevGuest();
    } catch (_) {
      // error sudah dilog di AuthContext
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      {/* Hero Area — mascot + branding */}
      <View style={s.hero}>
        <View style={s.mascotWrap}>
          <Image
            source={require('@/assets/images/app-mascot-wallet.png')}
            style={s.mascotImg}
            resizeMode="contain"
          />
        </View>
        <Text style={s.title}>{t('loginBrand')}</Text>
        <Text style={s.subtitle}>{t('loginSubtitle')}</Text>
      </View>

      {/* Clay bottom sheet */}
      <View style={s.content}>
        <TouchableOpacity
          style={[s.googleBtn, loading && { opacity: 0.6 }]}
          onPress={handleGoogleLogin}
          disabled={loading}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel="Masuk dengan akun Google"
          accessibilityState={{ disabled: loading }}
        >
          {loading ? (
            <ActivityIndicator color={Colors.primary} size="small" />
          ) : (
            <>
              <Text style={s.googleIcon}>G</Text>
              <Text style={s.googleText}>{t('loginWithGoogle')}</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Download Android APK (Web only) */}
        {Platform.OS === 'web' && (
          <TouchableOpacity
            style={s.downloadApkBtn}
            onPress={() => triggerDownloadApk()}
            activeOpacity={0.85}
          >
            <Ionicons name="logo-android" size={20} color={Colors.income} style={{ marginRight: 8 }} />
            <Text style={s.downloadApkText}>{t('downloadAndroidApp')} (.apk)</Text>
          </TouchableOpacity>
        )}

        <Text style={s.disclaimer}>
          Dengan masuk, kamu menyetujui{' '}
          <Text
            style={s.disclaimerLink}
            onPress={() => WebBrowser.openBrowserAsync('https://dompet-bareng.vercel.app/terms')}
          >
            Ketentuan Layanan
          </Text>
          {' '}dan{' '}
          <Text
            style={s.disclaimerLink}
            onPress={() => WebBrowser.openBrowserAsync('https://dompet-bareng.vercel.app/privacy')}
          >
            Kebijakan Privasi
          </Text>
          .
        </Text>

        {/* Dev bypass: hanya tampil saat development */}
        {__DEV__ && (
          <TouchableOpacity
            style={s.devBtn}
            onPress={handleDevLogin}
            disabled={loading}
          >
            <Text style={s.devBtnText}>🧪 Masuk Mode Dev / Tester</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.primary },

  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 14,
  },
  mascotWrap: {
    width: 180,
    height: 180,
    borderRadius: 56,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.hero,
  },
  mascotImg: { width: 156, height: 156 },
  title: { fontSize: 32, fontWeight: '900', color: '#fff', letterSpacing: -0.5 },
  subtitle: { fontSize: 16, color: 'rgba(255,255,255,0.92)', textAlign: 'center', lineHeight: 24, fontWeight: '600' },

  content: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    paddingHorizontal: 28,
    paddingTop: 36,
    paddingBottom: 48,
    gap: 16,
    ...Shadows.clayFloat,
  },

  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: 22,
    paddingVertical: 17,
    ...Shadows.card,
  },
  googleIcon: { fontSize: 22, fontWeight: '800', color: '#4285F4' },
  googleText: { fontSize: 16, fontWeight: '800', color: Colors.textDark },

  downloadApkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.incomeSoft,
    borderRadius: 22,
    paddingVertical: 15,
    marginTop: 4,
    ...Shadows.cardSm,
  },
  downloadApkText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.income,
  },

  disclaimer: { fontSize: 12, color: Colors.textMuted, textAlign: 'center', lineHeight: 18 },
  disclaimerLink: { color: Colors.primary, fontWeight: '700', textDecorationLine: 'underline' },

  devBtn: {
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    borderRadius: Radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    opacity: 0.7,
  },
  devBtnText: { fontSize: 14, fontWeight: '600', color: Colors.textMuted },
});
