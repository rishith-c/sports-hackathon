/**
 * In development only: app.html?pretend=https://... plays a film as if it were the camera, so the whole way from the camera
 * to the grade can be tried without a person. Nothing of it is saved.
 */
export async function pretend(url: string) {
  const film = document.createElement('video'); film.muted = film.loop = film.playsInline = true;
  film.src = URL.createObjectURL(await (await fetch(url)).blob());
  await film.play();
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = film.videoWidth || 640; c.height = film.videoHeight || 360;
  setInterval(() => g.drawImage(film, 0, 0, c.width, c.height), 33);
  const id = 'pretend', stream = () => { const s = c.captureStream(30), t = s.getVideoTracks()[0], own = t.getSettings.bind(t); t.getSettings = () => ({ ...own(), deviceId: id, width: c.width, height: c.height, frameRate: 30 }); return s; };
  navigator.mediaDevices.getUserMedia = async () => stream();
  navigator.mediaDevices.enumerateDevices = async () => [{ deviceId: id, groupId: '', kind: 'videoinput', label: 'A film instead of a camera', toJSON: () => ({}) }];
}
