import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Tabs } from 'expo-router';
import { Colors, Radius, Shadows } from '@/constants/theme';
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

/**
 * Floating clay dock for the mobile tab bar. Rendered absolutely over the scenes, so tab
 * screens keep ~84dp + safe-area bottom padding. Hidden while the keyboard is open so it
 * never rides on top of the IME (web with resizes-content) or covers a focused field.
 */
export default function ClayTabBar({ state, descriptors, navigation, insets }: TabBarProps) {
  const keyboard = useKeyboardFrame();
  if (keyboard.visible) return null;

  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: Math.max(insets.bottom, 12) }]}>
      <View style={s.dock} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          if ((options as { href?: unknown }).href === null) return null;
          const focused = state.index === index;
          const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
          const color = focused ? Colors.textOnPrimary : Colors.textMuted;

          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };
          const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              onPress={onPress}
              onLongPress={onLongPress}
              style={({ pressed }) => [s.tab, focused && s.tabActive, pressed && !focused && s.tabPressed]}
            >
              {options.tabBarIcon?.({ focused, color, size: 22 })}
              <Text style={[s.label, { color }]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 68,
    borderRadius: 34,
    paddingHorizontal: 8,
    gap: 6,
    backgroundColor: Colors.surface,
    ...Shadows.header,
  },
  tab: {
    flex: 1,
    height: 52,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  tabActive: {
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  tabPressed: {
    backgroundColor: Colors.primarySoft,
  },
  label: {
    fontSize: 11,
    fontWeight: '800',
  },
});
