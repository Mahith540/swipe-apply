import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { chunkedStore, type Store } from './chunkedStore';

/**
 * Where the sign-in session lives: encrypted on phones, the browser's own storage on web.
 * Apps installed before secure storage was added get this code as an over-the-air update without the native part,
 * and importing expo-secure-store there would crash at launch. So look first, and only then load it.
 */
export function sessionStore(): Store {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoSecureStore')) return AsyncStorage;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
  // Readable after the first unlock (tokens refresh in the background), never copied to another phone in a backup.
  const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
  return chunkedStore(
    {
      getItem: (k) => SecureStore.getItemAsync(k, options),
      setItem: (k, v) => SecureStore.setItemAsync(k, v, options),
      removeItem: (k) => SecureStore.deleteItemAsync(k, options),
    },
    AsyncStorage,
  );
}
