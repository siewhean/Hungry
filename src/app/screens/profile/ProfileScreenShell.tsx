import type { PropsWithChildren, ReactElement, ReactNode, RefObject } from "react";
import { View, type RefreshControlProps, type ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, Screen } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface ProfileScreenShellProps {
  title: string;
  /** Drawn in place of the title; see Screen. */
  titleNode?: ReactNode;
  headerRight?: ReactNode;
  /** Replaces the back button, such as a Cancel on a form. */
  headerLeft?: ReactNode;
  showBack?: boolean;
  testID?: string;
  /** False when the body is its own virtualised list (it fills the screen under the header). */
  scroll?: boolean;
  keyboardAvoiding?: boolean;
  /** The screen's scroll view, for a form that scrolls to its first error. */
  scrollRef?: RefObject<ScrollView | null>;
  footer?: ReactNode;
  onBackPress?: () => void;
  /** Pull to refresh. */
  refreshControl?: ReactElement<RefreshControlProps>;
}

export function ProfileScreenShell({
  children,
  title,
  titleNode,
  headerRight,
  headerLeft,
  showBack = true,
  testID,
  scroll = true,
  keyboardAvoiding = false,
  scrollRef,
  footer,
  onBackPress,
  refreshControl,
}: PropsWithChildren<ProfileScreenShellProps>) {
  const { spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  // Screen's SafeAreaView already pads the top inset; add breathing room only where the
  // inset is 0 (web, no notch) so the title is not flush with the top edge.
  const topPadding = insets.top > 0 ? 0 : spacing[4];

  return (
    <Screen
      title={title}
      titleNode={titleNode}
      headerRight={headerRight}
      headerLeft={headerLeft}
      showBack={showBack}
      onBackPress={onBackPress}
      headerGap={spacing[3]}
      contentContainerStyle={{ paddingTop: topPadding }}
      scroll={scroll}
      keyboardAvoiding={keyboardAvoiding}
      scrollRef={scrollRef}
      footer={footer}
      refreshControl={refreshControl}
    >
      <View testID={testID} style={[{ gap: spacing[4] }, !scroll && { flex: 1 }]}>
        {children}
      </View>
    </Screen>
  );
}
