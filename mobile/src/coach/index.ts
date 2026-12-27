import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, UploadType } from 'expo-file-system';
import { makeCoach } from './coach';

export type { CoachState, NoReason, PairResult } from './types';

/** Astra, through the player's own Mac (see coach/README.md). The app works fully without it. */
export const { pair, paired, forget, send, cancel } = makeCoach({
  size: (uri) => { try { return new File(uri).size ?? 0; } catch { return 0; } },
  upload: (uri, url, headers, onPart, signal) => new File(uri).upload(url, {
    httpMethod: 'POST', uploadType: UploadType.BINARY_CONTENT, sessionType: 'foreground', headers, signal,
    onProgress: ({ bytesSent, totalBytes }) => onPart(totalBytes > 0 ? bytesSent / totalBytes : 0),
  }),
  store: AsyncStorage,
});
