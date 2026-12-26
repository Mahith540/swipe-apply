import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';

/** Job links come from outside feeds: open web pages only, never tel:, intent: or another app's own links. */
const isWeb = (url: string) => /^https:\/\/[^\s@]+$/i.test(url.split(/[?#]/)[0]);

/** In the phone's browser. */
export async function openLink(url: string): Promise<void> {
  if (isWeb(url)) await Linking.openURL(url).catch(() => {});
}

/** In a browser sheet over the app. */
export async function openSheet(url: string): Promise<void> {
  if (!isWeb(url)) throw new Error('This job’s link doesn’t look right, so we didn’t open it.');
  await WebBrowser.openBrowserAsync(url);
}
