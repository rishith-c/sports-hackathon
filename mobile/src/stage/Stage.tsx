import { File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { FromStage, ToStage } from '../link';

export interface StageHandle {
  /** Safe to call at any time and at any rate. Messages wait until the page is ready. */
  send(m: ToStage): void;
}

// plugins/with-stage-folder.js puts assets/stage in the app, so this works with no network.
const page = new File(Paths.bundle, 'stage', 'index.html').uri;
const folder = page.slice(0, page.lastIndexOf('/') + 1);
const GAP = 16;

/** The 3D page, full screen behind the native screens. */
export function Stage({ ref, onMessage }: { ref?: Ref<StageHandle>; onMessage?: (m: FromStage) => void }) {
  const web = useRef<WebView<object>>(null);
  const ready = useRef(false);
  const queue = useRef<ToStage[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The last of each lasting message, so the page can be put back if iOS ends its process. */
  const lasting = useRef(new Map<ToStage['k'], ToStage>());

  const flush = useCallback(() => {
    timer.current = null;
    if (!ready.current || !queue.current.length) return;
    const calls = queue.current.map((m) => `d(${JSON.stringify(JSON.stringify(m))})`).join(';');
    queue.current = [];
    web.current?.injectJavaScript(`{const d=(s)=>window.dispatchEvent(new MessageEvent('message',{data:s}));${calls}}true;`);
  }, []);

  const send = useCallback((m: ToStage) => {
    if (m.k !== 'pose' && m.k !== 'rep') lasting.current.set(m.k, m);
    if (!ready.current) return;
    // Only the newest pose matters. Everything else is delivered, in order.
    if (m.k === 'pose') queue.current = queue.current.filter((q) => q.k !== 'pose');
    queue.current.push(m);
    timer.current ??= setTimeout(flush, GAP);
  }, [flush]);

  useImperativeHandle(ref, () => ({ send }), [send]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const read = (e: WebViewMessageEvent) => {
    let m: FromStage;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.k === 'ready') {
      ready.current = true;
      queue.current = [...lasting.current.values()];
      flush();
    }
    onMessage?.(m);
  };

  return (
    <WebView
      ref={web}
      source={{ uri: page }}
      originWhitelist={['file://*']}
      allowFileAccessFromFileURLs
      allowingReadAccessToURL={folder}
      onMessage={read}
      onError={(e) => onMessage?.({ k: 'error', text: e.nativeEvent.description })}
      onContentProcessDidTerminate={() => { ready.current = false; web.current?.reload(); }}
      scrollEnabled={false}
      bounces={false}
      contentInsetAdjustmentBehavior="never"
      webviewDebuggingEnabled={__DEV__}
      style={styles.page}
      containerStyle={StyleSheet.absoluteFill}
    />
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: '#FFFFFF' } });
