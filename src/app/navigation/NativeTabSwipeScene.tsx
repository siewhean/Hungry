import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Animated, Keyboard, PanResponder, View, useWindowDimensions } from "react-native";
import { useIsFocused } from "@react-navigation/native";

import { clampEdgeDrag, edgeDragDirection, edgeSettleIndex } from "@/features/navigation/edgePager";
import { selectHaptic } from "@/lib/haptics";

const SPRING = { stiffness: 480, damping: 42, mass: 0.8, overshootClamping: true } as const;

/** UIKit renders the active scene only. Limit the exposed background during the handoff. */
const MAX_TRAVEL_FRACTION = 0.24;

export type NativeTabSwipeHandoff = { key: string; initialOffset: number } | null;

type Props = {
  children: ReactNode;
  tabKey: string;
  order: readonly string[];
  jumpTo: (key: string) => void;
  handoff: RefObject<NativeTabSwipeHandoff>;
  reduceMotion: boolean;
  backgroundColor: string;
};

/**
 * The content follows a directional edge drag while UIKit keeps the native bar stationary.
 * On a completed drag, the next scene enters from that direction. UIKit owns focus and
 * mounting, so the gesture never mounts duplicate versions of the neighbouring tabs.
 */
export function NativeTabSwipeScene({
  children,
  tabKey,
  order,
  jumpTo,
  handoff,
  reduceMotion,
  backgroundColor,
}: Props) {
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const offset = useRef(new Animated.Value(0)).current;
  const latest = useRef({
    focused,
    width,
    index: order.indexOf(tabKey),
    order,
    jumpTo,
    reduceMotion,
  });
  latest.current = { focused, width, index: order.indexOf(tabKey), order, jumpTo, reduceMotion };
  const direction = useRef<ReturnType<typeof edgeDragDirection>>(null);

  useLayoutEffect(() => {
    offset.stopAnimation();
    if (!focused) {
      direction.current = null;
      offset.setValue(0);
      return;
    }
    const incoming = handoff.current?.key === tabKey ? handoff.current : null;
    handoff.current = null;
    offset.setValue(incoming && !reduceMotion ? incoming.initialOffset : 0);
    if (incoming && !reduceMotion) {
      Animated.spring(offset, { ...SPRING, toValue: 0, useNativeDriver: true }).start();
    }
  }, [focused, handoff, offset, reduceMotion, tabKey, width]);

  const responder = useMemo(() => {
    const dragDirection = (gesture: { x0: number; dx: number; dy: number }) => {
      const current = latest.current;
      if (!current.focused || current.index < 0) return null;
      return edgeDragDirection({
        startX: gesture.x0,
        dx: gesture.dx,
        dy: gesture.dy,
        width: current.width,
        index: current.index,
        pageCount: current.order.length,
      });
    };

    const settleBack = () => {
      direction.current = null;
      if (latest.current.reduceMotion) offset.setValue(0);
      else Animated.spring(offset, { ...SPRING, toValue: 0, useNativeDriver: true }).start();
    };

    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) => dragDirection(gesture) !== null,
      onPanResponderGrant: (_, gesture) => {
        direction.current = dragDirection(gesture);
        if (!direction.current) return;
        Keyboard.dismiss();
        offset.stopAnimation();
      },
      onPanResponderMove: (_, gesture) => {
        const { width: w, reduceMotion: reduced } = latest.current;
        if (direction.current && !reduced) {
          offset.setValue(clampEdgeDrag(gesture.dx, direction.current, w * MAX_TRAVEL_FRACTION));
        }
      },
      onPanResponderRelease: (_, gesture) => {
        const drag = direction.current;
        const {
          width: w,
          index,
          order: tabs,
          jumpTo: jump,
          reduceMotion: reduced,
        } = latest.current;
        if (!drag) return;
        const destination = edgeSettleIndex({
          index,
          direction: drag,
          dx: gesture.dx,
          vx: gesture.vx,
          width: w,
        });
        const key = tabs[destination];
        if (!key || destination === index) {
          settleBack();
          return;
        }
        direction.current = null;
        handoff.current = reduced
          ? null
          : { key, initialOffset: (drag === "next" ? 1 : -1) * w * MAX_TRAVEL_FRACTION };
        selectHaptic();
        jump(key);
      },
      onPanResponderTerminate: settleBack,
      onPanResponderTerminationRequest: () => false,
    });
  }, [handoff, offset]);

  return (
    <View style={{ flex: 1, overflow: "hidden", backgroundColor }} {...responder.panHandlers}>
      <Animated.View style={{ flex: 1, transform: [{ translateX: offset }] }}>
        {children}
      </Animated.View>
    </View>
  );
}
