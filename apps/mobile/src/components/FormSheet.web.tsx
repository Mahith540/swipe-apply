// The in-app form needs a native WebView (a browser tab can't fill another site's page).
// On web the apply screen opens the company's form in a new tab and uses the answer sheet instead.
import type { FormSheetProps } from './FormSheet';

export function FormSheet(_: FormSheetProps) {
  return null;
}
