// Guided apply helpers: the tailored resume as a printable page, and saving it as a PDF.
// Tailoring and the answer sheet live with the server code so they can be tested (and later reused by workers).

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export {
  answerSheet,
  BANK_KEYS,
  missingCount,
  type Answer,
} from '../../../../supabase/functions/_shared/answers.ts';
export { tailorResume, type Tailored } from '../../../../supabase/functions/_shared/tailor.ts';
export {
  formUrl,
  parseGreenhouseUrl,
  planFill,
  questionsUrl,
  SOURCE_LABEL,
  stillNeeded,
  type FillItem,
  type GhJob,
} from '../../../../supabase/functions/_shared/greenhouse.ts';
export { buildFillScript, type FillMessage } from '../../../../supabase/functions/_shared/greenhouseFill.ts';
export { PAGE_MARGINS, resumeHtml } from '../../../../supabase/functions/_shared/resumeHtml.ts';
import { PAGE_MARGINS } from '../../../../supabase/functions/_shared/resumeHtml.ts';

/** The tailored resume as a base64 PDF, for attaching inside the in-app form (native only). */
export async function resumePdfBase64(html: string): Promise<string> {
  const { base64 } = await Print.printToFileAsync({ html, width: 595, height: 842, margins: PAGE_MARGINS, base64: true });
  if (!base64) throw new Error('Could not make the resume PDF.');
  return base64;
}

/** Native: render to a PDF and open the share sheet (Save to Files, Drive, mail…). Web: the browser's print dialog. */
export async function saveResumePdf(html: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    const w = window.open('', '_blank');
    if (!w) throw new Error('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300); // let fonts and layout settle; the dialog offers "Save as PDF"
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842, margins: PAGE_MARGINS }); // A4 at 72 dpi
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
  } else {
    await Print.printAsync({ uri });
  }
}
