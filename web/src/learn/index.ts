// Shared by the web app and the phone app, so nothing here may use the page or the browser's storage.
// The web app saves with ./storage. The phone saves JSON.stringify(progress) its own way and reads it with readProgress.
export * from './lessons';
export * from './progress';
