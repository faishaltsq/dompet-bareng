import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  StyleSheet,
  TouchableOpacity,
  Animated,
  PanResponder,
  StyleProp,
  ViewStyle,
  Keyboard,
  BackHandler,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, CompactWidth, Shadows, Radius } from '@/constants/theme';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame';
import { keyboardOverlap, sheetMaxHeight } from '@/lib/keyboardLayout';

interface SwipeableModalProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxHeight?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  showHandle?: boolean;
  /**
   * Wrap the content in a keyboard-aware ScrollView. Use it for forms that do not bring
   * their own vertical ScrollView, so every field and button stays reachable above the
   * keyboard on small screens.
   */
  scrollable?: boolean;
}

const CONTENT_BOTTOM_PADDING = 24;

export default function SwipeableModal({
  visible,
  onClose,
  children,
  maxHeight,
  style,
  contentStyle,
  showHandle = true,
  scrollable = false,
}: SwipeableModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardFrame();
  const [internalVisible, setInternalVisible] = useState(visible);
  const [overlayHeight, setOverlayHeight] = useState(windowHeight);
  const translateY = useRef(new Animated.Value(windowHeight)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Android (edge-to-edge, also inside RN Modal windows) never resizes for the IME, so the
  // sheet is lifted by exactly the part of the screen the keyboard covers. The keyboard's
  // top edge is used instead of its height because Android reports the height without the
  // navigation bar.
  const lift = keyboard.visible ? keyboardOverlap(overlayHeight, keyboard.screenY) : 0;
  const liftValue = useSharedValue(0);
  useEffect(() => {
    liftValue.value = withTiming(lift, { duration: lift > 0 ? 220 : 160 });
  }, [lift, liftValue]);
  const liftStyle = useAnimatedStyle(() => ({ marginBottom: liftValue.value }));

  const sheetMax = sheetMaxHeight({
    requested: maxHeight ?? windowHeight * 0.85,
    containerHeight: overlayHeight,
    keyboardTop: lift > 0 ? keyboard.screenY : Number.POSITIVE_INFINITY,
    topInset: insets.top,
  });
  // Keep the last row clear of the gesture/3-button navigation bar; once the sheet rests on
  // the keyboard that bar is hidden behind the IME anyway.
  const bottomPadding = CONTENT_BOTTOM_PADDING + (lift > 0 ? 0 : insets.bottom);

  const closeSheet = () => {
    Keyboard.dismiss();
    Animated.timing(translateY, {
      toValue: overlayHeight,
      duration: 180,
      useNativeDriver: true,
    }).start(({ finished }) => {
      // An interrupted close (sheet reopened mid-animation) must not unmount it.
      if (!finished) return;
      setInternalVisible(false);
      onCloseRef.current();
    });
  };
  const closeRef = useRef(closeSheet);
  closeRef.current = closeSheet;

  // Android hardware back button handler
  useEffect(() => {
    if (!internalVisible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current();
      return true; // prevent exit app
    });
    return () => sub.remove();
  }, [internalVisible]);

  // Buka animasi slide up saat visible = true
  useEffect(() => {
    if (visible) {
      setInternalVisible(true);
      translateY.setValue(windowHeight);
      Animated.spring(translateY, {
        toValue: 0,
        friction: 8,
        tension: 50,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(translateY, {
        toValue: windowHeight,
        duration: 180,
        useNativeDriver: true,
      }).start(({ finished }) => {
        // setValue() on reopen stops this animation and fires the callback with
        // finished=false; hiding then would swallow the reopen.
        if (finished) setInternalVisible(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // PanResponder untuk swipe down to close
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => {
        // Hanya tangkap pergeseran vertikal ke bawah
        return gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx);
      },
      onPanResponderMove: (_, gesture) => {
        if (gesture.dy > 0) {
          translateY.setValue(gesture.dy);
        }
      },
      onPanResponderRelease: (_, gesture) => {
        // Jika ditarik > 70px atau di-flick ke bawah dengan kecepatan > 0.4
        if (gesture.dy > 70 || gesture.vy > 0.4) {
          closeRef.current();
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            friction: 7,
            tension: 45,
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;

  const handleOverlayLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    if (height > 0 && Math.abs(height - overlayHeight) > 1) setOverlayHeight(height);
  };

  if (!internalVisible) return null;

  const contentStyles = [s.content, { paddingBottom: bottomPadding }, contentStyle];

  return (
    <Modal
      visible={internalVisible}
      transparent
      animationType="none"
      onRequestClose={() => closeRef.current()}
    >
      <View style={s.overlay} onLayout={handleOverlayLayout}>
        {/* Transparent backdrop */}
        <TouchableOpacity
          style={s.backdrop}
          activeOpacity={1}
          onPress={() => closeRef.current()}
          accessibilityRole="button"
          accessibilityLabel="Tutup panel"
        />

        {/* Lift wrapper: rests the sheet on top of the keyboard */}
        <Reanimated.View style={liftStyle}>
          <Animated.View
            style={[
              s.sheet,
              {
                maxHeight: sheetMax,
                transform: [{ translateY }],
              },
              style,
            ]}
          >
            {/* Drag Handle & Gesture Area */}
            <View
              {...panResponder.panHandlers}
              style={s.dragZone}
              accessible={true}
              accessibilityRole="adjustable"
              accessibilityLabel="Geser untuk menutup"
              accessibilityHint="Geser ke bawah untuk menutup panel"
            >
              {showHandle && <View style={s.handle} />}
            </View>

            {/* Sheet Content */}
            {scrollable ? (
              <KeyboardAwareScrollView
                style={s.scroll}
                contentContainerStyle={contentStyles}
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {children}
              </KeyboardAwareScrollView>
            ) : (
              <View style={[s.contentShrink, contentStyles]}>{children}</View>
            )}
          </Animated.View>
        </Reanimated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'transparent', // BEBAS BACKGROUND HITAM!
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(63, 29, 18, 0.32)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    // Clay sheet: boxShadow only (an extra `elevation` would draw a second shadow on Android).
    ...Shadows.clayFloat,
    // Full width on a phone; compact and centred on a wide web window.
    ...CompactWidth.sheet,
  },
  dragZone: {
    width: '100%',
    paddingTop: 12,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 46,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.borderDark,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: CONTENT_BOTTOM_PADDING,
  },
  // Lets inner ScrollViews shrink when the keyboard leaves less room. Never applied to a
  // ScrollView content container: on web that container would shrink and squash inputs.
  contentShrink: {
    flexShrink: 1,
  },
});
