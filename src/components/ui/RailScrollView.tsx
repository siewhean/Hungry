import { forwardRef } from "react";
import { Platform, ScrollView as NativeScrollView, type ScrollViewProps } from "react-native";
import { ScrollView as GestureScrollView } from "react-native-gesture-handler";

import { RailTouchContext } from "./railPress";

const BaseScrollView = (
  Platform.OS === "web" ? NativeScrollView : GestureScrollView
) as typeof NativeScrollView;

/**
 * The sideways scroller for Home's rows and chips. On a phone it is gesture-handler's
 * ScrollView, so each row is scrolled by its own finger: two fingers can swipe two rows (or a row
 * and the chips) at the same time, which React Native's own responder system does not allow.
 * A touch stops the row's momentum before it can activate a card. On the web it
 * is the plain ScrollView.
 */
export const RailScrollView = forwardRef<NativeScrollView, ScrollViewProps>(function RailScrollView(
  { children, ...props },
  ref,
) {
  return (
    <BaseScrollView ref={ref} {...props}>
      <RailTouchContext.Provider value={props.horizontal === true}>
        {children}
      </RailTouchContext.Provider>
    </BaseScrollView>
  );
});
