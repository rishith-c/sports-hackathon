/**
 * In development only: app.html?pretend=https://... plays a film as if it were the camera, so the whole way from the camera
 * to the grade can be tried without a person. Nothing of it is saved.
 */
export function pretend(url: string) {
  const ready = (async () => {
    const film = document.createElement('video'), begun = performance.now(); film.muted = film.loop = film.playsInline = true; film.preload = 'auto';
    const blob = await (await fetch(url)).blob(); film.src = URL.createObjectURL(blob);
    await film.play();
    const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = film.videoWidth || 640; c.height = film.videoHeight || 360;
    setInterval(() => g.drawImage(film, 0, 0, c.width, c.height), 33);
    console.log(`pretend: ${c.width} x ${c.height}, ${film.duration.toFixed(1)} s, ${(blob.size / 1e6).toFixed(1)} MB, ready after ${((performance.now() - begun) / 1000).toFixed(1)} s`);
    return c;
  })();
  ready.catch((e: unknown) => console.error('pretend: the film does not play', e));
  // Whoever asks early waits for the film.
  const id = 'pretend', stream = (c: HTMLCanvasElement) => { const s = c.captureStream(30), t = s.getVideoTracks()[0], own = t.getSettings.bind(t); t.getSettings = () => ({ ...own(), deviceId: id, width: c.width, height: c.height, frameRate: 30 }); return s; };
  navigator.mediaDevices.getUserMedia = async () => stream(await ready);
  navigator.mediaDevices.enumerateDevices = async () => [{ deviceId: id, groupId: '', kind: 'videoinput', label: 'A film instead of a camera', toJSON: () => ({}) }];
}
