/** Makes a tiny copy of a picture. Reading a picture back waits for the graphics chip, up to 0.2 s on a busy laptop, and here nobody notices. */
const g = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!;
self.onmessage = ({ data }: MessageEvent<VideoFrame>) => {
  try {
    g.drawImage(data, 0, 0, 32, 18);
    postMessage(g.getImageData(0, 0, 32, 18).data);
  } catch { postMessage(null); } finally { data.close(); }
};
