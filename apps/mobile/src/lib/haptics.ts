import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const on = Platform.OS === 'ios' || Platform.OS === 'android';

export const tick = () => on && Haptics.selectionAsync().catch(() => {});
export const thud = () => on && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
export const soft = () => on && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
export const success = () => on && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
