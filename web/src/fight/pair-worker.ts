import { pairModel } from './pair-model';

type Message = { base: string } | { picture: VideoFrame | ImageBitmap; t: number };
let model: Awaited<ReturnType<typeof pairModel>>;
self.onmessage = async ({ data }: MessageEvent<Message>) => {
  try {
    if ('base' in data) {
      model = await pairModel(data.base, true);
      postMessage('ready');
    } else model.detect(data.picture, data.t, people => postMessage(people));
  } catch { postMessage('failed'); }
  finally { if ('picture' in data) data.picture.close(); }
};
