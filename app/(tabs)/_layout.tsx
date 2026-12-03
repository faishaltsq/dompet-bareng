import { Tabs } from 'expo-router';
import { View, ColorValue, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/theme';
import { useLanguage } from '@/context/LanguageContext';
import DesktopSidebar from '@/components/DesktopSidebar';
import ClayTabBar from '@/components/ClayTabBar';

function TabIcon({
  name,
  nameFocused,
  color,
  active,
}: {
  name: keyof typeof Ionicons.glyphMap;
  nameFocused: keyof typeof Ionicons.glyphMap;
  color: ColorValue;
  active: boolean;
}) {
  return (
    <View style={styles.tabIconWrap}>
      <Ionicons name={active ? nameFocused : name} size={21} color={color} />
    </View>
  );
}

export default function TabLayout() {
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;

  const tabsContent = (
    <Tabs
      tabBar={props => (isLargeScreen ? null : <ClayTabBar {...props} />)}
      screenOptions={{
        tabBarActiveTintColor: Colors.textOnPrimary,
        tabBarInactiveTintColor: Colors.textMuted,
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabHome'),
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="home-outline" nameFocused="home" color={color} active={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="statistics"
        options={{
          title: t('tabStats'),
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="bar-chart-outline" nameFocused="bar-chart" color={color} active={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: t('tabGoals'),
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="flag-outline" nameFocused="flag" color={color} active={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="two"
        options={{
          title: t('tabSettings'),
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="settings-outline" nameFocused="settings" color={color} active={focused} />
          ),
        }}
      />
      {/* Tab AI dihapus — diganti floating MascotOverlay di _layout.tsx */}
    </Tabs>
  );

  if (isLargeScreen) {
    return (
      <View style={styles.desktopRoot}>
        <DesktopSidebar />
        <View style={styles.desktopMainContent}>
          {tabsContent}
        </View>
      </View>
    );
  }

  return tabsContent;
}

const styles = StyleSheet.create({
  desktopRoot: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.background,
    height: '100%',
  },
  desktopMainContent: {
    flex: 1,
    height: '100%',
  },
  tabIconWrap: {
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
